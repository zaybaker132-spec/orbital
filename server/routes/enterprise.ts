import dns from "node:dns";
import { Router, type Request } from "express";
import * as z from "zod/v4";
import { db } from "../db/client.js";
import { config } from "../config.js";
import { actor, ah, HttpError, idParam, notFound, parse, ws } from "../lib/http.js";
import { requireRole } from "../auth/workspace.js";
import { audit } from "../lib/audit.js";
import { encrypt, randomToken, sha256 } from "../lib/crypto.js";
import { rateLimit } from "../lib/rateLimit.js";
import { DOMAIN_RE, PUBLIC_DOMAINS, domainOf, hasTwoFactor, isVerified } from "../auth/identity.js";
import { checkCert, discoverOidc, oidcRedirectUri, samlAcsUrl, spEntityId, SsoError, ssoConfig } from "../auth/sso.js";
import { forgetAiPolicy, usageSummary } from "../lib/usage.js";
import multer from "multer";
import { importExport } from "../engines/importer.js";

/**
 * Running a company on Orbital: verified email domains (and joining by domain), company single sign-on,
 * SCIM provisioning tokens, security and data policies, department workspaces, and the admin overview.
 */
export const enterprise = Router();
const who = (req: Request) => ({ id: actor(req), label: req.user!.email });

/** Company features belong to a top-level business workspace (not a personal one, not a department). */
function companyOnly(req: Request) {
  if (req.workspace!.kind !== "business") throw new HttpError(400, "This is for team workspaces. Create one from the workspace menu.", "personal_workspace");
  if (req.workspace!.parentId) throw new HttpError(400, "Set this up on the company workspace; its departments follow it.", "department_workspace");
}

// ── Verified domains ─────────────────────────────────────────────────────────────────────────────
type TxtResolver = (name: string) => Promise<string[][]>;
let resolveTxt: TxtResolver = (name) => dns.promises.resolveTxt(name);
/** Tests replace DNS with a fixed answer. */
export const setTxtResolver = (r: TxtResolver | null) => { resolveTxt = r ?? ((name) => dns.promises.resolveTxt(name)); };
const RECORD = "_orbital-verification";

const domainRow = (d: any) => ({
  id: d.id, domain: d.domain, verified: !!d.verified_at, verifiedAt: d.verified_at, autoJoin: d.auto_join, joinRole: d.join_role, createdAt: d.created_at,
  // What to add at the DNS host (until verified).
  record: d.verified_at ? null : { type: "TXT", name: `${RECORD}.${d.domain}`, value: `orbital-verification=${d.token}` },
});

enterprise.get("/workspace/domains", requireRole("admin"), ah(async (req, res) => {
  res.json((await db().query("SELECT * FROM workspace_domains WHERE workspace_id=$1 ORDER BY domain", [ws(req)])).rows.map(domainRow));
}));

enterprise.post("/workspace/domains", requireRole("admin"), rateLimit({ windowMs: 60 * 60_000, max: 20, key: "user", name: "domain-add" }), ah(async (req, res) => {
  companyOnly(req);
  const { domain } = parse(z.object({ domain: z.string().trim().toLowerCase().max(253).transform((s) => s.replace(/^@/, "").replace(/\.$/, "")) }), req.body);
  if (!DOMAIN_RE.test(domain)) throw new HttpError(400, "Enter a domain like yourcompany.com.", "invalid_domain");
  if (PUBLIC_DOMAINS.has(domain)) throw new HttpError(400, `${domain} is a public email service, so no company can claim it.`, "public_domain");
  if ((await db().query("SELECT 1 FROM workspace_domains WHERE domain=$1 AND verified_at IS NOT NULL", [domain])).rows.length) {
    throw new HttpError(409, `${domain} is already verified by another workspace.`, "domain_taken");
  }
  const r = await db().query("INSERT INTO workspace_domains(workspace_id, domain, token) VALUES ($1,$2,$3) ON CONFLICT (workspace_id, domain) DO UPDATE SET domain=EXCLUDED.domain RETURNING *", [ws(req), domain, randomToken(18)]);
  await audit(ws(req), who(req), "domain.added", { type: "domain", id: r.rows[0].id }, { domain });
  res.status(201).json(domainRow(r.rows[0]));
}));

