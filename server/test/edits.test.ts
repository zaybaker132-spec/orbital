import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";

// Partial edits change only what was sent, and background jobs that can never succeed stop at once.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbital-edits-test-"));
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
  assert.equal((await req("POST", "/api/auth/signup", { email: "edits@example.com", password: "long enough password" })).status, 201);
  wsId = (await req("GET", "/api/auth/me")).data.workspaces[0].id;
});
after(async () => { server?.close(); const { db } = await import("../db/client.js"); await db().close(); fs.rmSync(dir, { recursive: true, force: true }); });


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

test("a background job with no handler fails at once instead of retrying", async () => {
  const { db } = await import("../db/client.js");
  const { enqueue } = await import("../lib/jobs.js");
  const id = await enqueue(wsId, "no.such.job", {});
  const job = await until(async () => (await db().query<any>("SELECT status, attempts, run_after FROM jobs WHERE id=$1", [id])).rows.find((j) => j.status === "failed"));
  assert.equal(job.attempts, 1, "tried once, not retried");
  assert.equal(job.run_after, null);
});
