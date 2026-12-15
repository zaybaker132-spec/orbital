import { countUnlinked, dismissPair, listUnlinked } from "../engines/linkup.js";
import { Router } from "express";
import { assertPro } from "../lib/plan.js";
import crypto from "node:crypto";
import * as z from "zod/v4";
import { db } from "../db/client.js";
import { config } from "../config.js";
import { ah, HttpError, idParam, notFound, parse, ws, actor, isUuid } from "../lib/http.js";
import { createPersonalWorkspace, resolveWorkspace } from "../auth/workspace.js";
import { isServerAdmin, maySignUp } from "./waitlist.js";
import { createSession, destroySession, hashPassword, verifyPassword, COOKIE, requireUser } from "../auth/auth.js";
import { rateLimit } from "../lib/rateLimit.js";
import { enabledProviders, hasPassword, oauthRouter, recentlyReauthenticated } from "../auth/oauth.js";
import { randomToken, sha256 } from "../lib/crypto.js";
import { assertNotLockedOut, authEvent, linkBase } from "../lib/authEvents.js";
import { emailConfigured, layout, sendEmail } from "../lib/email.js";
import { assertSsoNotRequired, hasTwoFactor, sendVerification, startSession } from "../auth/identity.js";
import { identityRouter } from "./identity.js";
import { ssoRouter } from "../auth/sso.js";
import { aiStatus, describeAiError } from "../ai/provider.js";
import { subscribe } from "../lib/events.js";
import { MODES, respond } from "../engines/chat.js";
import { createMemory, deleteMemory, listMemories, MEMORY_CATEGORIES, strip, updateMemory } from "../engines/memory.js";
import { createEdge, getGraph, getNodeDetail, RELATIONS, setEdgeStatus, suggestConnections, upsertNode } from "../engines/graph.js";
import { logActivity } from "../lib/activity.js";
import { log } from "../lib/log.js";

export const authRouter = Router();
const authLimit = rateLimit({ windowMs: 15 * 60_000, max: 20, key: "ip", name: "auth" });
// Sign-in gets more room per address: many people can share one (an office, a school, a phone network),
// and guessing one account's password is already stopped by the per-account limit (assertNotLockedOut).
const loginLimit = rateLimit({ windowMs: 15 * 60_000, max: 100, key: "ip", name: "login" });

authRouter.use("/oauth", oauthRouter);
authRouter.use(identityRouter);
authRouter.use("/sso", ssoRouter);

const Credentials = z.object({ email: z.string().trim().toLowerCase().max(200).pipe(z.email()), password: z.string().min(10, "Use at least 10 characters").max(200) });

authRouter.post("/signup", authLimit, ah(async (req, res) => {
  const body = parse(Credentials.extend({ displayName: z.string().max(80).optional() }), req.body);
  if (!(await maySignUp(body.email))) throw new HttpError(403, "Orbital is invite-only for now. Join the waitlist, and you can create your account with that email once you're let in.", "signup_disabled");
  const exists = await db().query("SELECT 1 FROM users WHERE email=$1", [body.email]);
  if (exists.rows.length) throw new HttpError(409, "An account with that email already exists", "exists");
  await assertSsoNotRequired(body.email, null);
  const hash = await hashPassword(body.password);
  const userId = await db().tx(async (q) => {
    const r = await q.query<{ id: string }>("INSERT INTO users(email, password_hash, display_name) VALUES ($1,$2,$3) RETURNING id", [body.email, hash, body.displayName ?? ""]);
    await q.query("INSERT INTO user_preferences(user_id) VALUES ($1)", [r.rows[0].id]);
    await createPersonalWorkspace(q, r.rows[0].id);
    return r.rows[0].id;
  });
  // The desktop app is one person on their own computer: there's no one to prove the address to.
  if (config.desktop) await db().query("UPDATE users SET email_verified_at=now() WHERE id=$1", [userId]);
  await createSession(res, userId, req.get("user-agent"));
  await authEvent("signup", { req, userId, email: body.email });
  // Ask them to confirm their address. Whether the email went out is reported as it happened.
  const base = linkBase(req);
  const verification = config.desktop ? "not_needed" : base ? (await sendVerification(userId, body.email, base)).status : "skipped";
  res.status(201).json({ ok: true, verification });
}));

