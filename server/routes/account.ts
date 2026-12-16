import { Router } from "express";
import * as z from "zod/v4";
import { db } from "../db/client.js";
import { ah, HttpError, parse, ws, actor } from "../lib/http.js";
import { hasPassword, recentlyReauthenticated } from "../auth/oauth.js";
import { verifyPassword } from "../auth/auth.js";
import { authEvent } from "../lib/authEvents.js";
import { ACCENTS, BACKGROUNDS, CORE_PALETTES, LIMITS as ENV_LIMITS, NAV_KEYS, TEXT_SIZES, WIDGET_SIZES, WIDGET_TYPES } from "../../shared/environment.js";

/** The signed-in person's own things: their preferences, exporting their data, deleting their account. */
export const account = Router();

/** Your environment (dashboards, layout, theme): strictly shaped and size-capped, since it's stored as given. */
const slug = z.string().regex(/^[a-z0-9-]{1,40}$/);
const EnvironmentInput = z.object({
  home: z.enum(["chat", "dashboard"]).optional(),
  dashboards: z.array(z.object({
    id: slug,
    name: z.string().trim().min(1).max(ENV_LIMITS.name),
    widgets: z.array(z.object({ id: slug, type: z.enum(WIDGET_TYPES), size: z.enum(WIDGET_SIZES) }).strict()).max(ENV_LIMITS.widgets),
  }).strict()).min(1).max(ENV_LIMITS.dashboards).optional(),
  activeDashboard: slug.optional(),
  nav: z.object({ order: z.array(z.enum(NAV_KEYS)).max(NAV_KEYS.length), hidden: z.array(z.enum(NAV_KEYS)).max(NAV_KEYS.length) }).strict().optional(),
  contextPanel: z.enum(["remember", "open", "closed"]).optional(),
  accent: z.enum(ACCENTS).optional(),
  corePalette: z.enum(CORE_PALETTES).optional(),
  background: z.enum(BACKGROUNDS).optional(),
  textSize: z.enum(TEXT_SIZES).optional(),
}).strict();

