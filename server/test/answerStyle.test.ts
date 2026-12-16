import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";
import { startMockAnthropic, type MockCall } from "./mockAnthropic.js";

// Answer preferences: Orbital learns what a person had to ask for, and includes it next time.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbital-style-test-"));
let mock: { url: string; calls: MockCall[]; close: () => void };
let server: Server;
let base = "";

class Browser {
  cookie = "";
  constructor(private ip: string) {}
  async req(method: string, url: string, body?: unknown) {
    const res = await fetch(base + url, { method, headers: { "content-type": "application/json", "x-orbital-request": "1", "x-forwarded-for": this.ip, cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const text = await res.text();
    try { return { status: res.status, data: JSON.parse(text), text }; } catch { return { status: res.status, data: null as any, text }; }
  }
  async ask(conversationId: string, content: string) {
    const before = mock.calls.length;
    const r = await this.req("POST", `/api/conversations/${conversationId}/messages`, { content });
    assert.equal(r.status, 200);
    const call = mock.calls.slice(before).find((x) => x.body.stream && !x.body.output_config?.format);
    assert.ok(call, "a streaming chat request was made");
    return JSON.stringify(call!.body.system);
  }
}
async function until<T>(fn: () => Promise<T | undefined | null | false>, ms = 8000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 120));
  }
}

const ana = new Browser("10.9.0.1");
const ben = new Browser("10.9.0.2");

before(async () => {
  mock = await startMockAnthropic();
  Object.assign(process.env, {
    ORBITAL_DATA_DIR: dir, AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "test-key-not-real", ANTHROPIC_BASE_URL: mock.url,
    RESEARCH_WIKIPEDIA: "false", RESEARCH_OPENALEX: "false", DATABASE_URL: process.env.TEST_DATABASE_URL || "",
  });
  const { createApp } = await import("../index.js");
  const app = await createApp();
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
  assert.equal((await ana.req("POST", "/api/auth/signup", { email: "ana@example.com", password: "long enough password" })).status, 201);
  assert.equal((await ben.req("POST", "/api/auth/signup", { email: "ben@example.com", password: "long enough password" })).status, 201);
});

after(async () => {
  server?.close();
  mock?.close();
  const { db } = await import("../db/client.js");
  await db().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const prefs = async (b: Browser) => (await b.req("GET", "/api/answer-preferences")).data;

test("chat is told to include the obvious next step, such as how to cite a quote", async () => {
  const c = await ana.req("POST", "/api/conversations", {});
  const sys = await ana.ask(c.data.id, "Give me a quote about perseverance.");
  assert.match(sys, /how to cite it/);
  assert.match(sys, /Never invent a source/);
  assert.doesNotMatch(sys, /answer_preferences/, "nothing learned yet");
});

test("a follow-up asking for what was missing becomes a preference used in later answers", async () => {
  const c = await ana.req("POST", "/api/conversations", {});
  await ana.ask(c.data.id, "Give me a quote from Frederick Douglass.");
  await ana.ask(c.data.id, "How do I cite that in parentheses?");
  const p = await until(async () => (await prefs(ana)).preferences.find((x: any) => x.topic === "quotes"));
  assert.match(p.rule, /in-text citation/);
  assert.equal(p.origin, "learned");
  assert.equal(p.timesSeen, 1);
  assert.match(p.example, /cite that in parentheses/);

  // A new conversation already knows.
  const c2 = await ana.req("POST", "/api/conversations", {});
  const sys = await ana.ask(c2.data.id, "Give me a quote about courage.");
  assert.match(sys, /<answer_preferences>[\s\S]*\(quotes\) When giving a quotation, also give a ready-to-use in-text citation/);
  assert.match(sys, /never justify inventing a source/);

  // Asked again: the same preference gets stronger, not duplicated.
  await ana.ask(c2.data.id, "And the citation?");
  await until(async () => (await prefs(ana)).preferences.find((x: any) => x.id === p.id && x.timesSeen === 2));
  assert.equal((await prefs(ana)).preferences.length, 1);

  // Preferences are personal: Ben's chat doesn't get Ana's.
  const cb = await ben.req("POST", "/api/conversations", {});
  assert.doesNotMatch(await ben.ask(cb.data.id, "Give me a quote."), /answer_preferences/);
});

test("ordinary follow-ups teach nothing; stated rules are saved as said, without markup", async () => {
  const c = await ben.req("POST", "/api/conversations", {});
  await ben.ask(c.data.id, "What is photosynthesis?");
  await ben.ask(c.data.id, "Thanks! What about respiration?");
  await ben.ask(c.data.id, "From now on, start with a summary.");
  const p = await until(async () => (await prefs(ben)).preferences.find((x: any) => x.origin === "stated"));
  assert.equal((await prefs(ben)).preferences.length, 1, "the plain follow-up taught nothing");
  assert.doesNotMatch(p.rule, /[<>]/, "angle brackets are stripped so a rule can't pose as prompt tags");
});

test("people can edit, add, switch off and delete preferences, and turn learning off", async () => {
  const list = (await prefs(ana)).preferences;
  const id = list[0].id;
  assert.equal((await ana.req("PATCH", `/api/answer-preferences/${id}`, { active: false })).data.active, false);
  const c = await ana.req("POST", "/api/conversations", {});
  assert.doesNotMatch(await ana.ask(c.data.id, "A quote please."), /answer_preferences/, "switched-off rules aren't used");

  const edited = (await ana.req("PATCH", `/api/answer-preferences/${id}`, { rule: "Cite quotes in MLA: (Author page).", active: true })).data;
  assert.equal(edited.origin, "added", "wording the person wrote is theirs");
  const added = await ana.req("POST", "/api/answer-preferences", { rule: "Keep answers under 150 words.", topic: "" });
  assert.equal(added.status, 201);
  assert.equal((await ana.req("POST", "/api/answer-preferences", { rule: "x" })).status, 400);
  assert.match(await ana.ask(c.data.id, "Another quote."), /Cite quotes in MLA[\s\S]*Keep answers under 150 words/);

  // Ben can't touch Ana's.
  assert.equal((await ben.req("DELETE", `/api/answer-preferences/${id}`)).status, 404);

  // Learned rules re-found later keep the person's own wording.
  await ana.ask(c.data.id, "How do I cite it?");
  await until(async () => (await prefs(ana)).preferences.find((x: any) => x.id === id && x.timesSeen === 3));
  assert.equal((await prefs(ana)).preferences.find((x: any) => x.id === id).rule, "Cite quotes in MLA: (Author page).");

  // Learning off: follow-ups teach nothing new.
  await ana.req("PUT", "/api/preferences", { learnAnswerStyle: false });
  assert.equal((await prefs(ana)).learning, false);
  const before = mock.calls.length;
  await ana.ask(c.data.id, "From now on, use bullet points.");
  await new Promise((r) => setTimeout(r, 800));
  assert.ok(!mock.calls.slice(before).some((x) => Object.keys(x.body.output_config?.format?.schema?.properties ?? {}).includes("lesson")), "no learning call made");

  assert.equal((await ana.req("DELETE", `/api/answer-preferences/${added.data.id}`)).status, 204);
  assert.equal((await ana.req("DELETE", "/api/answer-preferences")).data.deleted, 1);
  assert.equal((await prefs(ana)).preferences.length, 0);
});