authRouter.post("/login", loginLimit, ah(async (req, res) => {
  const body = parse(Credentials, req.body);
  await assertNotLockedOut(body.email);
  const u = (await db().query<{ id: string; password_hash: string }>("SELECT id, password_hash FROM users WHERE email=$1", [body.email])).rows[0];
  // Always run a hash comparison so response timing doesn't reveal whether the email exists.
  const ok = await verifyPassword(body.password, u?.password_hash ?? "scrypt$AAAAAAAAAAAAAAAAAAAAAA==$" + "A".repeat(86) + "==");
  if (!u || !ok) {
    await authEvent("login_failed", { req, userId: u?.id ?? null, email: body.email });
    throw new HttpError(401, "Email or password is incorrect", "bad_credentials");
  }
  await assertSsoNotRequired(body.email, u.id);
  const { twoFactor } = await startSession(req, res, u.id);
  await authEvent(twoFactor ? "login_password_ok" : "login", { req, userId: u.id, email: body.email });
  res.json({ ok: true, twoFactor });
}));

authRouter.post("/logout", ah(async (req, res) => {
  await destroySession(req.cookies?.[COOKIE], res);
  res.json({ ok: true });
}));

// ── Account ────────────────────────────────────────────────────────────────
authRouter.patch("/me", requireUser, ah(async (req, res) => {
  const b = parse(z.object({ displayName: z.string().trim().max(80) }), req.body);
  await db().query("UPDATE users SET display_name=$2 WHERE id=$1", [req.user!.id, b.displayName]);
  res.json({ ok: true, displayName: b.displayName });
}));

/** Change password; every other signed-in device is signed out. */
authRouter.post("/password", requireUser, authLimit, ah(async (req, res) => {
  const b = parse(z.object({ current: z.string().max(200).optional(), next: z.string().min(10, "Use at least 10 characters").max(200) }), req.body);
  if (await hasPassword(req.user!.id)) {
    const u = (await db().query<{ password_hash: string }>("SELECT password_hash FROM users WHERE id=$1", [req.user!.id])).rows[0];
    if (!u || !b.current || !(await verifyPassword(b.current, u.password_hash))) throw new HttpError(401, "Your current password is incorrect", "bad_credentials");
  } else if (!(await recentlyReauthenticated(req))) {
    // An account made with Google/Apple has no password yet: confirm with that provider first.
    throw new HttpError(401, "Confirm with Google or Apple first, then set your password.", "reauth_required");
  }
  await db().query("UPDATE users SET password_hash=$2 WHERE id=$1", [req.user!.id, await hashPassword(b.next)]);
  const mine = req.cookies?.[COOKIE] ? sha256(req.cookies[COOKIE]) : "";
  await db().query("DELETE FROM sessions WHERE user_id=$1 AND id<>$2", [req.user!.id, mine]);
  await db().query("DELETE FROM password_resets WHERE user_id=$1", [req.user!.id]);
  await authEvent("password_changed", { req, userId: req.user!.id });
  res.json({ ok: true });
}));

// ── Password reset by email ─────────────────────────────────────────────────
const RESET_TTL_MIN = 60;
const resetLimit = rateLimit({ windowMs: 60 * 60_000, max: 6, key: "ip", name: "password-reset" });

/** A one-time reset link for a user (also used by the server-side `npm run reset-link` tool). */
export async function createResetLink(userId: string, base: string) {
  const token = randomToken();
  await db().query("INSERT INTO password_resets(token_hash, user_id, expires_at) VALUES ($1,$2,$3)", [sha256(token), userId, new Date(Date.now() + RESET_TTL_MIN * 60_000)]);
  return `${base.replace(/\/$/, "")}/reset-password?token=${token}`;
}

/**
 * Desktop app: there's no email and no administrator, and everything is on the person's own computer,
 * so the app itself can start a password reset. Only the desktop shell can call this: it holds a random
 * secret (ORBITAL_DESKTOP_TOKEN) that it gave this server at start-up and that web pages never see.
 * Returns the address of the usual "choose a new password" page.
 */
authRouter.post("/password/desktop-reset", resetLimit, ah(async (req, res) => {
  const secret = process.env.ORBITAL_DESKTOP_TOKEN ?? "";
  const given = String(req.get("x-orbital-desktop-token") ?? "");
  const ok = config.desktop && secret.length >= 32 && given.length === secret.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) throw new HttpError(403, "Not allowed", "forbidden");
  const { email } = parse(z.object({ email: z.string().trim().toLowerCase().max(200).pipe(z.email()) }), req.body);
  const u = (await db().query<{ id: string }>("SELECT id FROM users WHERE email=$1", [email])).rows[0];
  if (!u) throw new HttpError(404, "No account on this computer uses that email.", "not_found");
  await authEvent("password_reset_requested", { req, userId: u.id, email });
  const link = await createResetLink(u.id, "");
  res.json({ path: link });
}));

