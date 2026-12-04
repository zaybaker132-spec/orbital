import { Router } from "express";
import * as z from "zod/v4";
import { db } from "../db/client.js";
import { ah, notFound, parse, ws, idParam } from "../lib/http.js";
import { requireRole } from "../auth/workspace.js";
import { refreshDiscoveries, refreshIfStale } from "../engines/discoveries.js";

/** Discoveries: patterns found in your own knowledge, to save, act on or dismiss. */
export const discoveries = Router();

discoveries.get("/discoveries", ah(async (req, res) => {
  await refreshIfStale(ws(req));
  const status = req.query.status === "saved" ? "saved" : "new";
  const r = await db().query("SELECT id, kind, title, explanation, refs, status, created_at, updated_at FROM discoveries WHERE workspace_id=$1 AND status=$2 ORDER BY created_at DESC LIMIT 60", [ws(req), status]);
  const c = await db().query<{ status: string; n: number }>("SELECT status, count(*)::int AS n FROM discoveries WHERE workspace_id=$1 GROUP BY status", [ws(req)]);
  res.json({ items: r.rows, counts: Object.fromEntries(c.rows.map((x) => [x.status, x.n])) });
}));

discoveries.post("/discoveries/refresh", ah(async (req, res) => {
  res.json({ added: await refreshDiscoveries(ws(req)) });
}));

discoveries.patch("/discoveries/:id", requireRole("member"), ah(async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(["new", "saved", "dismissed"]) }), req.body);
  const r = await db().query("UPDATE discoveries SET status=$3, updated_at=now() WHERE id=$1 AND workspace_id=$2 RETURNING id, status", [idParam(req), ws(req), status]);
  if (!r.rows[0]) throw notFound("Discovery");
  res.json(r.rows[0]);
}));
