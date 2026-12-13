import { randomUUID } from "node:crypto";
import { Router } from "express";
import * as z from "zod/v4";
import { db } from "../db/client.js";
import { ah, actor, HttpError, idParam, notFound, parse, ws } from "../lib/http.js";
import { rateLimit } from "../lib/rateLimit.js";
import { assertPro } from "../lib/plan.js";
import { getLLM } from "../ai/provider.js";
import { ownProject } from "./core.js";
import { basicThesis, counts, logThesis, mergeRevisit, reviewThesis, writeThesis, type Point, type Subject } from "../engines/theses.js";

/** Theses: what's good, what's bad and what needs work — written by Orbital, or by the person and reviewed. */
export const theses = Router();

const aiLimit = rateLimit({ windowMs: 60 * 60_000, max: 30, key: "user", name: "thesis" });
const KIND = z.enum(["good", "bad", "work"]);
const PointIn = z.object({ kind: KIND, text: z.string().trim().min(1).max(400), detail: z.string().trim().max(1500).default("") });
const SubjectIn = z.object({
  type: z.enum(["workspace", "project", "document", "topic"]),
  id: z.uuid().nullish(),
  topic: z.string().trim().max(300).nullish(),
});

const own = async (workspaceId: string, id: string) => {
  const t = (await db().query<any>("SELECT * FROM theses WHERE id=$1 AND workspace_id=$2", [id, workspaceId])).rows[0];
  if (!t) throw notFound("Thesis");
  return t;
};
const subjectOf = (t: any): Subject => ({ type: t.subject_type, id: t.subject_id, topic: t.subject_label });
const shape = (t: any) => ({ ...t, counts: counts(t.points ?? []) });

async function checkSubject(workspaceId: string, s: z.infer<typeof SubjectIn>): Promise<{ id: string | null; label: string }> {
  if (s.type === "workspace") return { id: null, label: "" };
  if (s.type === "topic") {
    if (!s.topic) throw new HttpError(400, "Say what the topic is.", "invalid_request");
    return { id: null, label: s.topic };
  }
  if (!s.id) throw new HttpError(400, `Choose a ${s.type}.`, "invalid_request");
  if (s.type === "project") {
    await ownProject(workspaceId, s.id);
    return { id: s.id, label: (await db().query<any>("SELECT name FROM projects WHERE id=$1", [s.id])).rows[0].name };
  }
  const d = (await db().query<any>("SELECT id, title FROM documents WHERE id=$1 AND workspace_id=$2", [s.id, workspaceId])).rows[0];
  if (!d) throw notFound("Document");
  return { id: d.id, label: d.title };
}

async function needAI() {
  const llm = await getLLM();
  if (!llm) throw new HttpError(503, "This needs AI. Turn it on in Settings → AI & research.", "ai_unavailable");
  await assertPro("research");
  return llm;
}

async function savePoints(t: any, points: Point[], extra: Record<string, unknown> = {}) {
  const sets = ["points=$3", "updated_at=now()"];
  const vals: unknown[] = [t.id, t.workspace_id, JSON.stringify(points)];
  for (const [k, v] of Object.entries(extra)) { vals.push(typeof v === "object" && v !== null ? JSON.stringify(v) : v); sets.push(`${k}=$${vals.length}`); }
  return (await db().query<any>(`UPDATE theses SET ${sets.join(", ")} WHERE id=$1 AND workspace_id=$2 RETURNING *`, vals)).rows[0];
}

theses.get("/theses", ah(async (req, res) => {
  const q = parse(z.object({ subjectType: SubjectIn.shape.type.optional(), subjectId: z.uuid().optional() }), req.query);
  const rows = (await db().query<any>(
    `SELECT id, subject_type, subject_id, subject_label, title, statement, origin, points, reviewed_at, created_at, updated_at,
            jsonb_array_length(history) AS versions
     FROM theses WHERE workspace_id=$1 AND ($2::text IS NULL OR subject_type=$2) AND ($3::uuid IS NULL OR subject_id=$3)
     ORDER BY updated_at DESC LIMIT 200`, [ws(req), q.subjectType ?? null, q.subjectId ?? null])).rows;
  res.json(rows.map(({ points, ...t }) => ({
    ...t, counts: counts(points), statement: t.statement.slice(0, 280),
    openWork: points.filter((p: Point) => p.kind !== "good" && p.status === "open").length,
  })));
}));