/**
 * Ask for a reset link. The answer is the same whether or not an account exists (no account discovery),
 * except that a failure to send is reported honestly rather than claimed as sent.
 */
authRouter.post("/password/forgot", resetLimit, ah(async (req, res) => {
  const { email } = parse(z.object({ email: z.string().trim().toLowerCase().max(200).pipe(z.email()) }), req.body);
  if (!emailConfigured()) throw new HttpError(503, "Password reset by email isn't set up on this server. Ask the person who runs it to reset your password.", "email_unavailable");
  const base = linkBase(req);
  if (!base) throw new HttpError(503, "Password reset links need ORBITAL_PUBLIC_URL to be set on the server.", "email_unavailable");
  const u = (await db().query<{ id: string }>("SELECT id FROM users WHERE email=$1", [email])).rows[0];
  await authEvent("password_reset_requested", { req, userId: u?.id ?? null, email });
  if (u) {
    const link = await createResetLink(u.id, base);
    const r = await sendEmail("password_reset", email, {
      subject: "Reset your Orbital password",
      ...layout({ heading: "Reset your password", paragraphs: [`Someone (hopefully you) asked to reset the password for this Orbital account. The link works once and expires in ${RESET_TTL_MIN} minutes.`, "If you didn't ask for this, ignore this email: your password stays the same."], button: { label: "Choose a new password", url: link } }),
    });
    if (r.status !== "sent") throw new HttpError(502, "We couldn't send the email right now. Please try again in a few minutes.", "email_failed");
  }
  res.json({ ok: true, message: "If an account exists for that address, a reset link is on its way. It expires in an hour." });
}));

authRouter.post("/password/reset", resetLimit, ah(async (req, res) => {
  const b = parse(z.object({ token: z.string().min(20).max(200), password: z.string().min(10, "Use at least 10 characters").max(200) }), req.body);
  const userId = await db().tx(async (q) => {
    const r = await q.query<{ user_id: string }>("UPDATE password_resets SET used_at=now() WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now() RETURNING user_id", [sha256(b.token)]);
    const id = r.rows[0]?.user_id;
    if (!id) return null;
    await q.query("UPDATE users SET password_hash=$2 WHERE id=$1", [id, await hashPassword(b.password)]);
    // Every device is signed out, and any other outstanding links stop working.
    await q.query("DELETE FROM sessions WHERE user_id=$1", [id]);
    await q.query("DELETE FROM password_resets WHERE user_id=$1 AND used_at IS NULL", [id]);
    return id;
  });
  if (!userId) throw new HttpError(400, "This reset link has expired or was already used. Ask for a new one.", "invalid_token");
  await authEvent("password_reset", { req, userId });
  // A reset link proves the email, not the authenticator: two-factor accounts still need their code.
  const { twoFactor } = await startSession(req, res, userId);
  res.json({ ok: true, twoFactor });
}));

authRouter.get("/sessions", requireUser, ah(async (req, res) => {
  const mine = req.cookies?.[COOKIE] ? sha256(req.cookies[COOKIE]) : "";
  const rows = (await db().query<any>("SELECT id, created_at, expires_at, user_agent FROM sessions WHERE user_id=$1 AND expires_at > now() ORDER BY created_at DESC", [req.user!.id])).rows;
  res.json(rows.map((s) => ({ current: s.id === mine, created_at: s.created_at, expires_at: s.expires_at, device: describeAgent(s.user_agent) })));
}));

authRouter.post("/sessions/revoke-others", requireUser, ah(async (req, res) => {
  const mine = req.cookies?.[COOKIE] ? sha256(req.cookies[COOKIE]) : "";
  const r = await db().query("DELETE FROM sessions WHERE user_id=$1 AND id<>$2 RETURNING id", [req.user!.id, mine]);
  res.json({ signedOut: r.rows.length });
}));

/** "Chrome on macOS", "Orbital desktop on Windows"… from a user-agent string. */
function describeAgent(ua: string | null) {
  if (!ua) return "Unknown device";
  const app = /Electron\//.test(ua) ? "Orbital desktop" : /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${app} on ${os}` : app;
}

