import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http, { type Server } from "node:http";

// School calendars: .ics files and links (Google Classroom/Calendar, Canvas) become a project per class
// and a task per assignment; re-imports and syncs update in place; repeating classes are left out.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbital-cal-test-"));
Object.assign(process.env, { ORBITAL_DATA_DIR: dir, AI_PROVIDER: "none", DATABASE_URL: process.env.TEST_DATABASE_URL || "", ORBITAL_ALLOW_PRIVATE_WEBHOOKS: "true", RESEARCH_WIKIPEDIA: "false", RESEARCH_OPENALEX: "false" });

const y = new Date().getUTCFullYear() + 1; // always in the future
const CLASSROOM = [
  "BEGIN:VCALENDAR", "PRODID:-//Google Inc//Google Calendar 70.9054//EN", "VERSION:2.0", "X-WR-CALNAME:Classroom: Biology 101", "X-WR-TIMEZONE:America/New_York",
  "BEGIN:VEVENT", `DTSTART;VALUE=DATE:${y}0310`, `DTEND;VALUE=DATE:${y}0311`, "UID:lab-report-1@google.com", "SUMMARY:Lab report: Photosynthesis",
  "DESCRIPTION:Write up the leaf experiment.\\nhttps://classroom.google.com/c/MTIz/a/NDU2/det", " ails", "BEGIN:VALARM", "TRIGGER:-PT10M", "SUMMARY:ignore me", "END:VALARM", "END:VEVENT",
  "BEGIN:VEVENT", `DTSTART:${y}0315T035900Z`, "UID:quiz-2@google.com", "SUMMARY:Quiz: Cells", "END:VEVENT",
  "BEGIN:VEVENT", "DTSTART;TZID=America/New_York:20200101T090000", "RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "UID:class-meets@google.com", "SUMMARY:Biology class", "END:VEVENT",
  "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20200105", "UID:old@google.com", "SUMMARY:Old homework", "END:VEVENT",
  "END:VCALENDAR", "",
].join("\r\n");
let canvasEssayDay = 12, canvasCancelled = false;
const canvas = () => [
  "BEGIN:VCALENDAR", "X-WR-CALNAME:English 10 - Canvas",
  "BEGIN:VEVENT", `DTSTART:${y}04${String(canvasEssayDay).padStart(2, "0")}T170000Z`, "UID:event-assignment-77", "SUMMARY:Essay 2 [ENG 10]", "URL;VALUE=URI:https://school.instructure.com/courses/5/assignments/77", "END:VEVENT",
  "BEGIN:VEVENT", `DTSTART:${y}0420T170000Z`, "UID:event-assignment-78", "SUMMARY:Reading log", canvasCancelled ? "STATUS:CANCELLED" : "STATUS:CONFIRMED", "END:VEVENT",
  "END:VCALENDAR",
].join("\n");
let server: Server, feed: Server, base = "", feedUrl = "", cookie = "";
const req = async (method: string, url: string, body?: unknown) => {
  const res = await fetch(base + url, { method, headers: { "content-type": "application/json", "x-orbital-request": "1", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
  const t = await res.text(); let data: any = t; try { data = JSON.parse(t); } catch { /* text */ }
  return { status: res.status, data };
};
before(async () => {
  feed = http.createServer((q, r) => {
    if (q.url === "/canvas.ics") { r.setHeader("content-type", "text/calendar"); return r.end(canvas()); }
    r.setHeader("content-type", "text/html"); r.end("<html>Not a calendar</html>");
  });
  await new Promise<void>((ok) => feed.listen(0, "127.0.0.1", ok));
  feedUrl = `http://127.0.0.1:${(feed.address() as any).port}`;
  const { createApp } = await import("../index.js");
  const app = await createApp();
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  base = `http://127.0.0.1:${(server.address() as any).port}`;
  assert.equal((await req("POST", "/api/auth/signup", { email: "student@example.com", password: "long enough password" })).status, 201);
});
after(async () => { server?.close(); feed.close(); const { db } = await import("../db/client.js"); await db().close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("calendar reader: folded lines, all-day and UTC times, repeating classes, alarms, links, class names", async () => {
  const { parseIcs, dueDay, className } = await import("../engines/icalendar.js");
  const [c] = parseIcs(CLASSROOM);
  assert.equal(c.name, "Classroom: Biology 101");
  assert.equal(className(c.name), "Biology 101");
  assert.equal(className("English 10 - Canvas"), "English 10");
  assert.equal(c.events.length, 4);
  const lab = c.events[0];
  assert.equal(lab.title, "Lab report: Photosynthesis");
  assert.equal(lab.url, "https://classroom.google.com/c/MTIz/a/NDU2/details", "the folded link is joined back together");
  assert.match(lab.description, /leaf experiment\.\n/);
  assert.equal(dueDay(lab, "America/New_York"), `${y}-03-10`);
  // 03:59 UTC on the 15th is still the 14th in New York.
  assert.equal(dueDay(c.events[1], "America/New_York"), `${y}-03-14`);
  assert.equal(dueDay(c.events[1], "Europe/London"), `${y}-03-15`);
  assert.equal(c.events[2].repeating, true);
});

test("school calendar: preview, import a file, re-import without duplicates", async () => {
  const bad = await req("POST", "/api/school-calendar/preview", { text: "hello" });
  assert.equal(bad.status, 422); assert.match(bad.data.error, /calendar file/);
  const p = await req("POST", "/api/school-calendar/preview", { text: CLASSROOM, timeZone: "America/New_York" });
  assert.equal(p.status, 200);
  assert.deepEqual({ ...p.data.calendars[0], sample: undefined }, { name: "Classroom: Biology 101", className: "Biology 101", total: 3, upcoming: 2, repeating: 1, sample: undefined });
  assert.deepEqual(p.data.calendars[0].sample.map((s: any) => s.title), ["Lab report: Photosynthesis", "Quiz: Cells"]);

  const imp = await req("POST", "/api/school-calendar/import", { text: CLASSROOM, timeZone: "America/New_York", upcomingOnly: true, remind: true });
  assert.equal(imp.status, 201, JSON.stringify(imp.data));
  const r = imp.data.results[0];
  assert.deepEqual({ name: r.projectName, added: r.added, skipped: r.skipped }, { name: "Biology 101", added: 2, skipped: 2 });
  const project = (await req("GET", `/api/projects/${r.projectId}`)).data;
  assert.equal(project.name, "Biology 101");
  const lab = project.tasks.find((t: any) => t.title === "Lab report: Photosynthesis");
  assert.equal(lab.due_date.slice(0, 10), `${y}-03-10`);
  assert.equal(lab.link, "https://classroom.google.com/c/MTIz/a/NDU2/details");
  const reminders = (await req("GET", "/api/reminders")).data.filter((x: any) => x.item_type === "task");
  assert.equal(reminders.length, 2, "a reminder the evening before each");
  assert.ok(reminders.every((x: any) => Date.parse(x.due_at) > Date.now()));

  // Importing the same file again into that class: nothing duplicated.
  const again = await req("POST", "/api/school-calendar/import", { text: CLASSROOM, timeZone: "America/New_York", projectId: r.projectId, remind: true });
  assert.deepEqual([again.data.results[0].added, again.data.results[0].updated], [0, 0]);
  assert.equal((await req("GET", `/api/projects/${r.projectId}`)).data.tasks.length, 2);
  assert.equal((await req("GET", "/api/reminders")).data.filter((x: any) => x.item_type === "task").length, 2);
});

test("school calendar: a link stays in sync (moved, cancelled), and bad links are explained", async () => {
  const notCal = await req("POST", "/api/school-calendar/preview", { url: `${feedUrl}/page` });
  assert.equal(notCal.status, 422); assert.match(notCal.data.error, /didn't return a calendar/);
  const imp = await req("POST", "/api/school-calendar/import", { url: `${feedUrl}/canvas.ics`, timeZone: "America/Los_Angeles", keepInSync: true, remind: false });
  assert.equal(imp.status, 201, JSON.stringify(imp.data));
  const r = imp.data.results[0];
  assert.equal(r.projectName, "English 10");
  assert.equal(r.added, 2);
  const feeds = (await req("GET", "/api/school-calendar/feeds")).data;
  assert.equal(feeds.length, 1);
  assert.equal(feeds[0].url, undefined, "the private link isn't sent back");
  assert.equal(feeds[0].host, new URL(feedUrl).host);
  const essay = () => req("GET", `/api/projects/${r.projectId}`).then((x) => x.data.tasks);
  assert.equal((await essay()).find((t: any) => t.title === "Essay 2 [ENG 10]").link, "https://school.instructure.com/courses/5/assignments/77");

  // The teacher moves the essay and cancels the reading log; the student ticked nothing off yet.
  canvasEssayDay = 19; canvasCancelled = true;
  const s = await req("POST", `/api/school-calendar/feeds/${feeds[0].id}/sync`);
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.deepEqual([s.data.updated, s.data.removed], [1, 1]);
  const tasks = await essay();
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].due_date.slice(0, 10), `${y}-04-19`);
  // Stop syncing.
  assert.equal((await req("DELETE", `/api/school-calendar/feeds/${feeds[0].id}`)).status, 200);
  assert.equal((await req("GET", "/api/school-calendar/feeds")).data.length, 0);
  assert.equal((await essay()).length, 1, "the tasks stay");
});
