import { Router } from "express";
import { db } from "../db/client.js";
import { ah, HttpError, idParam, ws } from "../lib/http.js";
import { requireRole } from "../auth/workspace.js";
import { setImmediateTick } from "../lib/jobs.js";

/**
 * Data Flow: the workspace's recent background work and the stages each piece really went through.
 * Nothing is simulated: every item is a row in `jobs`.
 */
export const flow = Router();

const TYPE_LABEL: Record<string, string> = {
  "document.index": "Indexing a note",
  "research.run": "Research",
  "research.refresh": "Refreshing research",
  "memory.extract": "Learning from a conversation",
  "gaps.detect": "Spotting open questions",
  "extraction.run": "Extracting knowledge from a document",
  "opportunity.discover": "Looking for opportunities",
  "automation.run": "Running an automation",
};
const KIND: Record<string, string> = {
  "document.index": "note", "research.run": "research", "research.refresh": "research", "memory.extract": "conversation",
  "gaps.detect": "conversation", "extraction.run": "document", "opportunity.discover": "opportunities", "automation.run": "automation",
};
function link(type: string, p: any): string | null {
  if (type === "document.index" && p?.documentId) return `/knowledge/${p.documentId}`;
  if ((type === "research.run" || type === "research.refresh") && p?.researchId) return `/research/${p.researchId}`;
  if (type === "opportunity.discover") return "/opportunities";
  if (type === "automation.run") return "/operations";
  return null;
}

flow.get("/flow", ah(async (req, res) => {
  const r = await db().query<any>(
    `SELECT id, type, payload, label, status, stages, error, created_at, started_at, finished_at FROM jobs
     WHERE workspace_id=$1 AND created_at > now() - interval '7 days' ORDER BY created_at DESC LIMIT 150`, [ws(req)]);
  const jobs = r.rows.map((j) => {
    const stages = Array.isArray(j.stages) ? j.stages : [];
    const failed = j.status === "failed" || stages.some((s: any) => s.status === "failed");
    const status = j.status === "queued" ? "queued" : j.status === "running" ? "processing" : failed ? "failed" : "completed";
    const current = stages.find((s: any) => s.status === "processing" || s.status === "failed")?.stage
      ?? (status === "completed" ? [...stages].reverse().find((s: any) => s.status === "completed")?.stage : "input") ?? null;
    return {
      id: j.id, kind: KIND[j.type] ?? "work", type: j.type,
      label: j.label || TYPE_LABEL[j.type] || j.type,
      action: TYPE_LABEL[j.type] ?? j.type,
      status, current_stage: current, stages, link: link(j.type, j.payload),
      error: failed ? (j.error ?? stages.find((s: any) => s.status === "failed")?.detail ?? null) : null,
      created_at: j.created_at, started_at: j.started_at, finished_at: j.finished_at,
    };
  });
  const counts: Record<string, number> = { queued: 0, processing: 0, completed: 0, failed: 0 };
  for (const j of jobs) counts[j.status]++;
  res.json({ jobs, counts });
}));

/** Try a failed piece of work again. */
flow.post("/flow/:id/retry", requireRole("member"), ah(async (req, res) => {
  const r = await db().query(
    `UPDATE jobs SET status='queued', attempts=0, error=NULL, run_after=NULL, started_at=NULL, finished_at=NULL, updated_at=now(),
       stages=(SELECT jsonb_agg(CASE WHEN e->>'stage'='input' THEN e ELSE jsonb_build_object('stage', e->>'stage', 'status', 'pending') END ORDER BY o) FROM jsonb_array_elements(stages) WITH ORDINALITY AS t(e, o))
     WHERE id=$1 AND workspace_id=$2 AND (status='failed' OR (status='done' AND stages @> '[{"status":"failed"}]')) RETURNING id, type, payload`, [idParam(req), ws(req)]);
  if (!r.rows[0]) throw new HttpError(400, "Only work that stopped can be tried again.", "not_failed");
  // Research keeps its own status: put it back in the queue too.
  if (r.rows[0].type === "research.run" && r.rows[0].payload?.researchId) await db().query("UPDATE research_sessions SET status='queued', error=NULL WHERE id=$1 AND workspace_id=$2 AND status='failed'", [r.rows[0].payload.researchId, ws(req)]);
  setImmediateTick();
  res.json({ ok: true });
}));