authRouter.get("/me", ah(async (req, res) => {
  if (!req.user) {
    // A fresh desktop install has no accounts yet: open on "Create your Orbital", not "Welcome back".
    const firstRun = config.desktop && !(await db().query("SELECT 1 FROM users LIMIT 1")).rows.length;
    return res.json({ user: null, signupAllowed: config.allowSignup, passwordReset: emailConfigured(), ai: aiStatus(), desktop: config.desktop, firstRun, oauth: enabledProviders() });
  }
  const prefs = (await db().query<{ settings: any }>("SELECT settings FROM user_preferences WHERE user_id=$1", [req.user.id])).rows[0]?.settings ?? {};
  const workspaces = (await db().query(
    `SELECT w.id, w.name, w.kind, m.role, w.parent_id FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id
     WHERE m.user_id=$1 ORDER BY (w.kind='personal') DESC, w.name`, [req.user.id])).rows;
  res.json({
    user: req.user, preferences: prefs, workspaces,
    emailVerified: !!(await db().query("SELECT 1 FROM users WHERE id=$1 AND email_verified_at IS NOT NULL", [req.user.id])).rows.length,
    twoFactor: await hasTwoFactor(req.user.id), ai: aiStatus(), signupAllowed: config.allowSignup, desktop: config.desktop, downloadUrl: config.downloadUrl, serverAdmin: isServerAdmin(req.user.email), oauth: enabledProviders(), hasPassword: await hasPassword(req.user.id),
    server: { version: config.version, database: config.databaseUrl ? "postgres" : "embedded", transcription: !!config.transcription.baseUrl, turn: config.meetings.turnUrls.length > 0, maxParticipants: config.meetings.maxParticipants },
  });
}));

export const api = Router();
api.use(requireUser, resolveWorkspace);

// ── Live events (drives the Neural Core and progress UI) ─────────────────────
api.get("/events", (req, res) => {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
  res.write(`data: ${JSON.stringify({ type: "hello" })}\n\n`);
  const off = subscribe(ws(req), res, actor(req));
  const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
  req.on("close", () => { clearInterval(ping); off(); });
});

// ── Conversations ───────────────────────────────────────────────────────────
api.get("/conversations", ah(async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const r = q
    ? await db().query(
        `SELECT c.id, c.title, c.mode, c.project_id, c.updated_at,
                (SELECT left(m.content, 180) FROM messages m WHERE m.conversation_id=c.id AND (m.tsv @@ plainto_tsquery('english',$2) OR m.content ILIKE '%'||$2||'%') ORDER BY m.created_at DESC LIMIT 1) AS match
         FROM conversations c WHERE c.workspace_id=$1 AND c.created_by=$3 AND (c.title ILIKE '%'||$2||'%' OR EXISTS (
           SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND (m.tsv @@ plainto_tsquery('english',$2) OR m.content ILIKE '%'||$2||'%')))
         ORDER BY c.updated_at DESC LIMIT 50`, [ws(req), q, actor(req)])
    : await db().query("SELECT id, title, mode, project_id, updated_at FROM conversations WHERE workspace_id=$1 AND created_by=$2 ORDER BY updated_at DESC LIMIT 200", [ws(req), actor(req)]);
  res.json(r.rows);
}));

api.post("/conversations", ah(async (req, res) => {
  const b = parse(z.object({ projectId: z.uuid().nullish(), mode: z.enum(MODES).optional() }), req.body ?? {});
  if (b.projectId) await ownProject(ws(req), b.projectId);
  const r = await db().query("INSERT INTO conversations(workspace_id, project_id, mode, created_by) VALUES ($1,$2,$3,$4) RETURNING id, title, mode, project_id, updated_at", [ws(req), b.projectId ?? null, b.mode ?? "standard", actor(req)]);
  res.status(201).json(r.rows[0]);
}));

api.get("/conversations/:id", ah(async (req, res) => {
  const id = idParam(req);
  const c = (await db().query("SELECT id, title, mode, project_id, created_at, updated_at FROM conversations WHERE id=$1 AND workspace_id=$2 AND created_by=$3", [id, ws(req), actor(req)])).rows[0];
  if (!c) throw notFound("Conversation");
  const m = await db().query("SELECT id, role, content, mode, metadata, created_at FROM messages WHERE conversation_id=$1 AND workspace_id=$2 ORDER BY created_at", [id, ws(req)]);
  res.json({ ...c, messages: m.rows });
}));

api.patch("/conversations/:id", ah(async (req, res) => {
  const b = parse(z.object({ title: z.string().min(1).max(120).optional(), projectId: z.uuid().nullable().optional() }), req.body);
  if (b.projectId) await ownProject(ws(req), b.projectId);
  const r = await db().query(
    "UPDATE conversations SET title=COALESCE($3,title), project_id=CASE WHEN $4 THEN $5::uuid ELSE project_id END WHERE id=$1 AND workspace_id=$2 AND created_by=$6 RETURNING id, title, mode, project_id, updated_at",
    [idParam(req), ws(req), b.title ?? null, b.projectId !== undefined, b.projectId ?? null, actor(req)],
  );
  if (!r.rows[0]) throw notFound("Conversation");
  res.json(r.rows[0]);
}));