enterprise.post("/workspace/domains/:id/verify", requireRole("admin"), rateLimit({ windowMs: 60 * 60_000, max: 30, key: "user", name: "domain-verify" }), ah(async (req, res) => {
  const d = (await db().query<any>("SELECT * FROM workspace_domains WHERE id=$1 AND workspace_id=$2", [idParam(req), ws(req)])).rows[0];
  if (!d) throw notFound("Domain");
  if (d.verified_at) return res.json(domainRow(d));
  let records: string[] = [];
  try {
    records = (await resolveTxt(`${RECORD}.${d.domain}`)).map((parts) => parts.join(""));
  } catch (e: any) {
    if (!["ENOTFOUND", "ENODATA", "ESERVFAIL", "ETIMEOUT", "ENOTIMP", "EREFUSED"].includes(e?.code)) throw e;
  }
  if (!records.includes(`orbital-verification=${d.token}`)) {
    throw new HttpError(400, `We couldn't find the TXT record at ${RECORD}.${d.domain} yet. DNS changes can take up to an hour to appear.`, "record_not_found");
  }
  try {
    const r = await db().query("UPDATE workspace_domains SET verified_at=now() WHERE id=$1 RETURNING *", [d.id]);
    await audit(ws(req), who(req), "domain.verified", { type: "domain", id: d.id }, { domain: d.domain });
    res.json(domainRow(r.rows[0]));
  } catch (e: any) {
    if (e?.code === "23505") throw new HttpError(409, `${d.domain} was verified by another workspace first.`, "domain_taken");
    throw e;
  }
}));

enterprise.patch("/workspace/domains/:id", requireRole("admin"), ah(async (req, res) => {
  const b = parse(z.object({ autoJoin: z.boolean().optional(), joinRole: z.enum(["member", "viewer"]).optional() }), req.body);
  const r = await db().query("UPDATE workspace_domains SET auto_join=COALESCE($3, auto_join), join_role=COALESCE($4, join_role) WHERE id=$1 AND workspace_id=$2 RETURNING *",
    [idParam(req), ws(req), b.autoJoin ?? null, b.joinRole ?? null]);
  if (!r.rows[0]) throw notFound("Domain");
  await audit(ws(req), who(req), "domain.updated", { type: "domain", id: r.rows[0].id }, b);
  res.json(domainRow(r.rows[0]));
}));

enterprise.delete("/workspace/domains/:id", requireRole("admin"), ah(async (req, res) => {
  const r = await db().query<{ domain: string }>("DELETE FROM workspace_domains WHERE id=$1 AND workspace_id=$2 RETURNING domain", [idParam(req), ws(req)]);
  if (!r.rows[0]) throw notFound("Domain");
  // Requiring company sign-in makes no sense without a domain it covers.
  if (!(await db().query("SELECT 1 FROM workspace_domains WHERE workspace_id=$1 AND verified_at IS NOT NULL", [ws(req)])).rows.length) {
    await db().query("UPDATE workspaces SET settings = settings - 'enforceSso' WHERE id=$1", [ws(req)]);
  }
  await audit(ws(req), who(req), "domain.removed", { type: "domain", id: idParam(req) }, { domain: r.rows[0].domain });
  res.json({ ok: true });
}));

// ── Joining by domain ────────────────────────────────────────────────────────────────────────────
async function joinableFor(userId: string, email: string) {
  return (await db().query<{ id: string; name: string; role: string; members: number }>(
    `SELECT w.id, w.name, d.join_role AS role, (SELECT count(*)::int FROM workspace_members x WHERE x.workspace_id=w.id) AS members
     FROM workspace_domains d JOIN workspaces w ON w.id=d.workspace_id
     WHERE d.domain=$1 AND d.verified_at IS NOT NULL AND d.auto_join
       AND NOT EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id=w.id AND m.user_id=$2)
       AND NOT EXISTS (SELECT 1 FROM scim_users s WHERE s.workspace_id=w.id AND s.user_id=$2 AND NOT s.active)`,
    [domainOf(email), userId])).rows;
}

