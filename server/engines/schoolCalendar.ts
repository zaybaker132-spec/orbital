import { db } from "../db/client.js";
import { log } from "../lib/log.js";
import { logActivity } from "../lib/activity.js";
import { fetchPublic } from "./clipper.js";
import { className, dueDay, parseIcs, type IcsCalendar } from "./icalendar.js";
import { fromWallTime } from "../../shared/recurrence.js";

/**
 * School calendars → Orbital. Each calendar (a class) becomes a project; each assignment a task with
 * its due date, the assignment's text and a link back to it; optionally a reminder the evening
 * before. Re-importing or syncing a link updates tasks in place (by the event's UID), drops
 * cancelled ones you haven't finished, and never touches what you've ticked off.
 */
export class CalendarError extends Error { constructor(public status: number, message: string) { super(message); } }

const localToday = (tz: string) => { try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); } catch { return new Date().toISOString().slice(0, 10); } };
const addDays = (date: string, n: number) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function readCalendars(text: string): IcsCalendar[] {
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new CalendarError(422, "That isn't a calendar file. Look for a file ending in .ics, or a calendar link (often called iCal, ICS or a feed).");
  const cals = parseIcs(text).filter((c) => c.events.length);
  if (!cals.length) throw new CalendarError(422, "That calendar has no events in it.");
  return cals;
}

/** The calendar at a link (https or webcal), fetched safely (no private addresses, 5 MB, 15 s). */
export async function fetchCalendar(raw: string): Promise<string> {
  const url = raw.trim().replace(/^webcals?:\/\//i, "https://");
  let r;
  try { r = await fetchPublic(url); } catch (e: any) { throw new CalendarError(e?.status ?? 502, e?.message ?? "Couldn't reach that calendar link."); }
  const text = r.body.toString("utf8");
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new CalendarError(422, "That link didn't return a calendar. Copy the calendar's iCal/ICS link, not the page you see it on.");
  return text;
}

export function summarise(cals: IcsCalendar[], tz: string) {
  const today = localToday(tz);
  return cals.map((c) => {
    const items = c.events.filter((e) => !e.repeating && !e.cancelled);
    const upcoming = items.filter((e) => dueDay(e, tz) >= today).sort((a, b) => dueDay(a, tz).localeCompare(dueDay(b, tz)));
    return {
      name: c.name, className: className(c.name), total: items.length, upcoming: upcoming.length,
      repeating: c.events.filter((e) => e.repeating).length,
      sample: upcoming.slice(0, 5).map((e) => ({ title: e.title, date: dueDay(e, tz) })),
    };
  });
}

export interface ImportOptions { workspaceId: string; userId: string; projectId?: string | null; upcomingOnly: boolean; remind: boolean; tz: string }

export async function importCalendar(cal: IcsCalendar, o: ImportOptions) {
  const today = localToday(o.tz);
  let projectId = o.projectId ?? null;
  const name = className(cal.name);
  if (!projectId) {
    projectId = (await db().query<{ id: string }>("INSERT INTO projects(workspace_id, name, description) VALUES ($1,$2,$3) RETURNING id",
      [o.workspaceId, name.slice(0, 200), `Assignments from the "${cal.name ?? name}" calendar.`])).rows[0].id;
    await logActivity(o.workspaceId, "project.created", name, { type: "project", id: projectId });
  }
  let added = 0, updated = 0, removed = 0, skipped = 0;
  for (const e of cal.events) {
    if (e.repeating) { skipped++; continue; } // timetables (repeating classes), not assignments
    const date = dueDay(e, o.tz);
    const existing = (await db().query<{ id: string; title: string; due_date: string | null; done: boolean; details: string | null; link: string | null }>(
      "SELECT id, title, due_date::text, done, details, link FROM tasks WHERE project_id=$1 AND external_uid=$2", [projectId, e.uid])).rows[0];
    if (e.cancelled) {
      if (existing && !existing.done) { await db().query("DELETE FROM tasks WHERE id=$1", [existing.id]); removed++; }
      continue;
    }
    if (existing) {
      if (existing.title !== e.title || existing.due_date !== date || (existing.details ?? "") !== e.description || existing.link !== e.url) {
        await db().query("UPDATE tasks SET title=$2, due_date=$3, details=$4, link=$5 WHERE id=$1", [existing.id, e.title, date, e.description || null, e.url]);
        updated++;
      }
      continue;
    }
    if (o.upcomingOnly && date < today) { skipped++; continue; }
    const t = (await db().query<{ id: string }>(
      `INSERT INTO tasks(workspace_id, project_id, title, due_date, details, link, external_uid, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,(SELECT COALESCE(max(sort),0)+1 FROM tasks WHERE project_id=$2)) RETURNING id`,
      [o.workspaceId, projectId, e.title, date, e.description || null, e.url, e.uid])).rows[0];
    added++;
    // A reminder the evening before (6 PM), or that morning at 8 if the evening before has passed.
    if (o.remind && date >= today) {
      const [y, m, d] = addDays(date, -1).split("-").map(Number);
      let at = fromWallTime(y, m, d, 18, 0, o.tz);
      if (at <= Date.now()) { const [y2, m2, d2] = date.split("-").map(Number); at = fromWallTime(y2, m2, d2, 8, 0, o.tz); }
      if (at > Date.now()) {
        await db().query("INSERT INTO reminders(workspace_id, user_id, title, note, due_at, item_type, item_id) VALUES ($1,$2,$3,$4,$5,'task',$6)",
          [o.workspaceId, o.userId, e.title.slice(0, 300), `${name} · due ${date}`, new Date(at).toISOString(), t.id]);
      }
    }
  }
  return { projectId, projectName: name, added, updated, removed, skipped };
}

/** Check one linked calendar for new, changed or cancelled assignments. */
export async function syncFeed(feedId: string) {
  const f = (await db().query<any>("SELECT * FROM calendar_feeds WHERE id=$1", [feedId])).rows[0];
  if (!f) return null;
  try {
    const cals = readCalendars(await fetchCalendar(f.url));
    const merged = { name: cals[0].name, events: cals.flatMap((c) => c.events) };
    const r = await importCalendar(merged, { workspaceId: f.workspace_id, userId: f.user_id, projectId: f.project_id, upcomingOnly: true, remind: f.remind, tz: f.time_zone });
    await db().query("UPDATE calendar_feeds SET last_synced_at=now(), last_error=NULL WHERE id=$1", [f.id]);
    return r;
  } catch (e: any) {
    await db().query("UPDATE calendar_feeds SET last_synced_at=now(), last_error=$2 WHERE id=$1", [f.id, String(e?.message ?? e).slice(0, 300)]);
    throw e;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
/** Every hour, sync the links that haven't been checked for 6 hours. */
export function startCalendarFeeds(intervalMs = 60 * 60_000) {
  if (timer) return;
  timer = setInterval(async () => {
    try {
      const due = (await db().query<{ id: string }>("SELECT id FROM calendar_feeds WHERE last_synced_at IS NULL OR last_synced_at < now() - interval '6 hours' LIMIT 50")).rows;
      for (const f of due) await syncFeed(f.id).catch(() => {});
    } catch (e) { log.warn("calendar sync failed", { err: e }); }
  }, intervalMs);
  timer.unref?.();
}
export function stopCalendarFeeds() { if (timer) clearInterval(timer); timer = null; }