api.delete("/conversations/:id", ah(async (req, res) => {
  await db().query("DELETE FROM conversations WHERE id=$1 AND workspace_id=$2 AND created_by=$3", [idParam(req), ws(req), actor(req)]);
  res.json({ ok: true });
}));

const chatLimit = rateLimit({ windowMs: 60_000, max: 20, key: "user", name: "chat" });
api.post("/conversations/:id/messages", chatLimit, ah(async (req, res) => {
  const b = parse(z.object({ content: z.string().trim().min(1).max(20000), mode: z.enum(MODES).default("standard"), attachments: z.array(z.uuid()).max(5).default([]) }), req.body);
  const id = idParam(req);
  const workspaceId = ws(req);
  const owned = await db().query("SELECT 1 FROM conversations WHERE id=$1 AND workspace_id=$2 AND created_by=$3", [id, workspaceId, actor(req)]);
  if (!owned.rows.length) throw notFound("Conversation");
  if (b.mode === "deep_research") await assertPro("research");
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
  const ac = new AbortController();
  res.on("close", () => { if (!res.writableFinished) ac.abort(); });
  const write = (event: string, data: unknown) => { if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  try {
    await respond(workspaceId, id, b.content, b.mode, write, ac.signal, b.attachments, actor(req));
  } catch (e: any) {
    log.error("chat failed", { err: e });
    write("error", { message: ac.signal.aborted ? "Stopped." : friendlyAiError(e) });
  }
  res.end();
}));

export const friendlyAiError = describeAiError;

// ── Memories ────────────────────────────────────────────────────────────────
api.get("/memories", ah(async (req, res) => {
  const s = (k: string) => (typeof req.query[k] === "string" ? (req.query[k] as string) : undefined);
  res.json(await listMemories(ws(req), { status: s("status"), category: s("category"), q: s("q") }));
}));

api.post("/memories", ah(async (req, res) => {
  const b = parse(z.object({ content: z.string().trim().min(3).max(2000), category: z.enum(MEMORY_CATEGORIES), importance: z.number().min(0).max(1).optional() }), req.body);
  const r = await createMemory(ws(req), { ...b, origin: "user", reason: "Added by you.", confidence: 1 });
  res.status(201).json(r);
}));

api.patch("/memories/:id", ah(async (req, res) => {
  const b = parse(z.object({
    content: z.string().trim().min(3).max(2000).optional(),
    category: z.enum(MEMORY_CATEGORIES).optional(),
    importance: z.number().min(0).max(1).optional(),
    status: z.enum(["active", "pending", "archived", "rejected"]).optional(),
  }), req.body);
  const m = await updateMemory(ws(req), idParam(req), b);
  if (!m) throw notFound("Memory");
  res.json(m);
}));

api.delete("/memories/:id", ah(async (req, res) => {
  if (!(await deleteMemory(ws(req), idParam(req)))) throw notFound("Memory");
  res.json({ ok: true });
}));

api.post("/memories/merge", ah(async (req, res) => {
  const b = parse(z.object({ keepId: z.uuid(), removeId: z.uuid(), content: z.string().trim().min(3).max(2000).optional() }), req.body);
  const workspaceId = ws(req);
  if (b.content) await updateMemory(workspaceId, b.keepId, { content: b.content });
  await db().query("UPDATE memories SET importance = GREATEST(importance, (SELECT importance FROM memories WHERE id=$3 AND workspace_id=$2)) WHERE id=$1 AND workspace_id=$2", [b.keepId, workspaceId, b.removeId]);
  await deleteMemory(workspaceId, b.removeId);
  res.json({ ok: true });
}));

// ── Knowledge graph ────────────────────────────────────────────────────────
api.get("/graph", ah(async (req, res) => {
  const kinds = typeof req.query.kinds === "string" && req.query.kinds ? req.query.kinds.split(",") : undefined;
  res.json(await getGraph(ws(req), { kinds, includeSuggested: req.query.suggested !== "false" }));
}));

// What the workspace holds, by where it came from, plus how many graph items have no links yet.
// Counts only — no titles or content — so it is cheap and safe to show on the dashboard.
api.get("/graph/layers", ah(async (req, res) => {
  const w = ws(req);
  const r = await db().query(
    `SELECT
       (SELECT count(*) FROM documents WHERE workspace_id=$1 AND kind NOT IN ('pdf','docx','xlsx','pptx','image','text','web_clip'))::int AS notes,
       (SELECT count(*) FROM documents WHERE workspace_id=$1 AND kind IN ('pdf','docx','xlsx','pptx','image','text'))::int AS files,
       (SELECT count(*) FROM documents WHERE workspace_id=$1 AND kind='web_clip')::int AS clips,
       (SELECT count(*) FROM conversations WHERE workspace_id=$1)::int AS chats,
       (SELECT count(*) FROM memories WHERE workspace_id=$1)::int AS memories,
       (SELECT count(*) FROM research_sources WHERE workspace_id=$1)::int AS sources,
       (SELECT count(*) FROM media WHERE workspace_id=$1 AND status='complete')::int AS media,
       (SELECT count(*) FROM knowledge_nodes WHERE workspace_id=$1)::int AS nodes`, [w]);
  const x = r.rows[0];
  // When each item arrived, by month, for the "watch it grow" replay. Counts only.
  const hist = await db().query<{ src: string; m: string; n: number }>(
    `SELECT src, to_char(date_trunc('month', created_at), 'YYYY-MM') AS m, count(*)::int AS n FROM (
       SELECT CASE WHEN kind='web_clip' THEN 'clips' WHEN kind IN ('pdf','docx','xlsx','pptx','image','text') THEN 'files' ELSE 'notes' END AS src, created_at FROM documents WHERE workspace_id=$1
       UNION ALL SELECT 'chats', created_at FROM conversations WHERE workspace_id=$1
       UNION ALL SELECT 'memories', created_at FROM memories WHERE workspace_id=$1
       UNION ALL SELECT 'sources', retrieved_at FROM research_sources WHERE workspace_id=$1
       UNION ALL SELECT 'media', created_at FROM media WHERE workspace_id=$1 AND status='complete'
     ) t GROUP BY 1, 2 ORDER BY 2`, [w]);
  res.json({
    history: hist.rows,
    layers: [
      { id: "notes", count: x.notes }, { id: "files", count: x.files }, { id: "clips", count: x.clips },
      { id: "chats", count: x.chats }, { id: "memories", count: x.memories }, { id: "sources", count: x.sources },
      { id: "media", count: x.media },
    ],
    unlinked: await countUnlinked(w), nodes: x.nodes,
  });
}));

// Open one layer: the items inside it, how connected each one is, and the links between them.
const FILE_KINDS = "('pdf','docx','xlsx','pptx','image','text')";
const LAYER_SQL: Record<string, { sql: string; refType: string | null }> = {
  notes: { refType: "document", sql: `SELECT id, title, left(body, 400) AS preview, kind, created_at, NULL::uuid AS parent FROM documents WHERE workspace_id=$1 AND kind NOT IN ${FILE_KINDS.slice(0, -1)},'web_clip')` },
  files: { refType: "document", sql: `SELECT id, title, left(body, 400) AS preview, kind, created_at, NULL::uuid AS parent FROM documents WHERE workspace_id=$1 AND kind IN ${FILE_KINDS}` },
  clips: { refType: "document", sql: "SELECT id, title, left(body, 400) AS preview, kind, created_at, NULL::uuid AS parent FROM documents WHERE workspace_id=$1 AND kind='web_clip'" },
  chats: { refType: "conversation", sql: `SELECT c.id, c.title, COALESCE((SELECT left(m.content, 400) FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at LIMIT 1), '') AS preview, c.mode AS kind, c.created_at, NULL::uuid AS parent FROM conversations c WHERE c.workspace_id=$1` },
  memories: { refType: "memory", sql: "SELECT id, left(content, 160) AS title, content AS preview, category AS kind, created_at, NULL::uuid AS parent FROM memories WHERE workspace_id=$1" },
  sources: { refType: null, sql: "SELECT id, title, left(excerpt, 400) AS preview, source_type AS kind, retrieved_at AS created_at, research_id AS parent FROM research_sources WHERE workspace_id=$1" },
  media: { refType: null, sql: "SELECT id, CASE WHEN title='' THEN kind ELSE title END AS title, left(transcript, 400) AS preview, kind, created_at, NULL::uuid AS parent FROM media WHERE workspace_id=$1 AND status='complete'" },
};
const itemHref = (layer: string, it: any) =>
  layer === "chats" ? `/c/${it.id}` : layer === "memories" ? "/knowledge?tab=memory" : layer === "sources" ? `/research/${it.parent}`
    : layer === "media" ? `/media/${it.id}` : it.kind === "doc" ? `/papers/${it.id}` : `/knowledge/${it.id}`;

api.get("/graph/layers/:layer/items", ah(async (req, res) => {
  const layer = String(req.params.layer);
  const def = LAYER_SQL[layer];
  if (!def) throw notFound("Layer");
  const w = ws(req);
  const limit = Math.min(400, Math.max(1, Number(req.query.limit) || 300));
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 200) : "";
  const where = q ? " WHERE (t.title ILIKE '%' || $2 || '%' OR t.preview ILIKE '%' || $2 || '%')" : "";
  const params = q ? [w, q] : [w];
  const total = (await db().query<{ n: number }>(`SELECT count(*)::int AS n FROM (${def.sql}) t${where}`, params)).rows[0].n;
  const rows = (await db().query<any>(`SELECT * FROM (${def.sql}) t${where} ORDER BY created_at DESC LIMIT ${limit}`, params)).rows;
  // Each item's place in the graph, and how many confirmed and suggested links it has.
  const nodes = def.refType && rows.length ? (await db().query<any>(
    `SELECT n.id, n.ref_id, n.summary,
            (SELECT count(*) FROM knowledge_edges e WHERE e.workspace_id=$1 AND e.status='confirmed' AND (e.source_id=n.id OR e.target_id=n.id))::int AS links,
            (SELECT count(*) FROM knowledge_edges e WHERE e.workspace_id=$1 AND e.status='suggested' AND (e.source_id=n.id OR e.target_id=n.id))::int AS suggested
     FROM knowledge_nodes n WHERE n.workspace_id=$1 AND n.ref_type=$2 AND n.ref_id = ANY($3::uuid[])`, [w, def.refType, rows.map((r) => r.id)])).rows : [];
  const byRef = new Map(nodes.map((n: any) => [n.ref_id, n]));
  const nodeIds = nodes.map((n: any) => n.id);
  const edges = nodeIds.length ? (await db().query<any>(
    `SELECT source_id, target_id FROM knowledge_edges WHERE workspace_id=$1 AND status='confirmed' AND source_id = ANY($2::uuid[]) AND target_id = ANY($2::uuid[])`, [w, nodeIds])).rows : [];
  const itemOfNode = new Map(nodes.map((n: any) => [n.id, n.ref_id]));
  res.json({
    layer, total,
    items: rows.map((r) => {
      const n = byRef.get(r.id);
      return { id: r.id, title: r.title || "Untitled", preview: (r.preview || n?.summary || "").replace(/\s+/g, " ").trim(), kind: r.kind, created_at: r.created_at,
        href: itemHref(layer, r), nodeId: n?.id ?? null, links: n?.links ?? 0, suggested: n?.suggested ?? 0 };
    }),
    edges: edges.map((e: any) => [itemOfNode.get(e.source_id), itemOfNode.get(e.target_id)]),
  });
}));

