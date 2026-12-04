import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";

// Data Flow (real jobs and the stages they really reached) and Discoveries (patterns from real data).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbital-flow-test-"));
Object.assign(process.env, { ORBITAL_DATA_DIR: dir, AI_PROVIDER: "none", DATABASE_URL: process.env.TEST_DATABASE_URL || "", RESEARCH_WIKIPEDIA: "false", RESEARCH_OPENALEX: "false" });
let server: Server, base = "", cookie = "", wsId = "";
const req = async (method: string, url: string, body?: unknown) => {
  const res = await fetch(base + url, { method, headers: { "content-type": "application/json", "x-orbital-request": "1", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
  const t = await res.text(); let data: any = t; try { data = JSON.parse(t); } catch { /* text */ }
  return { status: res.status, data };
};
const until = async <T>(fn: () => Promise<T | undefined | false>, ms = 15000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 150)); } };
before(async () => {
  const { createApp } = await import("../index.js");
  const app = await createApp();
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  base = `http://127.0.0.1:${(server.address() as any).port}`;
  assert.equal((await req("POST", "/api/auth/signup", { email: "flow@example.com", password: "long enough password" })).status, 201);
  wsId = (await req("GET", "/api/auth/me")).data.workspaces[0].id;
});
after(async () => { server?.close(); const { db } = await import("../db/client.js"); await db().close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("data flow: a note's journey through its real stages; a failed job shows where it stopped and can be retried", async () => {
  const note = (await req("POST", "/api/documents", { title: "Pricing ideas", body: "Free tier plus a pro plan. #pricing", tags: ["pricing"] })).data;
  const job = await until(async () => (await req("GET", "/api/flow")).data.jobs.find((j: any) => j.link === `/knowledge/${note.id}` && j.status === "completed"));
  assert.equal(job.label, "Pricing ideas");
  assert.equal(job.action, "Indexing a note");
  assert.deepEqual(job.stages.map((s: any) => `${s.stage}:${s.status}`), ["input:completed", "extraction:completed", "processing:completed", "classification:completed", "relationships:completed", "storage:completed", "retrieval:completed"]);
  assert.match(job.stages[1].detail, /characters/);
  assert.equal(job.current_stage, "retrieval");

  // A job type with no handler fails: it shows as stopped, not completed, and can be queued again.
  const { db } = await import("../db/client.js");
  const { enqueue } = await import("../lib/jobs.js");
  const id = await enqueue(wsId, "no.such.job", { _label: "Something that breaks" });
  await db().query("UPDATE jobs SET attempts=5 WHERE id=$1", [id]); // no retries in the test
  const failed = await until(async () => (await req("GET", "/api/flow")).data.jobs.find((j: any) => j.id === id && j.status === "failed"));
  assert.equal(failed.stages.find((s: any) => s.status === "failed")?.stage, "processing");
  assert.equal(failed.stages.filter((s: any) => s.status === "completed").map((s: any) => s.stage).join(), "input", "nothing pretends to have completed");
  const flow = (await req("GET", "/api/flow")).data;
  assert.ok(flow.counts.failed >= 1 && flow.counts.completed >= 1);
  assert.equal((await req("POST", `/api/flow/${job.id}/retry`)).status, 400, "only stopped work can be retried");
  assert.equal((await req("POST", `/api/flow/${id}/retry`)).status, 200);
});

test("discoveries: recurring topics, suggested links, open questions, contradictions, follow-ups; save and dismiss", async () => {
  const { db } = await import("../db/client.js");
  for (const t of ["Churn notes", "Retention ideas", "Onboarding emails"]) await req("POST", "/api/documents", { title: t, body: `${t} text`, tags: ["retention"] });
  // A concept linked to three items.
  const concept = (await req("POST", "/api/nodes", { title: "Customer retention" })).data.id;
  const items = await until(async () => { const r = (await db().query<any>("SELECT id, title FROM knowledge_nodes WHERE workspace_id=$1 AND ref_type='document' ORDER BY created_at", [wsId])).rows; return r.length >= 4 && r; });
  for (const n of items.slice(1, 4)) assert.equal((await req("POST", "/api/edges", { sourceId: n.id, targetId: concept, relation: "related_to" })).status, 201);
  // A link Orbital suggested that nobody has reviewed.
  await db().query("INSERT INTO knowledge_edges(workspace_id, source_id, target_id, relation, status, origin, confidence, rationale) VALUES ($1,$2,$3,'similar_to','suggested','ai',0.8,'Both are about keeping customers')", [wsId, items[0].id, items[1].id]);
  // Two items marked as contradicting.
  await db().query("INSERT INTO knowledge_edges(workspace_id, source_id, target_id, relation, status, origin, confidence, rationale) VALUES ($1,$2,$3,'contradicts','confirmed','user',1,'One says email works, the other says it does not')", [wsId, items[2].id, items[3].id]);
  // An old open question and a finished research report with a follow-up.
  await db().query("INSERT INTO knowledge_gaps(workspace_id, question, origin, created_at) VALUES ($1,'Why do trial users leave in week 2?','learning', now() - interval '5 days')", [wsId]);
  await db().query(`INSERT INTO research_sessions(workspace_id, question, status, report, completed_at) VALUES ($1,'How do SaaS companies reduce churn?','completed',$2, now())`,
    [wsId, JSON.stringify({ further_research: ["How do annual plans affect churn rates?"] })]);

  const r = await req("POST", "/api/discoveries/refresh");
  assert.ok(r.data.added >= 5, JSON.stringify(r.data));
  const list = (await req("GET", "/api/discoveries")).data.items;
  const kinds = new Set(list.map((d: any) => d.kind));
  for (const k of ["recurring_topic", "unexplored_connection", "open_question", "contradiction", "follow_up"]) assert.ok(kinds.has(k), `missing ${k}: ${[...kinds]}`);
  const topic = list.find((d: any) => d.kind === "recurring_topic" && /Customer retention/.test(d.title));
  assert.match(topic.title, /3 items/);
  assert.ok(topic.refs.some((x: any) => x.href?.startsWith("/knowledge/")), "links to the notes behind it");
  assert.ok(list.some((d: any) => d.kind === "recurring_topic" && /#retention/.test(d.title)));
  assert.match(list.find((d: any) => d.kind === "unexplored_connection").explanation, /keeping customers.*80% confident/);
  assert.equal(list.find((d: any) => d.kind === "follow_up").title, "How do annual plans affect churn rates?");

  // Refreshing again doesn't duplicate; dismissed stays dismissed; saved moves to Saved.
  assert.equal((await req("POST", "/api/discoveries/refresh")).data.added, 0);
  const gap = list.find((d: any) => d.kind === "open_question");
  assert.equal((await req("PATCH", `/api/discoveries/${gap.id}`, { status: "dismissed" })).status, 200);
  assert.equal((await req("PATCH", `/api/discoveries/${topic.id}`, { status: "saved" })).status, 200);
  await req("POST", "/api/discoveries/refresh");
  const after = (await req("GET", "/api/discoveries")).data;
  assert.ok(!after.items.some((d: any) => d.id === gap.id || d.id === topic.id));
  assert.equal((await req("GET", "/api/discoveries?status=saved")).data.items[0].id, topic.id);
  // Confirming the suggested link makes that discovery go away by itself.
  await db().query("UPDATE knowledge_edges SET status='confirmed' WHERE relation='similar_to' AND workspace_id=$1", [wsId]);
  await req("POST", "/api/discoveries/refresh");
  assert.ok(!(await req("GET", "/api/discoveries")).data.items.some((d: any) => d.kind === "unexplored_connection"));
});

test("edits change only what's sent: notes keep their title and tags, projects their description, hypotheses their rationale", async () => {
  const d = (await req("POST", "/api/documents", { title: "Keep my title", body: "v1", tags: ["keep"] })).data;
  const e = (await req("PATCH", `/api/documents/${d.id}`, { body: "v2" })).data;
  assert.deepEqual([e.title, e.body, e.tags], ["Keep my title", "v2", ["keep"]]);
  const p = (await req("POST", "/api/projects", { name: "Launch", description: "Ship it", goals: "100 users" })).data;
  const p2 = (await req("PATCH", `/api/projects/${p.id}`, { status: "paused" })).data;
  assert.deepEqual([p2.status, p2.description, p2.goals], ["paused", "Ship it", "100 users"]);
  const p3 = (await req("PATCH", `/api/projects/${p.id}`, { name: "Launch v2" })).data;
  assert.equal(p3.status, "paused", "renaming doesn't reset the status");
  const h = (await req("POST", "/api/hypotheses", { statement: "Annual plans reduce churn", rationale: "Seen in the test" })).data;
  const h2 = (await req("PATCH", `/api/hypotheses/${h.id}`, { statement: "Annual plans reduce churn a lot" })).data;
  assert.equal(h2.rationale, "Seen in the test");
});
