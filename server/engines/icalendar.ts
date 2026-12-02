/**
 * Reading school calendars (.ics): Google Classroom / Google Calendar, Canvas, Moodle, Schoology,
 * Outlook. Each event is an assignment or class date; repeating events (timetables) are recognised
 * so they can be left out. Pure functions, no database.
 */

export interface IcsEvent {
  uid: string;
  title: string;
  description: string;
  url: string | null;
  /** The due day as written in the calendar's own clock, or converted from UTC. */
  start: { date: string; time: string | null; utc: boolean; tz: string | null };
  repeating: boolean;
  cancelled: boolean;
}
export interface IcsCalendar { name: string | null; events: IcsEvent[] }

const unescape = (s: string) => s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

/** Unfold continuation lines (RFC 5545 §3.1) and split into properties. */
function lines(text: string): { name: string; params: Record<string, string>; value: string }[] {
  const raw = text.replace(/\r\n|\r/g, "\n").split("\n");
  const unfolded: string[] = [];
  for (const l of raw) {
    if ((l.startsWith(" ") || l.startsWith("\t")) && unfolded.length) unfolded[unfolded.length - 1] += l.slice(1);
    else unfolded.push(l);
  }
  const out: { name: string; params: Record<string, string>; value: string }[] = [];
  for (const l of unfolded) {
    if (!l.trim()) continue;
    // NAME;PARAM=a;PARAM="b:c":value (the first colon outside quotes ends the name part)
    let i = 0, quoted = false;
    for (; i < l.length; i++) { if (l[i] === '"') quoted = !quoted; else if (l[i] === ":" && !quoted) break; }
    if (i >= l.length) continue;
    const [name, ...ps] = l.slice(0, i).split(";");
    const params: Record<string, string> = {};
    for (const p of ps) { const eq = p.indexOf("="); if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, ""); }
    out.push({ name: name.toUpperCase(), params, value: l.slice(i + 1) });
  }
  return out;
}

function parseDate(value: string, params: Record<string, string>): IcsEvent["start"] | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (params.VALUE === "DATE" || !m[4]) return { date, time: null, utc: false, tz: null };
  return { date, time: `${m[4]}:${m[5]}`, utc: !!m[7], tz: m[7] ? null : params.TZID ?? null };
}

export function parseIcs(text: string): IcsCalendar[] {
  const cals: IcsCalendar[] = [];
  let cal: IcsCalendar | null = null;
  let ev: Partial<IcsEvent> & { start?: IcsEvent["start"] } | null = null;
  let depth = 0; // nested components inside an event (VALARM) are skipped
  for (const p of lines(text)) {
    if (p.name === "BEGIN") {
      const what = p.value.toUpperCase();
      if (what === "VCALENDAR") { cal = { name: null, events: [] }; cals.push(cal); }
      else if (what === "VEVENT" && cal) { ev = { title: "", description: "", url: null, repeating: false, cancelled: false }; depth = 0; }
      else if (ev) depth++;
      continue;
    }
    if (p.name === "END") {
      const what = p.value.toUpperCase();
      if (what === "VEVENT" && ev && cal) {
        if (ev.start) cal.events.push({ uid: ev.uid || `${ev.title}|${ev.start.date}`, title: (ev.title || "Untitled").trim(), description: (ev.description ?? "").trim(), url: ev.url ?? null, start: ev.start, repeating: !!ev.repeating, cancelled: !!ev.cancelled });
        ev = null;
      } else if (ev && depth > 0) depth--;
      else if (what === "VCALENDAR") cal = null;
      continue;
    }
    if (ev && depth === 0) {
      switch (p.name) {
        case "UID": ev.uid = p.value.trim().slice(0, 300); break;
        case "SUMMARY": ev.title = unescape(p.value).slice(0, 300); break;
        case "DESCRIPTION": ev.description = unescape(p.value).slice(0, 4000); break;
        case "URL": if (/^https?:\/\//i.test(p.value.trim())) ev.url = p.value.trim().slice(0, 1000); break;
        case "DTSTART": ev.start = parseDate(p.value, p.params) ?? ev.start; break;
        case "RRULE": case "RDATE": ev.repeating = true; break;
        case "RECURRENCE-ID": ev.repeating = true; break;
        case "STATUS": ev.cancelled = /^CANCELLED$/i.test(p.value.trim()); break;
      }
    } else if (cal && !ev && p.name === "X-WR-CALNAME") cal.name = unescape(p.value).trim().slice(0, 120) || null;
  }
  // A link in the description (Google Classroom, Canvas) when there's no URL property.
  for (const c of cals) for (const e of c.events) if (!e.url) e.url = /https?:\/\/[^\s<>"]+/.exec(e.description)?.[0]?.replace(/[).,]+$/, "") ?? null;
  return cals;
}

/** The day something is due, in the person's time zone (UTC times are converted; others are as written). */
export function dueDay(e: IcsEvent, timeZone: string): string {
  if (!e.start.utc || !e.start.time) return e.start.date;
  const [y, mo, d] = e.start.date.split("-").map(Number), [h, mi] = e.start.time.split(":").map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi);
  try { return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms)); }
  catch { return e.start.date; }
}

/** "Classroom: Biology 101" / "Biology 101 - Google Classroom" / "Canvas: …" → "Biology 101". */
export function className(name: string | null): string {
  if (!name) return "School calendar";
  const n = name.replace(/^(google\s+)?classroom\s*[:\-–]\s*/i, "").replace(/\s*[\-–|]\s*((google\s+)?classroom|canvas|moodle|schoology)$/i, "").replace(/^(canvas|moodle|schoology)\s+(calendar\s+)?[:\-–]\s*/i, "").trim();
  return n || name;
}