// Link up: graph items with no confirmed connection, each with candidates to connect it to.
api.get("/graph/unlinked", ah(async (req, res) => {
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 24));
  res.json(await listUnlinked(ws(req), limit));
}));

api.get("/nodes/:id", ah(async (req, res) => {
  const d = await getNodeDetail(ws(req), idParam(req));
  if (!d) throw notFound("Node");
  res.json(d);
}));

api.post("/nodes", ah(async (req, res) => {
  const b = parse(z.object({ title: z.string().trim().min(1).max(300), summary: z.string().max(4000).default(""), category: z.string().max(60).default("") }), req.body);
  const id = await upsertNode(ws(req), { kind: "concept", ...b });
  res.status(201).json({ id });
}));

api.patch("/nodes/:id", ah(async (req, res) => {
  const b = parse(z.object({ title: z.string().trim().min(1).max(300).optional(), summary: z.string().max(4000).optional(), category: z.string().max(60).optional() }), req.body);
  const r = await db().query("UPDATE knowledge_nodes SET title=COALESCE($3,title), summary=COALESCE($4,summary), category=COALESCE($5,category), updated_at=now() WHERE id=$1 AND workspace_id=$2 AND kind='concept' RETURNING id",
    [idParam(req), ws(req), b.title ?? null, b.summary ?? null, b.category ?? null]);
  if (!r.rows[0]) throw new HttpError(400, "Only concept nodes are edited here; edit notes, memories and research at their source.");
  res.json({ ok: true });
}));

