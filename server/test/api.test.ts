import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";

// Isolated, AI-free environment: exercises everything that must work without an AI provider.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbital-test-"));
process.env.ORBITAL_DATA_DIR = dir;
process.env.AI_PROVIDER = "none";
process.env.RESEARCH_WIKIPEDIA = "false";
process.env.RESEARCH_OPENALEX = "false";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "";
process.env.ORBITAL_ADMIN_EMAILS = "alice@example.com";

let server: Server;
let base = "";

class Client {
  cookie = "";
  async req(method: string, url: string, body?: unknown) {
    const res = await fetch(base + url, {
      method,
      headers: { "content-type": "application/json", "x-orbital-request": "1", cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const text = await res.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch { /* SSE or text */ }
    return { status: res.status, data, text };
  }
}

const settle = () => new Promise((r) => setTimeout(r, 600)); // let background jobs (indexing) run

before(async () => {
  const { createApp } = await import("../index.js");
  const app = await createApp();
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
});

after(async () => {
  server?.close();
  const { db } = await import("../db/client.js");
  await db().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const alice = new Client();
const bob = new Client();

test("auth: signup, csrf header required, session", async () => {
  const noHeader = await fetch(base + "/api/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(noHeader.status, 403);
  assert.equal((await alice.req("POST", "/api/auth/signup", { email: "alice@example.com", password: "short" })).status, 400);
  assert.equal((await alice.req("POST", "/api/auth/signup", { email: "alice@example.com", password: "correct horse battery" })).status, 201);
  assert.equal((await bob.req("POST", "/api/auth/signup", { email: "bob@example.com", password: "another long password" })).status, 201);
  const me = await alice.req("GET", "/api/auth/me");
  assert.equal(me.data.user.email, "alice@example.com");
  assert.equal(me.data.ai.provider, "none");
  assert.equal((await new Client().req("GET", "/api/memories")).status, 401);
});

test("knowledge: notes are indexed, wiki-linked, searchable", async () => {
  const a = await alice.req("POST", "/api/documents", { title: "Local business automation", body: "Small local businesses waste hours on scheduling and invoicing. Automation tools could save them time.", tags: ["Business"] });
  assert.equal(a.status, 201);
  const b = await alice.req("POST", "/api/documents", { title: "AI agents for scheduling", body: "AI scheduling agents can automate appointment booking for local businesses. See [[Local business automation]].", tags: ["ai"] });
  assert.equal(b.status, 201);
  await settle();
  const graph = await alice.req("GET", "/api/graph");
  assert.ok(graph.data.nodes.length >= 2, "notes became graph nodes");
  const wiki = graph.data.edges.find((e: any) => e.status === "confirmed" && e.origin === "user");
  assert.ok(wiki, "wiki link produced a confirmed connection");
  const layers = await alice.req("GET", "/api/graph/layers");
  assert.equal(layers.status, 200);
  assert.equal(layers.data.layers.find((l: any) => l.id === "notes").count, 2, "both notes counted");
  assert.equal(layers.data.nodes, graph.data.nodes.length);
  assert.ok(layers.data.unlinked >= 0 && layers.data.unlinked < layers.data.nodes, "linked notes are not counted as unlinked");
  assert.equal((await bob.req("GET", "/api/graph/layers")).data.layers.find((l: any) => l.id === "notes").count, 0, "counts stay inside the workspace");
  const search = await alice.req("GET", "/api/search?q=scheduling");
  assert.ok(search.data.some((r: any) => r.type === "document"));
  const docs = await alice.req("GET", "/api/documents?q=invoicing");
  assert.equal(docs.data.length, 1);
  const tags = await alice.req("GET", "/api/tags");
  assert.ok(tags.data.some((t: any) => t.tag === "business"));
});

test("memory: create, correct, dedupe, delete", async () => {
  const m = await alice.req("POST", "/api/memories", { content: "Wants to build a software business serving local companies", category: "goal" });
  assert.equal(m.status, 201);
  const dup = await alice.req("POST", "/api/memories", { content: "Wants to build a software business serving local companies.", category: "goal" });
  assert.equal(dup.data.duplicate, true);
  await alice.req("POST", "/api/memories", { content: "Skilled in TypeScript and React", category: "skill" });
  const list = await alice.req("GET", "/api/memories");
  assert.equal(list.data.length, 2);
  const corrected = await alice.req("PATCH", `/api/memories/${m.data.id}`, { content: "Wants to build a SaaS business for local service companies" });
  assert.equal(corrected.data.user_corrected, true);
  const del = await alice.req("DELETE", `/api/memories/${list.data.find((x: any) => x.category === "skill").id}`);
  assert.equal(del.status, 200);
});

test("chat without AI: retrieval works, explicit memories honoured, answer is honest", async () => {
  const c = await alice.req("POST", "/api/conversations", {});
  const r = await alice.req("POST", `/api/conversations/${c.data.id}/messages`, { content: "Remember that I prefer concise answers", mode: "standard" });
  assert.match(r.text, /event: memory/);
  const r2 = await alice.req("POST", `/api/conversations/${c.data.id}/messages`, { content: "What do I know about scheduling automation for local businesses?", mode: "standard" });
  assert.match(r2.text, /event: context/);
  assert.match(r2.text, /No AI provider is configured/);
  const conv = await alice.req("GET", `/api/conversations/${c.data.id}`);
  assert.equal(conv.data.messages.length, 4);
  const ctx = conv.data.messages[3].metadata.context;
  assert.ok(ctx.nodes.length + ctx.memories.length > 0, "retrieved relevant knowledge");
  const found = await alice.req("GET", "/api/conversations?q=scheduling");
  assert.equal(found.data.length, 1);
});

test("graph: manual connections and suggestion review", async () => {
  const n1 = await alice.req("POST", "/api/nodes", { title: "Customer acquisition", summary: "How to find first customers" });
  const n2 = await alice.req("POST", "/api/nodes", { title: "Cold outreach", summary: "Emailing local businesses directly" });
  const e = await alice.req("POST", "/api/edges", { sourceId: n2.data.id, targetId: n1.data.id, relation: "supports" });
  assert.equal(e.status, 201);
  const detail = await alice.req("GET", `/api/nodes/${n1.data.id}`);
  assert.ok(detail.data.edges.some((x: any) => x.relation === "supports" && x.status === "confirmed"));
  const graph = await alice.req("GET", "/api/graph");
  const suggested = graph.data.edges.find((x: any) => x.status === "suggested");
  if (suggested) assert.equal((await alice.req("PATCH", `/api/edges/${suggested.id}`, { status: "confirmed" })).data.id, suggested.id);
});

test("link up: unlinked items, candidates, link and dismiss", async () => {
  const c = new Client();
  assert.equal((await c.req("POST", "/api/auth/signup", { email: "carol@example.com", password: "a long enough password" })).status, 201);
  for (const [title, body] of [
    ["Pricing experiments", "Testing annual pricing and monthly pricing for the pro plan."],
    ["Pricing page test", "A/B test of the pricing page: annual pricing shown first for the pro plan."],
    ["Garden plans", "Tomatoes and basil along the south fence."],
  ]) assert.equal((await c.req("POST", "/api/documents", { title, body })).status, 201);
  await settle();

  const first = await c.req("GET", "/api/graph/unlinked");
  assert.equal(first.status, 200);
  const layers = await c.req("GET", "/api/graph/layers");
  assert.equal(first.data.total, layers.data.unlinked, "the grey layer and Link up agree");
  const exp = first.data.items.find((i: any) => i.title === "Pricing experiments");
  assert.ok(exp, "an unlinked note is listed");
  const cand = exp.candidates.find((x: any) => x.title === "Pricing page test");
  assert.ok(cand, "its closest note is offered");
  assert.ok(Array.isArray(layers.data.history) && layers.data.history.some((h: any) => h.src === "notes" && /^\d{4}-\d{2}$/.test(h.m)), "monthly history for the replay");

  // Dismissing remembers the decision; linking removes both notes from the grey layer.
  const garden = first.data.items.find((i: any) => i.title === "Garden plans");
  assert.equal((await c.req("POST", "/api/edges/dismiss", { sourceId: garden.id, targetId: exp.id })).status, 200);
  if (cand.edgeId) assert.equal((await c.req("PATCH", `/api/edges/${cand.edgeId}`, { status: "confirmed" })).status, 200);
  else assert.equal((await c.req("POST", "/api/edges", { sourceId: exp.id, targetId: cand.nodeId, relation: "related_to" })).status, 201);
  const after = await c.req("GET", "/api/graph/unlinked");
  assert.equal(after.data.total, first.data.total - 2, "both ends of the new link are now connected");
  const g2 = after.data.items.find((i: any) => i.title === "Garden plans");
  assert.ok(!g2?.candidates.some((x: any) => x.nodeId === exp.id), "a dismissed pair isn't offered again");

  // Opening the Notes layer lists what's inside, how connected each item is, and the links between them.
  const notes = await c.req("GET", "/api/graph/layers/notes/items");
  assert.equal(notes.status, 200);
  const layersNow = await c.req("GET", "/api/graph/layers");
  assert.equal(notes.data.total, layersNow.data.layers.find((l: any) => l.id === "notes").count, "the open layer and its slab agree");
  const pe = notes.data.items.find((i: any) => i.title === "Pricing experiments");
  const pt = notes.data.items.find((i: any) => i.title === "Pricing page test");
  assert.ok(pe.links >= 1 && pe.nodeId && pe.href === `/knowledge/${pe.id}`);
  assert.ok(notes.data.edges.some(([a, b]: string[]) => (a === pe.id && b === pt.id) || (a === pt.id && b === pe.id)), "the new link shows inside the layer");
  const searched = await c.req("GET", "/api/graph/layers/notes/items?q=garden");
  assert.deepEqual(searched.data.items.map((i: any) => i.title), ["Garden plans"]);
  assert.equal((await c.req("GET", "/api/graph/layers/nope/items")).status, 404);
  assert.equal((await bob.req("GET", "/api/graph/layers/notes/items")).data.items.some((i: any) => i.id === pe.id), false);

  // Another account can't touch these items.
  assert.equal((await bob.req("POST", "/api/edges/dismiss", { sourceId: garden.id, targetId: exp.id })).status, 404);
  assert.equal((await bob.req("GET", "/api/graph/unlinked")).data.items.some((i: any) => i.id === exp.id), false);
});

test("projects: tasks, milestones, brief without AI", async () => {
  const p = await alice.req("POST", "/api/projects", { name: "Launch My SaaS", description: "Scheduling tool for local businesses", goals: "10 paying customers" });
  const ms = await alice.req("POST", `/api/projects/${p.data.id}/milestones`, { title: "Validate demand" });
  const t = await alice.req("POST", `/api/projects/${p.data.id}/tasks`, { title: "Interview 5 salon owners", milestoneId: ms.data.id });
  await alice.req("PATCH", `/api/tasks/${t.data.id}`, { done: true });
  const full = await alice.req("GET", `/api/projects/${p.data.id}`);
  assert.equal(full.data.tasks[0].done, true);
  const brief = await alice.req("GET", `/api/projects/${p.data.id}/brief`);
  assert.equal(brief.data.aiGenerated, false);
  assert.deepEqual(brief.data.facts.recentlyCompleted, ["Interview 5 salon owners"]);
});

test("theses without AI: a count-based check, your own thesis, points, tasks, and who can see them", async () => {
  const p = await alice.req("POST", "/api/projects", { name: "Thesis project", description: "Testing theses", goals: "" });
  const late = await alice.req("POST", `/api/projects/${p.data.id}/tasks`, { title: "Late task", dueDate: "2020-01-01" });
  assert.equal(late.status, 201);

  const basic = await alice.req("POST", "/api/theses", { subject: { type: "project", id: p.data.id }, mode: "ai" });
  assert.equal(basic.status, 201);
  assert.equal(basic.data.origin, "basic");
  assert.ok(basic.data.points.some((x: any) => x.kind === "bad" && /Late task/.test(x.text) && x.evidence[0]?.id === late.data.id), "an overdue task is named, with evidence");
  assert.ok(basic.data.points.some((x: any) => x.kind === "work" && /deadline/i.test(x.text)));
  const wsBasic = await alice.req("POST", "/api/theses", { subject: { type: "workspace" }, mode: "ai" });
  assert.equal(wsBasic.status, 201);
  assert.equal((await alice.req("POST", "/api/theses", { subject: { type: "topic", topic: "pricing" }, mode: "ai" })).status, 503, "topics need AI");

  // Your own thesis.
  const mine = await alice.req("POST", "/api/theses", { subject: { type: "project", id: p.data.id }, mode: "user", statement: "Promising but slow.",
    points: [{ kind: "good", text: "Good idea" }, { kind: "work", text: "Ship the beta" }] });
  assert.equal(mine.status, 201);
  assert.equal(mine.data.origin, "user");
  assert.deepEqual(mine.data.counts, { good: 1, bad: 0, work: 1 });
  assert.equal((await alice.req("POST", `/api/theses/${mine.data.id}/review`)).status, 503, "reviewing needs AI, and says so");
  const added = await alice.req("POST", `/api/theses/${mine.data.id}/points`, { kind: "bad", text: "No users yet" });
  assert.equal(added.data.counts.bad, 1);
  const work = mine.data.points.find((x: any) => x.kind === "work");
  const task = await alice.req("POST", `/api/theses/${mine.data.id}/points/${work.id}/task`, {});
  assert.equal(task.status, 201);
  assert.equal(task.data.task.project_id, p.data.id, "the task lands on the thesis's project");
  const done = await alice.req("PATCH", `/api/theses/${mine.data.id}/points/${work.id}`, { status: "done" });
  assert.equal(done.data.points.find((x: any) => x.id === work.id).status, "done");
  const full = await alice.req("GET", `/api/theses/${mine.data.id}`);
  assert.equal(full.data.tasks[task.data.task.id].done, false);

  // Revisit without AI keeps the same points by their text.
  const re = await alice.req("POST", `/api/theses/${basic.data.id}/revisit`);
  assert.equal(re.status, 200);
  assert.equal(re.data.history.length, 1);
  const lateBefore = basic.data.points.find((x: any) => /Late task/.test(x.text));
  assert.ok(re.data.points.some((x: any) => x.id === lateBefore.id), "a point that still stands keeps its identity");

  const list = await alice.req("GET", `/api/theses?subjectType=project&subjectId=${p.data.id}`);
  assert.equal(list.data.length, 2);
  assert.ok(list.data.every((x: any) => !("points" in x) && x.counts));

  // Another account sees nothing and can't touch it.
  assert.equal((await bob.req("GET", `/api/theses/${mine.data.id}`)).status, 404);
  assert.equal((await bob.req("POST", `/api/theses/${mine.data.id}/points`, { kind: "bad", text: "x" })).status, 404);
  assert.equal((await bob.req("POST", "/api/theses", { subject: { type: "project", id: p.data.id }, mode: "user", points: [{ kind: "good", text: "x" }] })).status, 404);
  assert.equal((await bob.req("GET", "/api/theses")).data.some((x: any) => x.id === mine.data.id), false);

  assert.equal((await alice.req("DELETE", `/api/theses/${mine.data.id}`)).status, 204);
  assert.equal((await alice.req("GET", `/api/theses/${mine.data.id}`)).status, 404);
});

test("opportunities: discovery refuses without AI; manual tracking works", async () => {
  assert.equal((await alice.req("POST", "/api/opportunities/discover", {})).status, 503);
  const o = await alice.req("POST", "/api/opportunities", { title: "Booking assistant for salons", explanation: "Manual entry" });
  const u = await alice.req("PATCH", `/api/opportunities/${o.data.id}`, { status: "investigating", outcomeNotes: "Talked to 2 owners" });
  assert.equal(u.data.status, "investigating");
});

test("growth: real counts, timeline, maintenance", async () => {
  const g = await alice.req("GET", "/api/growth");
  assert.ok(g.data.stats.volume.nodes >= 4);
  assert.ok(g.data.stats.volume.memories >= 2);
  assert.ok(g.data.timeline.recent.length > 0);
  const m = await alice.req("GET", "/api/growth/maintenance");
  assert.ok(Array.isArray(m.data.duplicates));
});

test("isolation: one user can never read or change another's data", async () => {
  const mine = await alice.req("GET", "/api/memories");
  const id = mine.data[0].id;
  assert.equal((await bob.req("GET", "/api/memories")).data.length, 0);
  assert.equal((await bob.req("PATCH", `/api/memories/${id}`, { content: "hijacked content" })).status, 404);
  assert.equal((await bob.req("DELETE", `/api/memories/${id}`)).status, 404);
  assert.equal((await bob.req("GET", "/api/graph")).data.nodes.length, 0);
  assert.equal((await bob.req("GET", "/api/search?q=scheduling")).data.length, 0);
  const aliceConv = (await alice.req("GET", "/api/conversations")).data[0].id;
  assert.equal((await bob.req("GET", `/api/conversations/${aliceConv}`)).status, 404);
  assert.equal((await bob.req("POST", `/api/conversations/${aliceConv}/messages`, { content: "hello there" })).status, 404);
  const c = await bob.req("POST", "/api/conversations", {});
  const r = await bob.req("POST", `/api/conversations/${c.data.id}/messages`, { content: "What do I know about scheduling automation?" });
  assert.doesNotMatch(r.text, /local business/i, "bob's retrieval never surfaces alice's knowledge");
  const nodes = (await alice.req("GET", "/api/graph")).data.nodes;
  assert.equal((await bob.req("POST", "/api/edges", { sourceId: nodes[0].id, targetId: nodes[1].id, relation: "supports" })).status, 404);
});

test("waitlist: public signup, validation, spam trap, admin-only export", async () => {
  const anon = new Client();
  const entry = {
    email: "Founder@Startup.io", persona: "Founder or operator", remember: ["Projects I'm building"], scale: "Me and a small team",
    aiTools: ["Claude", "Cursor"], notesApps: ["Obsidian"], computers: ["macOS", "Windows"], devices: ["iPhone or iPad"],
    heardFrom: "A friend", instagram: "@founder.io", compound: "=HYPERLINK(\"x\")", consent: true,
  };
  assert.equal((await anon.req("POST", "/api/public/waitlist", { ...entry, consent: undefined })).status, 400, "consent is required");
  const a = await anon.req("POST", "/api/public/waitlist", entry);
  assert.equal(a.status, 201);
  assert.equal(a.data.position, 1);
  const again = await anon.req("POST", "/api/public/waitlist", { ...entry, persona: "Builder or engineer" });
  assert.equal(again.data.position, 1, "re-joining updates, never duplicates");
  assert.equal((await anon.req("POST", "/api/public/waitlist", { ...entry, email: "x@y.io", computers: ["macOS", "Windows", "Linux", "ChromeOS"] })).status, 400, "main + two more at most");
  assert.equal((await anon.req("POST", "/api/public/waitlist", { ...entry, email: "x@y.io", devices: ["None", "Android"] })).status, 400, "None stands alone");
  // Step one on the website is just an email; the rest is optional and never erased by a later email-only join.
  const quick = await anon.req("POST", "/api/public/waitlist", { email: "quick@join.io", consent: true });
  assert.equal(quick.status, 201, "an email alone is enough to join");
  assert.equal(typeof quick.data.answersToken, "string");
  assert.equal((await anon.req("POST", "/api/public/waitlist/answers", { answersToken: "forged", persona: "Founder or operator" })).status, 403, "answers need the token from joining");
  assert.equal((await anon.req("POST", "/api/public/waitlist/answers", { answersToken: quick.data.answersToken, computers: ["macOS", "Windows", "Linux", "ChromeOS"] })).status, 400, "answers are still validated");
  assert.equal((await anon.req("POST", "/api/public/waitlist/answers", { answersToken: quick.data.answersToken, persona: "Researcher or student", aiTools: ["Claude"] })).status, 200);
  assert.equal((await anon.req("POST", "/api/public/waitlist", { email: "quick@join.io", consent: true })).status, 201, "joining again with only the email…");
  assert.equal((await anon.req("POST", "/api/public/waitlist", { ...entry, email: "bot@spam.io", website: "http://spam" })).status, 201);
  assert.equal((await anon.req("GET", "/api/admin/waitlist")).status, 401);
  assert.equal((await bob.req("GET", "/api/admin/waitlist")).status, 403, "only server admins");
  const list = await alice.req("GET", "/api/admin/waitlist");
  assert.equal(list.data.total, 2, "spam-trap entry was not stored");
  const founder = list.data.rows.find((r: any) => r.email === "founder@startup.io");
  assert.equal(founder.persona, "Builder or engineer");
  assert.equal(founder.instagram, "founder.io");
  const q = list.data.rows.find((r: any) => r.email === "quick@join.io");
  assert.equal(q.persona, "Researcher or student", "…keeps the answers given in step two");
  assert.deepEqual(q.aiTools ?? q.ai_tools, ["Claude"]);
  const csv = await alice.req("GET", "/api/admin/waitlist.csv");
  assert.match(csv.text, /founder@startup\.io/);
  assert.match(csv.text, /"'=HYPERLINK/, "formula cells are neutralised");
  assert.equal((await alice.req("GET", "/api/auth/me")).data.serverAdmin, true);
});

/** Open a meeting stream and read its first event (the welcome), keeping the connection open. */
async function joinStream(c: Client, code: string) {
  const ac = new AbortController();
  const res = await fetch(`${base}/api/meetings/${code}/stream?name=T`, { headers: { cookie: c.cookie }, signal: ac.signal });
  if (!res.ok) { ac.abort(); return { status: res.status, close: () => {} }; }
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  while (!buf.includes("\n\n")) buf += dec.decode((await reader.read()).value);
  const data = JSON.parse(buf.split("\n").find((l) => l.startsWith("data: "))!.slice(6));
  return { status: res.status, welcome: data, reader, close: () => ac.abort() };
}

test("meetings: codes, host controls, locked rooms, no spoofed signalling", async () => {
  const m = await alice.req("POST", "/api/meetings", { title: "Sync" });
  assert.equal(m.status, 201);
  assert.match(m.data.code, /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/);
  const code = m.data.code;
  assert.equal((await bob.req("GET", `/api/meetings/${code.replace(/-/g, "")}`)).data.code, code, "codes work without dashes");
  assert.equal((await bob.req("GET", "/api/meetings/not-a-code")).status, 400);
  assert.equal((await bob.req("GET", "/api/meetings/zzz-zzzz-zzz")).status, 404);
  const cfg = await bob.req("GET", "/api/meetings/config");
  assert.ok(cfg.data.iceServers.length >= 1);

  const a = await joinStream(alice, code);
  const b = await joinStream(bob, code);
  assert.equal(b.welcome.peers.length, 1, "newcomer is told who is already here");
  const alicePeer = a.welcome.peerId, bobPeer = b.welcome.peerId;
  assert.equal((await bob.req("POST", `/api/meetings/${code}/signal`, { from: alicePeer, to: bobPeer, kind: "offer", data: { sdp: "x" } })).status, 404, "can't send as someone else's peer");
  assert.equal((await bob.req("POST", `/api/meetings/${code}/signal`, { from: bobPeer, to: alicePeer, kind: "offer", data: { type: "offer", sdp: "x" } })).data.ok, true);
  assert.equal((await bob.req("POST", `/api/meetings/${code}/lock`, { locked: true })).status, 403, "only the host locks");
  assert.equal((await bob.req("POST", `/api/meetings/${code}/end`)).status, 403, "only the host ends");
  assert.equal((await alice.req("POST", `/api/meetings/${code}/lock`, { locked: true })).status, 200);
  b.close();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await joinStream(bob, code)).status, 423, "locked rooms turn newcomers away");
  assert.ok((await bob.req("GET", "/api/meetings")).data.some((x: any) => x.code === code), "joined meetings appear in recent");
  assert.equal((await alice.req("POST", `/api/meetings/${code}/end`)).status, 200);
  a.close();
  assert.equal((await bob.req("GET", `/api/meetings/${code}`)).data.ended, true);
  assert.equal((await joinStream(alice, code)).status, 410, "ended meetings can't be rejoined");
});

test("without an AI provider: images are kept, conversations save as notes, voice explains what's needed", async () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "receipt.png");
  const up = await fetch(base + "/api/documents/upload", { method: "POST", headers: { "x-orbital-request": "1", cookie: alice.cookie }, body: fd });
  const doc: any = await up.json();
  assert.equal(up.status, 201);
  assert.match(doc.notice, /Connect an AI provider/);
  assert.equal((await alice.req("GET", `/api/documents/${doc.id}`)).data.kind, "image");

  const c = await alice.req("POST", "/api/conversations", {});
  await alice.req("POST", `/api/conversations/${c.data.id}/messages`, { content: "Notes on the Lisbon trip budget" });
  const saved = await alice.req("POST", `/api/conversations/${c.data.id}/remember`);
  assert.equal(saved.status, 200);
  assert.equal(saved.data.ai, false);
  assert.match((await alice.req("GET", `/api/documents/${saved.data.documentId}`)).data.body, /Lisbon trip budget/);

  const audio = new FormData();
  audio.append("audio", new Blob([new Uint8Array(4000)], { type: "audio/webm" }), "speech.webm");
  const t = await fetch(base + "/api/voice/transcribe", { method: "POST", headers: { "x-orbital-request": "1", cookie: alice.cookie }, body: audio });
  assert.equal(t.status, 503);
  assert.match(((await t.json()) as any).error, /Chrome, Edge or Safari/);
  assert.equal((await alice.req("GET", "/api/voice/config")).data.serverTranscription, false);
  await settle();
});

test("routes: real pages are recognised; anything else is a 404", async () => {
  const { isAppRoute } = await import("../../shared/routes.js");
  for (const p of ["/", "/login", "/c/123", "/projects", "/projects/abc", "/knowledge/x/", "/m/abc-defg-hij", "/invite/token", "/search", "/focus"]) assert.ok(isAppRoute(p), p);
  for (const p of ["/pricing", "/projects/a/b", "/c", "/wp-admin", "/knowledgebase", "/api/x"]) assert.ok(!isAppRoute(p), p);
  // Every page the app defines must be on the list, or opening its address directly answers 404.
  const fs = await import("node:fs");
  const app = fs.readFileSync(new URL("../../src/App.tsx", import.meta.url), "utf8");
  const paths = [...app.matchAll(/<Route path="([^"*]+)"/g)].map((m) => m[1].replace(/:[^/]+/g, "x"));
  assert.ok(paths.length > 20, "found the app's routes");
  for (const p of paths) assert.ok(isAppRoute(p), `${p} is a page in App.tsx but not in shared/routes.ts`);
});

test("knowledge extraction without AI: dated events, figures and key terms", async () => {
  const body = [
    "The Harbor Market opened on March 3, 2018 with twelve stalls.",
    "Revenue grew 24% in 2021 as the Harbor Market added evening hours.",
    "The Harbor Market council approved a second site in 2023.",
    "Vendors at the Harbor Market reported that weekend footfall doubled, reaching 8,000 visitors.",
    "Most vendors at the Harbor Market sell fresh produce and baked goods from local farms.",
  ].join("\n\n");
  const doc = await alice.req("POST", "/api/documents", { title: "Harbor Market history", body });
  assert.equal((await alice.req("POST", `/api/documents/${doc.data.id}/extract`)).status, 202);
  let ex: any = null;
  for (let i = 0; i < 60 && ex?.status !== "completed"; i++) { await new Promise((r) => setTimeout(r, 150)); ex = (await alice.req("GET", `/api/documents/${doc.data.id}/extraction`)).data; }
  assert.equal(ex.status, "completed");
  assert.equal(ex.mode, "basic");
  const events = ex.items.filter((i: any) => i.kind === "event").map((i: any) => i.sort_date);
  assert.deepEqual(events, ["2018-03-03", "2021", "2023"], "dated events, oldest first");
  assert.ok(ex.items.some((i: any) => i.kind === "evidence" && /24%/.test(i.quote)));
  assert.ok(ex.items.some((i: any) => i.kind === "concept" && i.title === "Harbor Market"), "a repeated term becomes a concept");
  assert.equal(ex.items.filter((i: any) => i.kind === "relation").length, 0);
  assert.equal((await bob.req("GET", `/api/documents/${doc.data.id}/extraction`)).data, null, "another person can't see it");
  assert.equal((await bob.req("POST", `/api/documents/${doc.data.id}/extract`)).status, 404);
});

test("knowledge maintenance: suggestions, never silent changes; merge, review, connect, dismiss and undo", async () => {
  const { db } = await import("../db/client.js");
  const me = (await alice.req("GET", "/api/auth/me")).data.user.id;
  const n1 = await alice.req("POST", "/api/documents", { title: "Pricing ideas", body: "Three tiers for salons: solo, studio and group. Annual plans get two months free. Offer a free trial for the first month." });
  const n2 = await alice.req("POST", "/api/documents", { title: "Pricing ideas", body: "Three tiers for salons: solo, studio and group. Annual plans get two months free." });
  await alice.req("POST", "/api/documents", { title: "Launch checklist", body: "Before launch, finish [[Press kit]] and review [[Pricing ideas]]." });
  await alice.req("POST", "/api/memories", { content: "The team has 12 people working in the Lisbon studio", category: "context" });
  await alice.req("POST", "/api/memories", { content: "The team has 20 people working in the Lisbon studio", category: "context" });
  const old = await alice.req("POST", "/api/memories", { content: "Plan to launch the salon beta next month", category: "goal" });
  await db().query("UPDATE memories SET updated_at = now() - interval '60 days', created_at = now() - interval '60 days' WHERE id=$1", [old.data.id]);
  const lone = await alice.req("POST", "/api/nodes", { title: "Loyalty economics", summary: "Repeat clients and loyalty programs for salon pricing tiers" });
  await db().query("UPDATE knowledge_nodes SET created_at = now() - interval '10 days' WHERE id=$1", [lone.data.id]);
  await settle();

  const scan = await alice.req("POST", "/api/maintenance/scan");
  assert.equal(scan.data.ai, false);
  let m = (await alice.req("GET", "/api/maintenance")).data;
  const of = (k: string) => m.suggestions.filter((s: any) => s.kind === k);
  const dupNotes = of("duplicate_notes")[0];
  assert.ok(dupNotes, JSON.stringify(m.suggestions.map((s: any) => s.kind)));
  assert.equal(dupNotes.proposal.keep, dupNotes.items[0].id === n1.data.id ? "a" : "b", "the fuller note is proposed as the one to keep");
  assert.match(of("conflicting_memories")[0]?.reason ?? "", /Different figures/);
  assert.ok(of("outdated").some((s: any) => s.items[0].id === old.data.id && /next month/.test(s.reason)));
  const disc = of("disconnected").find((s: any) => s.items[0].id === lone.data.id);
  assert.ok(disc?.proposal.options.length >= 1, "a disconnected concept comes with the closest things to connect it to");
  assert.ok(of("broken_link").some((s: any) => /Press kit/.test(s.title)));
  assert.ok(!of("broken_link").some((s: any) => /\[\[Pricing ideas\]\]/.test(s.title)), "links to existing notes aren't broken");
  const before = m.health.score;
  assert.ok(before < 100 && m.health.open >= 5);
  // Nothing was changed by the scan.
  assert.equal((await alice.req("GET", `/api/documents/${n2.data.id}`)).status, 200);

  // Merge duplicate notes: the kept note keeps everything; the other can be restored.
  const keepKey = dupNotes.items[0].id === n1.data.id ? "a" : "b";
  assert.equal((await alice.req("POST", `/api/maintenance/${dupNotes.id}/apply`, { action: "merge", keep: keepKey })).status, 200);
  assert.equal((await alice.req("GET", `/api/documents/${n2.data.id}`)).status, 404);
  assert.match((await alice.req("GET", `/api/documents/${n1.data.id}`)).data.body, /free trial/);
  assert.equal((await alice.req("POST", `/api/maintenance/${dupNotes.id}/undo`)).status, 200);
  const restored = (await alice.req("GET", "/api/documents?q=Pricing ideas")).data.filter((d: any) => d.title === "Pricing ideas");
  assert.equal(restored.length, 2, "undo brings the merged note back");

  // Outdated: "still true" keeps it and stops it being flagged for months.
  const out = of("outdated").find((s: any) => s.items[0].id === old.data.id);
  assert.equal((await alice.req("POST", `/api/maintenance/${out.id}/apply`, { action: "reviewed" })).status, 200);
  // Connect the lonely concept.
  assert.equal((await alice.req("POST", `/api/maintenance/${disc.id}/apply`, { action: "connect", targetId: disc.proposal.options[0].id })).status, 200);
  const g = (await alice.req("GET", "/api/graph")).data;
  assert.ok(g.edges.some((e: any) => (e.source_id === lone.data.id || e.target_id === lone.data.id) && e.status === "confirmed"));
  // Broken link: dismissed issues are remembered.
  const broken = of("broken_link")[0];
  assert.equal((await alice.req("POST", `/api/maintenance/${broken.id}/dismiss`)).status, 200);
  await alice.req("POST", "/api/maintenance/scan");
  m = (await alice.req("GET", "/api/maintenance")).data;
  assert.ok(!m.suggestions.some((s: any) => s.id === broken.id || /Press kit/.test(s.title)), "a dismissed issue isn't raised again");
  assert.ok(!m.suggestions.some((s: any) => s.kind === "outdated" && s.items[0].id === old.data.id), "a reviewed memory isn't flagged again");
  assert.ok(m.recent.some((r: any) => r.resolution === "Connected" && r.undoable));
  assert.ok(m.health.score > before, "handling suggestions raises knowledge health");
  // Wrong action, other people, and the nudge.
  const c = of("conflicting_memories")[0];
  assert.equal((await alice.req("POST", `/api/maintenance/${c.id}/apply`, { action: "connect" })).status, 400);
  assert.equal((await bob.req("POST", `/api/maintenance/${c.id}/apply`, { action: "resolve", keep: "a" })).status, 404);
  assert.equal((await bob.req("GET", "/api/maintenance")).data.suggestions.length, 0);
  assert.ok((await alice.req("GET", "/api/nudges")).data.some((n: any) => n.kind === "maintenance"));
  void me;
});

test("account: rename, change password signs out other devices, preferences validated", async () => {
  const other = new Client();
  await other.req("POST", "/api/auth/login", { email: "alice@example.com", password: "correct horse battery" });
  assert.equal((await alice.req("GET", "/api/auth/sessions")).data.length >= 2, true);
  assert.equal((await alice.req("PATCH", "/api/auth/me", { displayName: "Alice B." })).status, 200);
  assert.equal((await alice.req("GET", "/api/auth/me")).data.user.displayName, "Alice B.");
  assert.equal((await alice.req("POST", "/api/auth/password", { current: "wrong password", next: "a brand new password" })).status, 401);
  assert.equal((await alice.req("POST", "/api/auth/password", { current: "correct horse battery", next: "short" })).status, 400);
  assert.equal((await alice.req("POST", "/api/auth/password", { current: "correct horse battery", next: "a brand new password" })).status, 200);
  assert.equal((await other.req("GET", "/api/memories")).status, 401, "the other device was signed out");
  assert.equal((await alice.req("GET", "/api/memories")).status, 200, "this device stays signed in");
  const sessions = (await alice.req("GET", "/api/auth/sessions")).data;
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].current, true);
  assert.equal((await alice.req("PUT", "/api/preferences", { focusMinutes: 25, speakAnswers: false, voiceRate: 1.2, nudges: false })).data.focusMinutes, 25);
  assert.equal((await alice.req("PUT", "/api/preferences", { focusMinutes: 33 })).status, 400);
  assert.equal((await alice.req("PUT", "/api/preferences", { voiceRate: 4 })).status, 400);
  const exp = (await alice.req("GET", "/api/export")).data;
  assert.ok("reminders" in exp && "hypotheses" in exp && "focusSessions" in exp && exp.preferences.focusMinutes === 25);
  // Put the password back for later tests.
  assert.equal((await alice.req("POST", "/api/auth/password", { current: "a brand new password", next: "correct horse battery" })).status, 200);
});