/** Write a thesis. mode "ai": Orbital writes it (a plain count-based check when AI is off). mode "user": the person's own. */
theses.post("/theses", aiLimit, ah(async (req, res) => {
  const b = parse(z.object({
    subject: SubjectIn,
    mode: z.enum(["ai", "user"]),
    title: z.string().trim().max(300).optional(),
    statement: z.string().trim().max(4000).default(""),
    points: z.array(PointIn).max(40).default([]),
  }), req.body);
  const subj = await checkSubject(ws(req), b.subject);
  const subject: Subject = { type: b.subject.type, id: subj.id, topic: subj.label };
  let row: { title: string; statement: string; points: Point[]; origin: "ai" | "basic" | "user" };
  if (b.mode === "user") {
    if (!b.points.length && !b.statement) throw new HttpError(400, "Write a statement or at least one point.", "invalid_request");
    row = {
      title: b.title || (subj.label ? `My take on ${subj.label}` : "My take").slice(0, 300), statement: b.statement, origin: "user",
      points: b.points.map((p) => ({ ...p, id: randomUUID(), evidence: [], status: "open", origin: "user" })),
    };
  } else {
    const llm = await getLLM();
    if (llm) {
      await assertPro("research");
      const w = await writeThesis(llm, ws(req), subject);
      row = { title: b.title || w.title, statement: w.statement, origin: "ai", points: w.points.map(({ sameAs: _s, ...p }) => p) };
    } else {
      const w = await basicThesis(ws(req), subject);
      row = { title: b.title || w.title, statement: w.statement, origin: "basic", points: w.points };
    }
  }
  const t = (await db().query<any>(
    `INSERT INTO theses(workspace_id, created_by, subject_type, subject_id, subject_label, title, statement, origin, points)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [ws(req), actor(req), b.subject.type, subj.id, subj.label.slice(0, 300), row.title.slice(0, 300), row.statement, row.origin, JSON.stringify(row.points)])).rows[0];
  await logThesis(ws(req), t.id, t.title, "written");
  res.status(201).json(shape(t));
}));

theses.get("/theses/:id", ah(async (req, res) => {
  const t = await own(ws(req), idParam(req));
  // Show where linked tasks stand now.
  const taskIds = (t.points as Point[]).map((p) => p.taskId).filter(Boolean);
  const tasks = taskIds.length ? (await db().query<any>("SELECT id, done, project_id FROM tasks WHERE workspace_id=$1 AND id = ANY($2::uuid[])", [t.workspace_id, taskIds])).rows : [];
  res.json({ ...shape(t), tasks: Object.fromEntries(tasks.map((x: any) => [x.id, { done: x.done, projectId: x.project_id }])) });
}));

theses.patch("/theses/:id", ah(async (req, res) => {
  const b = parse(z.object({ title: z.string().trim().min(1).max(300).optional(), statement: z.string().trim().max(4000).optional() }), req.body);
  await own(ws(req), idParam(req));
  const t = (await db().query<any>("UPDATE theses SET title=COALESCE($3,title), statement=COALESCE($4,statement), updated_at=now() WHERE id=$1 AND workspace_id=$2 RETURNING *",
    [idParam(req), ws(req), b.title ?? null, b.statement ?? null])).rows[0];
  res.json(shape(t));
}));

theses.delete("/theses/:id", ah(async (req, res) => {
  await db().query("DELETE FROM theses WHERE id=$1 AND workspace_id=$2", [idParam(req), ws(req)]);
  res.status(204).end();
}));

theses.post("/theses/:id/points", ah(async (req, res) => {
  const b = parse(PointIn, req.body);
  const t = await own(ws(req), idParam(req));
  if (t.points.length >= 60) throw new HttpError(400, "A thesis can hold 60 points.", "too_many");
  const p: Point = { ...b, id: randomUUID(), evidence: [], status: "open", origin: "user" };
  res.status(201).json(shape(await savePoints(t, [...t.points, p])));
}));

theses.patch("/theses/:id/points/:pid", ah(async (req, res) => {
  const b = parse(z.object({
    status: z.enum(["open", "done", "dismissed"]).optional(), kind: KIND.optional(),
    text: z.string().trim().min(1).max(400).optional(), detail: z.string().trim().max(1500).optional(),
  }), req.body);
  const t = await own(ws(req), idParam(req));
  const pid = idParam(req, "pid");
  const i = (t.points as Point[]).findIndex((p) => p.id === pid);
  if (i < 0) throw notFound("Point");
  const p: Point = { ...t.points[i], ...b, fresh: false };
  // Editing a point the AI reviewed makes the old verdict stale.
  if ((b.text && b.text !== t.points[i].text) || (b.kind && b.kind !== t.points[i].kind)) delete p.review;
  const points = [...t.points]; points[i] = p;
  res.json(shape(await savePoints(t, points)));
}));

theses.delete("/theses/:id/points/:pid", ah(async (req, res) => {
  const t = await own(ws(req), idParam(req));
  const pid = idParam(req, "pid");
  res.json(shape(await savePoints(t, (t.points as Point[]).filter((p) => p.id !== pid))));
}));

/** Turn a point into a task on a project (the thesis's own project by default). */
theses.post("/theses/:id/points/:pid/task", ah(async (req, res) => {
  const b = parse(z.object({ projectId: z.uuid().nullish() }), req.body ?? {});
  const t = await own(ws(req), idParam(req));
  const pid = idParam(req, "pid");
  const i = (t.points as Point[]).findIndex((p) => p.id === pid);
  if (i < 0) throw notFound("Point");
  const projectId = b.projectId ?? (t.subject_type === "project" ? t.subject_id : null);
  if (!projectId) throw new HttpError(400, "Choose a project for the task.", "invalid_request");
  await ownProject(ws(req), projectId);
  const task = (await db().query<any>(
    "INSERT INTO tasks(workspace_id, project_id, title, sort) VALUES ($1,$2,$3,(SELECT COALESCE(max(sort),0)+1 FROM tasks WHERE project_id=$2)) RETURNING *",
    [ws(req), projectId, t.points[i].text.slice(0, 500)])).rows[0];
  await db().query("UPDATE projects SET updated_at=now() WHERE id=$1", [projectId]);
  const points = [...t.points]; points[i] = { ...points[i], taskId: task.id, status: points[i].status === "suggested" ? "open" : points[i].status };
  res.status(201).json({ task, thesis: shape(await savePoints(t, points)) });
}));

/** Orbital checks each of the person's points against the workspace and suggests what's missing. */
theses.post("/theses/:id/review", aiLimit, ah(async (req, res) => {
  const t = await own(ws(req), idParam(req));
  const llm = await needAI();
  const mine = (t.points as Point[]).filter((p) => p.status !== "suggested");
  if (!mine.length && !t.statement) throw new HttpError(400, "Add a point first.", "invalid_request");
  const r = await reviewThesis(llm, ws(req), subjectOf(t), t.statement, mine);
  const saved = await savePoints(t, r.points, { review_note: r.note, reviewed_at: new Date().toISOString() });
  await logThesis(ws(req), t.id, t.title, "reviewed");
  res.json(shape(saved));
}));

/** Write it again from what the workspace holds now, keeping what still stands and noting what got fixed. */
theses.post("/theses/:id/revisit", aiLimit, ah(async (req, res) => {
  const t = await own(ws(req), idParam(req));
  const prior = (t.points as Point[]).filter((p) => p.status !== "suggested");
  const llm = await getLLM();
  let next: (Point & { sameAs?: number | null })[], fixedIdx: number[] = [], statement: string, origin = t.origin;
  if (llm) {
    await assertPro("research");
    const w = await writeThesis(llm, ws(req), subjectOf(t), { statement: t.statement, points: prior });
    next = w.points; fixedIdx = w.fixed; statement = w.statement;
    if (origin === "basic") origin = "ai";
  } else {
    if (t.origin === "user") throw new HttpError(503, "Revisiting needs AI. Turn it on in Settings → AI & research.", "ai_unavailable");
    const w = await basicThesis(ws(req), subjectOf(t));
    // Without AI, the same sentence means the same point.
    next = w.points.map((p) => ({ ...p, sameAs: prior.findIndex((o) => o.text === p.text) }));
    statement = w.statement;
  }
  const m = mergeRevisit(prior, next, fixedIdx);
  const history = [...(t.history ?? []), { at: t.updated_at, statement: t.statement, counts: counts(prior), fixed: m.fixed }].slice(-20);
  const saved = (await db().query<any>(
    "UPDATE theses SET points=$3, statement=$4, history=$5, origin=$6, updated_at=now() WHERE id=$1 AND workspace_id=$2 RETURNING *",
    [t.id, ws(req), JSON.stringify(m.points), statement, JSON.stringify(history), origin])).rows[0];
  await logThesis(ws(req), t.id, t.title, "written");
  res.json(shape(saved));
}));