api.delete("/nodes/:id", ah(async (req, res) => {
  const r = await db().query("DELETE FROM knowledge_nodes WHERE id=$1 AND workspace_id=$2 AND kind IN ('concept','finding') RETURNING id", [idParam(req), ws(req)]);
  if (!r.rows[0]) throw new HttpError(400, "Only concepts and findings can be deleted from the graph directly.");
  res.json({ ok: true });
}));

api.post("/nodes/:id/suggest", ah(async (req, res) => {
  res.json({ added: await suggestConnections(ws(req), idParam(req), 8) });
}));

api.post("/edges", ah(async (req, res) => {
  const b = parse(z.object({ sourceId: z.uuid(), targetId: z.uuid(), relation: z.enum(RELATIONS), rationale: z.string().max(500).default("") }), req.body);
  if (b.sourceId === b.targetId) throw new HttpError(400, "A node can't connect to itself");
  res.status(201).json({ id: await createEdge(ws(req), b.sourceId, b.targetId, b.relation, b.rationale) });
}));

// "Not related": remembered so Link up doesn't offer the pair again.
api.post("/edges/dismiss", ah(async (req, res) => {
  const b = parse(z.object({ sourceId: z.uuid(), targetId: z.uuid() }), req.body);
  if (b.sourceId === b.targetId) throw new HttpError(400, "A node can't connect to itself");
  if (!(await dismissPair(ws(req), b.sourceId, b.targetId))) throw notFound("Node");
  res.json({ ok: true });
}));

