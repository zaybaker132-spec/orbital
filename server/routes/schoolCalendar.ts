import { Router } from "express";
import * as z from "zod/v4";
import { db } from "../db/client.js";
import { ah, HttpError, idParam, notFound, parse, ws, actor } from "../lib/http.js";
import { requireRole } from "../auth/workspace.js";
import { rateLimit } from "../lib/rateLimit.js";
import { safeZone } from "../engines/calendar.js";
import { CalendarError, fetchCalendar, importCalendar, readCalendars, summarise, syncFeed } from "../engines/schoolCalendar.js";
import { ownProject } from "./core.js";

/** Import a school calendar (file or link) as projects and tasks; keep links in sync. */
export const schoolCalendar = Router();

const Source = z.object({
  text: z.string().max(4_000_000).optional(),
  url: z.string().trim().max(2000).optional(),
  timeZone: z.string().max(64).optional(),
});
const limit = rateLimit({ windowMs: 60 * 60_000, max: 60, key: "user", name: "calendar-import" });

async function load(b: z.infer<typeof Source>) {
  if (!b.text && !b.url) throw new HttpError(400, "Choose a calendar file or paste a calendar link.", "invalid_input");
  try { return readCalendars(b.text ?? (await fetchCalendar(b.url!))); }
  catch (e) { if (e instanceof CalendarError) throw new HttpError(e.status, e.message, "calendar_error"); throw e; }
}

schoolCalendar.post("/school-calendar/preview", requireRole("member"), limit, ah(async (req, res) => {
  const b = parse(Source, req.body);
  res.json({ calendars: summarise(await load(b), safeZone(b.timeZone)) });
}));

schoolCalendar.post("/school-calendar/import", requireRole("member"), limit, ah(async (req, res) => {
  const b = parse(Source.extend({
    projectId: z.uuid().nullish(),
    upcomingOnly: z.boolean().default(true),
    remind: z.boolean().default(true),
    /** Calendar links only: check for new and changed assignments every few hours. */
    keepInSync: z.boolean().default(false),
  }), req.body);
  if (b.projectId) await ownProject(ws(req), b.projectId);
  const tz = safeZone(b.timeZone);
  const cals = await load(b);
  // A link is one class; several calendars in one file each become their own project (unless one was chosen).
  const groups = b.url || b.projectId ? [{ name: cals[0].name, events: cals.flatMap((c) => c.events) }] : cals;
  const results = [];
  for (const cal of groups) results.push(await importCalendar(cal, { workspaceId: ws(req), userId: actor(req), projectId: b.projectId ?? null, upcomingOnly: b.upcomingOnly, remind: b.remind, tz }));
  let feedId: string | null = null;
  if (b.url && b.keepInSync) {
    const url = b.url.trim().replace(/^webcals?:\/\//i, "https://");
    const existing = (await db().query<{ id: string }>("SELECT id FROM calendar_feeds WHERE workspace_id=$1 AND user_id=$2 AND url=$3", [ws(req), actor(req), url])).rows[0];
    feedId = existing?.id ?? (await db().query<{ id: string }>(
      "INSERT INTO calendar_feeds(workspace_id, user_id, project_id, name, url, remind, time_zone, last_synced_at) VALUES ($1,$2,$3,$4,$5,$6,$7,now()) RETURNING id",
      [ws(req), actor(req), results[0].projectId, results[0].projectName.slice(0, 120), url, b.remind, tz])).rows[0].id;
  }
  res.status(201).json({ results, feedId });
}));

/** Linked calendars. The link itself isn't sent back (it often contains a private token). */
schoolCalendar.get("/school-calendar/feeds", ah(async (req, res) => {
  const pid = typeof req.query.projectId === "string" ? req.query.projectId : null;
  const r = await db().query<any>(
    `SELECT f.id, f.project_id, f.name, f.remind, f.last_synced_at, f.last_error, f.created_at, p.name AS project_name, f.url
     FROM calendar_feeds f JOIN projects p ON p.id=f.project_id WHERE f.workspace_id=$1 AND f.user_id=$2 ${pid ? "AND f.project_id=$3" : ""} ORDER BY f.created_at`,
    pid ? [ws(req), actor(req), pid] : [ws(req), actor(req)]);
  res.json(r.rows.map(({ url, ...f }) => ({ ...f, host: (() => { try { return new URL(url).host; } catch { return ""; } })() })));
}));

schoolCalendar.post("/school-calendar/feeds/:id/sync", requireRole("member"), limit, ah(async (req, res) => {
  const own = await db().query("SELECT 1 FROM calendar_feeds WHERE id=$1 AND workspace_id=$2 AND user_id=$3", [idParam(req), ws(req), actor(req)]);
  if (!own.rows.length) throw notFound("Calendar link");
  try { res.json(await syncFeed(idParam(req))); }
  catch (e) { if (e instanceof CalendarError) throw new HttpError(e.status, e.message, "calendar_error"); throw new HttpError(502, (e as any)?.message ?? "Couldn't sync that calendar.", "calendar_error"); }
}));

schoolCalendar.delete("/school-calendar/feeds/:id", ah(async (req, res) => {
  await db().query("DELETE FROM calendar_feeds WHERE id=$1 AND workspace_id=$2 AND user_id=$3", [idParam(req), ws(req), actor(req)]);
  res.json({ ok: true });
}));