/** Company workspaces you can join because of your confirmed work email. */
enterprise.get("/workspaces/joinable", ah(async (req, res) => {
  if (!(await isVerified(actor(req)))) return res.json({ verified: false, workspaces: [] });
  res.json({ verified: true, workspaces: await joinableFor(actor(req), req.user!.email) });
}));

enterprise.post("/workspaces/:id/join", rateLimit({ windowMs: 60 * 60_000, max: 20, key: "user", name: "ws-join" }), ah(async (req, res) => {
  if (!(await isVerified(actor(req)))) throw new HttpError(403, "Confirm your email first, then you can join your company's workspace.", "email_unverified");
  const w = (await joinableFor(actor(req), req.user!.email)).find((x) => x.id === idParam(req));
  if (!w) throw new HttpError(404, "You can't join that workspace with this email.", "not_joinable");
  await db().query("INSERT INTO workspace_members(workspace_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [w.id, actor(req), w.role]);
  await audit(w.id, who(req), "member.joined_by_domain", { type: "user", id: actor(req) }, { role: w.role });
  res.json({ id: w.id, name: w.name, kind: "business", role: w.role });
}));

// ── Policies ─────────────────────────────────────────────────────────────────────────────────────
export interface AiPolicy { enabled: boolean; monthlyTokens: number | null; redactPii: boolean }
const PolicyInput = z.object({
  require2fa: z.boolean().optional(),
  enforceSso: z.boolean().optional(),
  legalHold: z.boolean().optional(),
  retention: z.object({ conversationsDays: z.number().int().min(7).max(3650).nullable() }).strict().optional(),
  ai: z.object({
    enabled: z.boolean().optional(),
    monthlyTokens: z.number().int().min(1000).max(10_000_000_000).nullable().optional(),
    redactPii: z.boolean().optional(),
  }).strict().optional(),
}).strict();

const policiesOf = (s: any) => ({
  require2fa: !!s?.require2fa,
  enforceSso: !!s?.enforceSso,
  legalHold: !!s?.legalHold,
  retention: { conversationsDays: s?.retention?.conversationsDays ?? null },
  ai: { enabled: s?.ai?.enabled !== false, monthlyTokens: s?.ai?.monthlyTokens ?? null, redactPii: !!s?.ai?.redactPii } as AiPolicy,
});

enterprise.get("/workspace/policies", ah(async (req, res) => {
  const s = (await db().query<{ settings: any }>("SELECT settings FROM workspaces WHERE id=$1", [ws(req)])).rows[0]?.settings;
  res.json({ ...policiesOf(s), inherited: req.workspace!.policy, serverMonthlyTokens: config.aiLimits.monthlyTokensPerWorkspace || null });
}));

enterprise.patch("/workspace/policies", requireRole("admin"), ah(async (req, res) => {
  if (req.workspace!.kind !== "business") throw new HttpError(400, "Policies are for team workspaces.", "personal_workspace");
  const b = parse(PolicyInput, req.body);
  const cur = (await db().query<{ settings: any }>("SELECT settings FROM workspaces WHERE id=$1", [ws(req)])).rows[0]?.settings ?? {};
  if (b.legalHold !== undefined && b.legalHold !== !!cur.legalHold && req.workspace!.role !== "owner") {
    throw new HttpError(403, "Only an owner can place or lift a legal hold.", "forbidden");
  }
  if (b.require2fa && !cur.require2fa && !(await hasTwoFactor(actor(req)))) {
    throw new HttpError(400, "Turn on two-factor sign-in for your own account first, so you aren't locked out.", "2fa_self_first");
  }
  if (b.enforceSso && !cur.enforceSso) {
    if (req.workspace!.parentId) throw new HttpError(400, "Set this on the company workspace.", "department_workspace");
    const sso = await ssoConfig(ws(req));
    const domains = (await db().query("SELECT 1 FROM workspace_domains WHERE workspace_id=$1 AND verified_at IS NOT NULL", [ws(req)])).rows.length;
    if (!sso?.enabled || !domains) throw new HttpError(400, "Verify a domain and turn on company sign-in first.", "sso_not_ready");
  }
  const next: any = { ...cur };
  for (const k of ["require2fa", "enforceSso", "legalHold"] as const) if (b[k] !== undefined) { if (b[k]) next[k] = true; else delete next[k]; }
  if (b.retention) next.retention = b.retention;
  if (b.ai) next.ai = { ...(cur.ai ?? {}), ...b.ai };
  await db().query("UPDATE workspaces SET settings=$2 WHERE id=$1", [ws(req), JSON.stringify(next)]);
  forgetAiPolicy();
  await audit(ws(req), who(req), "policies.updated", { type: "workspace", id: ws(req) }, b);
  res.json(policiesOf(next));
}));

// ── Company single sign-on settings ──────────────────────────────────────────────────────────────
const ssoView = (workspaceId: string, s: Awaited<ReturnType<typeof ssoConfig>>) => ({
  configured: !!s,
  protocol: s?.protocol ?? null,
  enabled: !!s?.enabled,
  defaultRole: s?.default_role ?? "member",
  issuer: s?.issuer ?? null, clientId: s?.client_id ?? null, hasClientSecret: !!s?.client_secret,
  idpEntityId: s?.idp_entity_id ?? null, idpSsoUrl: s?.idp_sso_url ?? null, certificate: s?.idp_cert ? checkCertSafe(s.idp_cert) : null,
  // What the identity provider needs from Orbital.
  sp: config.publicUrl ? {
    oidcRedirectUri: oidcRedirectUri(), samlEntityId: spEntityId(workspaceId), samlAcsUrl: samlAcsUrl(),
    samlMetadataUrl: `${config.publicUrl}/api/auth/sso/saml/${workspaceId}/metadata`,
  } : null,
});
function checkCertSafe(pem: string) { try { return checkCert(pem); } catch { return null; } }

enterprise.get("/workspace/sso", requireRole("admin"), ah(async (req, res) => {
  res.json(ssoView(ws(req), await ssoConfig(ws(req))));
}));

const httpsUrl = z.string().trim().max(500).refine((s) => { try { const u = new URL(s); return u.protocol === "https:" || (process.env.ORBITAL_SSO_ALLOW_HTTP === "true" && u.protocol === "http:"); } catch { return false; } }, "Use an https:// address");
const SsoInput = z.discriminatedUnion("protocol", [
  z.object({ protocol: z.literal("oidc"), issuer: httpsUrl, clientId: z.string().trim().min(1).max(300), clientSecret: z.string().max(2000).optional(), enabled: z.boolean().optional(), defaultRole: z.enum(["member", "viewer"]).optional() }).strict(),
  z.object({ protocol: z.literal("saml"), idpEntityId: z.string().trim().max(500).optional(), idpSsoUrl: httpsUrl, certificate: z.string().max(20_000).optional(), enabled: z.boolean().optional(), defaultRole: z.enum(["member", "viewer"]).optional() }).strict(),
]);

enterprise.put("/workspace/sso", requireRole("owner"), ah(async (req, res) => {
  companyOnly(req);
  if (!config.publicUrl) throw new HttpError(503, "Company sign-in needs ORBITAL_PUBLIC_URL to be set on the server.", "sso_unavailable");
  const b = parse(SsoInput, req.body);
  const cur = await ssoConfig(ws(req));
  if (b.enabled && !(await db().query("SELECT 1 FROM workspace_domains WHERE workspace_id=$1 AND verified_at IS NOT NULL", [ws(req)])).rows.length) {
    throw new HttpError(400, "Verify your company's email domain first: company sign-in only covers verified domains.", "no_verified_domain");
  }
  if (b.protocol === "oidc") {
    try { await discoverOidc(b.issuer); } catch (e) {
      throw new HttpError(400, `We couldn't read the provider's configuration at ${b.issuer.replace(/\/$/, "")}/.well-known/openid-configuration${e instanceof SsoError ? ` (${e.message})` : ""}.`, "bad_issuer");
    }
    const secret = b.clientSecret ? encrypt(b.clientSecret) : cur?.protocol === "oidc" ? cur.client_secret : null;
    if (!secret) throw new HttpError(400, "Enter the client secret from your identity provider.", "invalid_input");
    await db().query(
      `INSERT INTO workspace_sso(workspace_id, protocol, issuer, client_id, client_secret, idp_entity_id, idp_sso_url, idp_cert, enabled, default_role, updated_at)
       VALUES ($1,'oidc',$2,$3,$4,NULL,NULL,NULL,$5,$6,now())
       ON CONFLICT (workspace_id) DO UPDATE SET protocol='oidc', issuer=$2, client_id=$3, client_secret=$4, idp_entity_id=NULL, idp_sso_url=NULL, idp_cert=NULL, enabled=$5, default_role=$6, updated_at=now()`,
      [ws(req), b.issuer.replace(/\/$/, ""), b.clientId, secret, !!b.enabled, b.defaultRole ?? "member"]);
  } else {
    const certificate = b.certificate?.trim() || (cur?.protocol === "saml" ? cur.idp_cert : null);
    if (!certificate) throw new HttpError(400, "Paste the signing certificate from your identity provider.", "bad_cert");
    checkCert(certificate);
    await db().query(
      `INSERT INTO workspace_sso(workspace_id, protocol, issuer, client_id, client_secret, idp_entity_id, idp_sso_url, idp_cert, enabled, default_role, updated_at)
       VALUES ($1,'saml',NULL,NULL,NULL,$2,$3,$4,$5,$6,now())
       ON CONFLICT (workspace_id) DO UPDATE SET protocol='saml', issuer=NULL, client_id=NULL, client_secret=NULL, idp_entity_id=$2, idp_sso_url=$3, idp_cert=$4, enabled=$5, default_role=$6, updated_at=now()`,
      [ws(req), b.idpEntityId || null, b.idpSsoUrl, certificate, !!b.enabled, b.defaultRole ?? "member"]);
  }
  if (!b.enabled) await db().query("UPDATE workspaces SET settings = settings - 'enforceSso' WHERE id=$1", [ws(req)]);
  const { clientSecret: _s, certificate: _c, ...safe } = b as any;
  await audit(ws(req), who(req), "sso.updated", { type: "workspace", id: ws(req) }, safe);
  res.json(ssoView(ws(req), await ssoConfig(ws(req))));
}));

enterprise.delete("/workspace/sso", requireRole("owner"), ah(async (req, res) => {
  await db().query("DELETE FROM workspace_sso WHERE workspace_id=$1", [ws(req)]);
  await db().query("UPDATE workspaces SET settings = settings - 'enforceSso' WHERE id=$1", [ws(req)]);
  await audit(ws(req), who(req), "sso.removed", { type: "workspace", id: ws(req) });
  res.json({ ok: true });
}));

// ── SCIM tokens (the identity provider adds and removes people with one) ─────────────────────────
enterprise.get("/workspace/scim-tokens", requireRole("admin"), ah(async (req, res) => {
  res.json((await db().query("SELECT id, prefix, created_at, last_used_at, revoked_at FROM scim_tokens WHERE workspace_id=$1 ORDER BY created_at DESC", [ws(req)])).rows);
}));

enterprise.post("/workspace/scim-tokens", requireRole("owner"), ah(async (req, res) => {
  companyOnly(req);
  if (!(await db().query("SELECT 1 FROM workspace_domains WHERE workspace_id=$1 AND verified_at IS NOT NULL", [ws(req)])).rows.length) {
    throw new HttpError(400, "Verify your company's email domain first: provisioning only covers verified domains.", "no_verified_domain");
  }
  const token = `orbscim_${randomToken(32)}`;
  const r = await db().query("INSERT INTO scim_tokens(workspace_id, token_hash, prefix, created_by) VALUES ($1,$2,$3,$4) RETURNING id, prefix, created_at", [ws(req), sha256(token), token.slice(0, 14), actor(req)]);
  await audit(ws(req), who(req), "scim_token.created", { type: "scim_token", id: r.rows[0].id });
  res.status(201).json({ ...r.rows[0], token, baseUrl: config.publicUrl ? `${config.publicUrl}/scim/v2` : "/scim/v2" });
}));

enterprise.delete("/workspace/scim-tokens/:id", requireRole("owner"), ah(async (req, res) => {
  const r = await db().query("UPDATE scim_tokens SET revoked_at=now() WHERE id=$1 AND workspace_id=$2 AND revoked_at IS NULL RETURNING id", [idParam(req), ws(req)]);
  if (!r.rows[0]) throw notFound("Token");
  await audit(ws(req), who(req), "scim_token.revoked", { type: "scim_token", id: idParam(req) });
  res.json({ ok: true });
}));

// ── Departments ──────────────────────────────────────────────────────────────────────────────────
/**
 * Department workspaces keep a group's material (Finance, HR, Legal) away from the rest of the company:
 * only the department's members and the company's admins can open one.
 */
enterprise.get("/workspace/departments", ah(async (req, res) => {
  companyOnly(req);
  res.json((await db().query(
    `SELECT w.id, w.name, w.created_at, m.role AS my_role,
       (SELECT count(*)::int FROM workspace_members x WHERE x.workspace_id=w.id) AS members
     FROM workspaces w LEFT JOIN workspace_members m ON m.workspace_id=w.id AND m.user_id=$2
     WHERE w.parent_id=$1 ${["owner", "admin"].includes(req.workspace!.role) ? "" : "AND m.user_id IS NOT NULL"} ORDER BY w.name`,
    [ws(req), actor(req)])).rows);
}));

enterprise.post("/workspace/departments", requireRole("admin"), rateLimit({ windowMs: 60 * 60_000, max: 30, key: "user", name: "dept-create" }), ah(async (req, res) => {
  companyOnly(req);
  const { name } = parse(z.object({ name: z.string().trim().min(1).max(80) }), req.body);
  const id = await db().tx(async (q) => {
    const w = await q.query<{ id: string }>("INSERT INTO workspaces(name, kind, created_by, parent_id) VALUES ($1,'business',$2,$3) RETURNING id", [name, actor(req), ws(req)]);
    await q.query("INSERT INTO workspace_members(workspace_id, user_id, role) VALUES ($1,$2,'owner')", [w.rows[0].id, actor(req)]);
    return w.rows[0].id;
  });
  await audit(ws(req), who(req), "department.created", { type: "workspace", id }, { name });
  await audit(id, who(req), "workspace.created", { type: "workspace", id }, { name, parent: ws(req) });
  res.status(201).json({ id, name, kind: "business", role: "owner", parentId: ws(req) });
}));

/** Add someone from the company to this department directly (no invite link needed: they're already in). */
enterprise.post("/workspace/department-members", requireRole("admin"), ah(async (req, res) => {
  if (!req.workspace!.parentId) throw new HttpError(400, "Only department workspaces add people this way. Use an invite link.", "not_department");
  const b = parse(z.object({ userId: z.string().uuid(), role: z.enum(["admin", "member", "viewer"]) }), req.body);
  const inCompany = (await db().query("SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2", [req.workspace!.parentId, b.userId])).rows.length;
  if (!inCompany) throw new HttpError(400, "That person isn't in the company workspace.", "not_in_company");
  await db().query("INSERT INTO workspace_members(workspace_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT (workspace_id, user_id) DO UPDATE SET role=EXCLUDED.role", [ws(req), b.userId, b.role]);
  await audit(ws(req), who(req), "member.added", { type: "user", id: b.userId }, { role: b.role });
  res.status(201).json({ ok: true });
}));

/** The company's people, for picking who to add to a department. */
enterprise.get("/workspace/company-members", requireRole("admin"), ah(async (req, res) => {
  const company = req.workspace!.parentId ?? ws(req);
  res.json((await db().query(
    `SELECT u.id, u.email, u.display_name, m.role FROM workspace_members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=$1 ORDER BY u.email`, [company])).rows);
}));

// ── Admin overview ───────────────────────────────────────────────────────────────────────────────
enterprise.get("/workspace/overview", requireRole("admin"), ah(async (req, res) => {
  const id = ws(req);
  const one = async (sql: string, p: unknown[] = [id]) => (await db().query<any>(sql, p)).rows[0];
  const people = await one(
    `SELECT count(*)::int AS total,
       count(*) FILTER (WHERE m.role='owner')::int AS owners, count(*) FILTER (WHERE m.role='admin')::int AS admins,
       count(*) FILTER (WHERE m.role='member')::int AS members, count(*) FILTER (WHERE m.role='viewer')::int AS viewers,
       count(*) FILTER (WHERE u.totp_enabled_at IS NOT NULL)::int AS two_factor,
       count(*) FILTER (WHERE u.email_verified_at IS NOT NULL)::int AS verified,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM auth_events e WHERE e.user_id=u.id AND e.event LIKE '%login%' AND e.event NOT LIKE '%fail%' AND e.created_at > now() - interval '30 days'))::int AS active_30d
     FROM workspace_members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=$1`);
  const without2fa = (await db().query<{ email: string; role: string }>(
    "SELECT u.email, m.role FROM workspace_members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=$1 AND u.totp_enabled_at IS NULL ORDER BY (m.role IN ('owner','admin')) DESC, u.email LIMIT 50", [id])).rows;
  const content = await one(
    `SELECT (SELECT count(*)::int FROM documents WHERE workspace_id=$1) AS documents, (SELECT count(*)::int FROM projects WHERE workspace_id=$1) AS projects,
            (SELECT count(*)::int FROM knowledge_nodes WHERE workspace_id=$1) AS items, (SELECT count(*)::int FROM conversations WHERE workspace_id=$1) AS conversations`);
  const domains = (await db().query("SELECT domain, verified_at IS NOT NULL AS verified, auto_join FROM workspace_domains WHERE workspace_id=$1 ORDER BY domain", [id])).rows;
  const sso = await ssoConfig(req.workspace!.parentId ?? id);
  const scim = await one("SELECT count(*)::int AS active FROM scim_tokens WHERE workspace_id=$1 AND revoked_at IS NULL");
  const departments = await one("SELECT count(*)::int AS n FROM workspaces WHERE parent_id=$1");
  const s = (await db().query<{ settings: any }>("SELECT settings FROM workspaces WHERE id=$1", [id])).rows[0]?.settings;
  const ai = await usageSummary(id);
  const recent = (await db().query("SELECT action, actor_label, created_at FROM audit_log WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 10", [id])).rows;
  res.json({
    people, without2fa, content, domains,
    sso: { protocol: sso?.protocol ?? null, enabled: !!sso?.enabled },
    scimTokens: scim.active, departments: departments.n,
    policies: { ...policiesOf(s), effective: req.workspace!.policy },
    ai: { requests: ai.requests, tokens: ai.tokens.input + ai.tokens.output, costUsd: ai.costUsd, since: ai.since },
    recentActivity: recent,
  });
}));

// ── Import / restore ─────────────────────────────────────────────────────────────────────────────
const importUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024, files: 1 } });