account.put("/preferences", ah(async (req, res) => {
  const b = parse(z.object({
    reducedMotion: z.enum(["system", "on", "off"]).optional(),
    particleDensity: z.enum(["auto", "low", "medium", "high"]).optional(),
    defaultMode: z.enum(["standard", "deep_research", "deep_thinking", "opportunity", "learning"]).optional(),
    autoExtractMemories: z.boolean().optional(),
    speakAnswers: z.boolean().optional(),
    voiceName: z.string().max(160).optional(),
    voiceRate: z.number().min(0.7).max(1.5).optional(),
    focusMinutes: z.union([z.literal(25), z.literal(50), z.literal(90)]).optional(),
    nudges: z.boolean().optional(),
    learnAnswerStyle: z.boolean().optional(),
    language: z.enum(["auto", "en", "es", "fr", "pt", "de"]).optional(),
    environment: EnvironmentInput.optional(),
    clock: z.object({ show: z.boolean(), hour12: z.enum(["auto", "12", "24"]) }).strict().optional(),
    weather: z.object({
      place: z.object({ name: z.string().trim().min(1).max(80), region: z.string().max(80), country: z.string().max(80), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).strict().nullable(),
      unit: z.enum(["c", "f"]),
      // How the place was chosen: typed in, the device's location, or guessed from the time zone (tz).
      source: z.enum(["typed", "device", "timezone"]).optional(),
      tz: z.string().max(64).optional(),
    }).strict().optional(),
  }), req.body);
  const r = await db().query("INSERT INTO user_preferences(user_id, settings) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET settings = user_preferences.settings || $2, updated_at=now() RETURNING settings", [actor(req), JSON.stringify(b)]);
  res.json(r.rows[0].settings);
}));

account.get("/export", ah(async (req, res) => {
  const workspaceId = ws(req);
  if (req.workspace!.kind === "business" && !["owner", "admin"].includes(req.workspace!.role)) throw new HttpError(403, "Only workspace admins can export a shared workspace.", "forbidden");
  const t = async (sql: string) => (await db().query(sql, sql.includes("$2") ? [workspaceId, actor(req)] : [workspaceId])).rows;
  const data = {
    exportedAt: new Date().toISOString(),
    conversations: await t("SELECT id, title, mode, project_id, created_at FROM conversations WHERE workspace_id=$1 AND created_by=$2"),
    messages: await t("SELECT m.id, m.conversation_id, m.role, m.content, m.mode, m.metadata, m.created_at FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.workspace_id=$1 AND c.created_by=$2 ORDER BY m.created_at"),
    memories: await t("SELECT id, content, category, confidence, importance, status, origin, reason, source_type, source_id, user_corrected, created_at, updated_at FROM memories WHERE workspace_id=$1"),
    knowledgeNodes: await t("SELECT id, kind, title, summary, category, ref_type, ref_id, created_at FROM knowledge_nodes WHERE workspace_id=$1"),
    knowledgeEdges: await t("SELECT id, source_id, target_id, relation, status, origin, confidence, rationale, created_at FROM knowledge_edges WHERE workspace_id=$1"),
    documents: await t("SELECT id, title, body, html, kind, tags, folder_id, project_id, source_url, file_name, created_at, updated_at FROM documents WHERE workspace_id=$1"),
    folders: await t("SELECT * FROM folders WHERE workspace_id=$1"),
    research: await t("SELECT * FROM research_sessions WHERE workspace_id=$1"),
    researchSources: await t("SELECT * FROM research_sources WHERE workspace_id=$1"),
    projects: await t("SELECT * FROM projects WHERE workspace_id=$1"),
    tasks: await t("SELECT * FROM tasks WHERE workspace_id=$1"),
    milestones: await t("SELECT * FROM milestones WHERE workspace_id=$1"),
    opportunities: await t("SELECT * FROM opportunities WHERE workspace_id=$1"),
    knowledgeGaps: await t("SELECT * FROM knowledge_gaps WHERE workspace_id=$1"),
    feedback: await t("SELECT * FROM feedback WHERE workspace_id=$1"),
    hypotheses: await t("SELECT * FROM hypotheses WHERE workspace_id=$1"),
    theses: await t("SELECT * FROM theses WHERE workspace_id=$1"),
    extractedKnowledge: await t("SELECT id, document_id, kind, title, detail, quote, subtype, date_text, sort_date, part, mentions, verified FROM extracted_items WHERE workspace_id=$1"),
    maintenance: await t("SELECT id, kind, title, reason, items, status, resolution, created_at, resolved_at FROM maintenance_suggestions WHERE workspace_id=$1"),
    // Personal to you, even in a shared workspace:
    reminders: await t("SELECT id, title, note, due_at, item_type, item_id, status, created_at FROM reminders WHERE workspace_id=$1 AND user_id=$2"),
    focusSessions: await t("SELECT id, objective, project_id, document_id, planned_minutes, focused_seconds, tasks_completed, outcome, started_at, ended_at FROM focus_sessions WHERE workspace_id=$1 AND user_id=$2"),
    preferences: (await db().query("SELECT settings FROM user_preferences WHERE user_id=$1", [actor(req)])).rows[0]?.settings ?? {},
    answerPreferences: (await db().query("SELECT rule, topic, example, origin, times_seen, active, created_at, updated_at FROM answer_preferences WHERE user_id=$1", [actor(req)])).rows,
    note: "Uploaded images are included as documents (their text); the image files themselves stay on the server.",
  };
  res.setHeader("content-disposition", `attachment; filename="orbital-export-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(data);
}));

account.post("/account/delete", ah(async (req, res) => {
  // Re-enter the password: a borrowed or stolen session alone can't delete an account.
  const b = parse(z.object({ confirm: z.literal("DELETE"), password: z.string().max(200).optional() }), req.body);
  const me = actor(req);
  if (await hasPassword(me)) {
    const u = (await db().query<{ password_hash: string }>("SELECT password_hash FROM users WHERE id=$1", [me])).rows[0];
    if (!b.password) throw new HttpError(400, "Enter your password", "invalid_input");
    if (!u || !(await verifyPassword(b.password, u.password_hash))) throw new HttpError(401, "That password isn't right.", "bad_credentials");
  } else if (!(await recentlyReauthenticated(req))) {
    // No password on this account (made with Google/Apple): a fresh confirmation with that provider instead.
    throw new HttpError(401, "Confirm with Google or Apple first, then delete your account.", "reauth_required");
  }
  const shared = (await db().query<{ name: string }>(
    `SELECT w.name FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id AND m.user_id=$1 AND m.role='owner'
     WHERE w.kind='business' AND EXISTS (SELECT 1 FROM workspace_members o WHERE o.workspace_id=w.id AND o.user_id<>$1)`, [me])).rows;
  if (shared.length) throw new HttpError(409, `Transfer ownership of ${shared.map((s) => s.name).join(", ")} before deleting your account.`, "owns_workspaces");
  await authEvent("account_deleted", { req, userId: me });
  // All or nothing: the personal workspace, business workspaces only this person owns, then the account.
  await db().tx(async (q) => {
    await q.query(
      `DELETE FROM workspaces w WHERE w.id=$1 OR (w.kind='business' AND EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id=w.id AND m.user_id=$1 AND m.role='owner'))`, [me]);
    await q.query("DELETE FROM users WHERE id=$1", [me]);
  });
  res.clearCookie("orbital_session", { path: "/" });
  res.json({ ok: true });
}));
