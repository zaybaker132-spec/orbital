import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer, type Server } from "node:http";
import { AI_TOOLS, COMPUTERS, DEVICES, HEARD_FROM, NOTES_APPS, PERSONAS, REMEMBER, SCALE } from "../../shared/waitlist.js";

// The website's beta sign-up posts to the waitlist from orbitalai.us; nothing else is opened to other sites.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbital-site-signup-test-"));
Object.assign(process.env, { ORBITAL_DATA_DIR: dir, AI_PROVIDER: "none", DATABASE_URL: process.env.TEST_DATABASE_URL || "", RESEARCH_WIKIPEDIA: "false", RESEARCH_OPENALEX: "false" });
delete process.env.ORBITAL_SITE_ORIGINS;
let server: Server;
let base = "";
// A stand-in for the email provider (Resend): records what would be sent instead of mailing anyone.
const outbox: any[] = [];
const mailer = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => { outbox.push({ path: req.url, auth: req.headers.authorization, ...JSON.parse(raw) }); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ id: `test-${outbox.length}` })); });
});
before(async () => {
  await new Promise<void>((r) => mailer.listen(0, "127.0.0.1", () => r()));
  const m = mailer.address();
  Object.assign(process.env, { RESEND_API_KEY: "test-key", RESEND_API_URL: `http://127.0.0.1:${typeof m === "object" && m ? m.port : 0}`, ORBITAL_EMAIL_FROM: "Orbital <hello@example.test>", ORBITAL_PUBLIC_URL: "https://app.example.test" });
  const { createApp } = await import("../index.js");
  const app = await createApp();
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
});
after(async () => {
  server?.close();
  mailer.close();
  const { db } = await import("../db/client.js");
  await db().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const entry = { email: "beta@example.test", persona: PERSONAS[0], remember: [REMEMBER[0]], scale: SCALE[0], aiTools: [AI_TOOLS[0]], notesApps: [NOTES_APPS[0]], computers: [COMPUTERS[0]], devices: [DEVICES[0]], heardFrom: HEARD_FROM[0], consent: true };

test("orbitalai.us may sign people up for the beta", async () => {
  const pre = await fetch(`${base}/api/public/waitlist`, { method: "OPTIONS", headers: { origin: "https://orbitalai.us", "access-control-request-method": "POST", "access-control-request-headers": "content-type,x-orbital-request" } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), "https://orbitalai.us");
  assert.match(pre.headers.get("access-control-allow-headers") ?? "", /x-orbital-request/);
  assert.equal(pre.headers.get("access-control-allow-credentials"), null, "no cookies cross-site");

  const r = await fetch(`${base}/api/public/waitlist`, { method: "POST", headers: { origin: "https://orbitalai.us", "content-type": "application/json", "x-orbital-request": "1" }, body: JSON.stringify(entry) });
  assert.equal(r.status, 201, await r.clone().text());
  assert.equal(r.headers.get("access-control-allow-origin"), "https://orbitalai.us");
  const body: any = await r.json();
  assert.equal(body.ok, true);
  assert.equal(typeof body.position, "number");
});

test("signing up sends the person an automatic confirmation email", async () => {
  outbox.length = 0;
  const r = await fetch(`${base}/api/public/waitlist`, { method: "POST", headers: { origin: "https://orbitalai.us", "content-type": "application/json", "x-orbital-request": "1" }, body: JSON.stringify({ ...entry, email: "mail-me@example.test" }) });
  const body: any = await r.json();
  assert.equal(body.confirmation, "sent", "only reported as sent when the provider accepted it");
  assert.equal(outbox.length, 1);
  const mail = outbox[0];
  assert.equal(mail.path, "/emails");
  assert.deepEqual(mail.to, ["mail-me@example.test"]);
  assert.match(mail.subject, /Orbital beta/);
  assert.match(mail.text, /on the list for the Orbital beta/);
  const confirm = mail.text.match(/https:\/\/app\.example\.test\/api\/public\/waitlist\/confirm\?token=[\w-]+/)?.[0];
  assert.ok(confirm, "has a confirm link");
  assert.match(mail.headers["List-Unsubscribe"], /unsubscribe\?token=/);
  // The confirm link works.
  const c = await fetch(confirm.replace("https://app.example.test", base));
  assert.equal(c.status, 200);
  assert.match(await c.text(), /confirmed/);

  // Signing up again with a confirmed address doesn't send another email.
  const again: any = await (await fetch(`${base}/api/public/waitlist`, { method: "POST", headers: { origin: "https://orbitalai.us", "content-type": "application/json", "x-orbital-request": "1" }, body: JSON.stringify({ ...entry, email: "mail-me@example.test" }) })).json();
  assert.equal(again.confirmation, "already_confirmed");
  assert.equal(outbox.length, 1);
});

test("if the provider refuses, the sign-up says it wasn't sent", async () => {
  const saved = mailer.listeners("request")[0] as any;
  mailer.removeAllListeners("request");
  mailer.on("request", (_q, res) => { res.statusCode = 422; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ message: "domain not verified" })); });
  try {
    const r: any = await (await fetch(`${base}/api/public/waitlist`, { method: "POST", headers: { origin: "https://orbitalai.us", "content-type": "application/json", "x-orbital-request": "1" }, body: JSON.stringify({ ...entry, email: "bounce@example.test" }) })).json();
    assert.equal(r.ok, true, "they're still on the list");
    assert.equal(r.confirmation, "failed");
  } finally { mailer.removeAllListeners("request"); mailer.on("request", saved); }
});

test("other sites and other routes stay closed", async () => {
  const evil = await fetch(`${base}/api/public/waitlist`, { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "POST" } });
  assert.equal(evil.headers.get("access-control-allow-origin"), null);
  const other = await fetch(`${base}/api/auth/me`, { headers: { origin: "https://orbitalai.us" } });
  assert.equal(other.headers.get("access-control-allow-origin"), null);
  const noHeader = await fetch(`${base}/api/public/waitlist`, { method: "POST", headers: { origin: "https://orbitalai.us", "content-type": "application/json" }, body: JSON.stringify({ ...entry, email: "b2@example.test" }) });
  assert.equal(noHeader.status, 403, "the request header is still required");
});

test("orbitalai.us can show how many have applied, without anyone's details", async () => {
  const { resetWaitlistCountCache } = await import("../routes/waitlist.js");
  resetWaitlistCountCache();
  const get = () => fetch(`${base}/api/public/waitlist/count`, { headers: { origin: "https://orbitalai.us" } });
  const start = (await (await get()).json()) as { count: number };
  // Test addresses at example.com don't count; a real-looking one does.
  for (const email of ["someone@example.com", "count-me@example.test"]) {
    const r = await fetch(`${base}/api/public/waitlist`, { method: "POST", headers: { "content-type": "application/json", "x-orbital-request": "1", origin: "https://orbitalai.us" }, body: JSON.stringify({ ...entry, email }) });
    assert.equal(r.status, 201);
  }
  resetWaitlistCountCache();
  const r = await get();
  assert.equal(r.headers.get("access-control-allow-origin"), "https://orbitalai.us");
  const body = (await r.json()) as { count: number };
  assert.deepEqual(Object.keys(body), ["count"]);
  assert.equal(body.count, start.count + 1);
  // Other sites get the number too (it's public) but no CORS header, so their pages can't read it.
  const other = await fetch(`${base}/api/public/waitlist/count`, { headers: { origin: "https://evil.example" } });
  assert.equal(other.headers.get("access-control-allow-origin"), null);
});