/** Restore an Orbital export file into this workspace (adds copies; never changes or removes anything). */
enterprise.post("/import", rateLimit({ windowMs: 60 * 60_000, max: 10, key: "user", name: "import" }), importUpload.single("file"), ah(async (req, res) => {
  if (req.workspace!.kind === "business" && !["owner", "admin"].includes(req.workspace!.role)) throw new HttpError(403, "Only workspace admins can import into a shared workspace.", "forbidden");
  if (!req.file) throw new HttpError(400, "Choose an Orbital export file (.json).", "invalid_upload");
  let data: unknown;
  try { data = JSON.parse(req.file.buffer.toString("utf8")); } catch { throw new HttpError(400, "That file isn't valid JSON. Choose the file Orbital's Export gave you.", "not_an_export"); }
  try {
    const result = await importExport(ws(req), actor(req), data);
    await audit(ws(req), who(req), "workspace.imported", { type: "workspace", id: ws(req) }, { added: result.added });
    res.json(result);
  } catch (e: any) {
    if (e?.message === "not_an_export") throw new HttpError(400, "That isn't an Orbital export. Use Settings → Export to make one.", "not_an_export");
    if (e?.message === "too_large") throw new HttpError(413, "That export has more than 50,000 items. Split it, or ask whoever runs the server to restore it from a database backup.", "too_large");
    throw e;
  }
}));