api.patch("/edges/:id", ah(async (req, res) => {
  const b = parse(z.object({ status: z.enum(["confirmed", "rejected"]) }), req.body);
  const r = await setEdgeStatus(ws(req), idParam(req), b.status);
  if (!r) throw notFound("Connection");
  res.json(r);
}));

api.delete("/edges/:id", ah(async (req, res) => {
  await db().query("DELETE FROM knowledge_edges WHERE id=$1 AND workspace_id=$2", [idParam(req), ws(req)]);
  res.json({ ok: true });
}));

// ── Feedback ───────────────────────────────────────────────────────────────
api.post("/feedback", ah(async (req, res) => {
  const b = parse(z.object({ targetType: z.enum(["message", "opportunity", "research", "memory", "edge"]), targetId: z.uuid(), rating: z.union([z.literal(-1), z.literal(1)]), comment: z.string().max(2000).default("") }), req.body);
  const table = { message: "messages", opportunity: "opportunities", research: "research_sessions", memory: "memories", edge: "knowledge_edges" }[b.targetType];
  const owned = await db().query(`SELECT 1 FROM ${table} WHERE id=$1 AND workspace_id=$2`, [b.targetId, ws(req)]);
  if (!owned.rows.length) throw notFound("Item");
  await db().query("DELETE FROM feedback WHERE workspace_id=$1 AND target_type=$2 AND target_id=$3 AND created_by=$4", [ws(req), b.targetType, b.targetId, actor(req)]);
  await db().query("INSERT INTO feedback(workspace_id, target_type, target_id, rating, comment, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [ws(req), b.targetType, b.targetId, b.rating, b.comment, actor(req)]);
  await logActivity(ws(req), "feedback.given", `${b.rating > 0 ? "Helpful" : "Not helpful"}: ${b.targetType}`);
  res.json({ ok: true });
}));

/** A milestone that belongs to this workspace (and, when given, to this project). */
export async function ownMilestone(workspaceId: string, milestoneId: string, projectId?: string) {
  const r = await db().query("SELECT 1 FROM milestones WHERE id=$1 AND workspace_id=$2" + (projectId ? " AND project_id=$3" : ""), projectId ? [milestoneId, workspaceId, projectId] : [milestoneId, workspaceId]);
  if (!r.rows.length) throw notFound("Milestone");
}

/** A folder that belongs to this workspace. */
export async function ownFolder(workspaceId: string, folderId: string) {
  if (!isUuid(folderId)) throw new HttpError(400, "Invalid folder", "invalid_input");
  const r = await db().query("SELECT 1 FROM folders WHERE id=$1 AND workspace_id=$2", [folderId, workspaceId]);
  if (!r.rows.length) throw notFound("Folder");
}

export async function ownProject(workspaceId: string, projectId: string) {
  if (!isUuid(projectId)) throw new HttpError(400, "Invalid project");
  const r = await db().query("SELECT 1 FROM projects WHERE id=$1 AND workspace_id=$2", [projectId, workspaceId]);
  if (!r.rows.length) throw notFound("Project");
}

export { strip };
