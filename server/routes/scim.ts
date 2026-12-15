import express, { Router, type NextFunction, type Request, type Response } from "express";
import { db } from "../db/client.js";
import { config } from "../config.js";
import { sha256 } from "../lib/crypto.js";
import { audit } from "../lib/audit.js";
import { createPersonalWorkspace } from "../auth/workspace.js";
import { domainOf } from "../auth/identity.js";
import { log } from "../lib/log.js";

/**
 * SCIM 2.0 (RFC 7643/7644) user provisioning, mounted at /scim/v2. The company's identity provider
 * (Okta, Microsoft Entra ID, OneLogin, JumpCloud) adds people to the workspace and removes them when they
 * leave. It authenticates with a bearer token an owner made in Team → Security.
 *
 * Limits, on purpose:
 * - Only addresses on the workspace's verified domains can be provisioned.
 * - Deactivating or deleting someone removes them from this workspace and signs them out; it never deletes
 *   their Orbital account or anything in their personal workspace.
 * - Groups aren't supported (roles are managed in Orbital).
 */
export const scim = Router();
const USER = "urn:ietf:params:scim:schemas:core:2.0:User";
const LIST = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
const ERR = "urn:ietf:params:scim:api:messages:2.0:Error";
const PATCH = "urn:ietf:params:scim:api:messages:2.0:PatchOp";

class ScimError extends Error {
  constructor(public status: number, detail: string, public scimType?: string) { super(detail); }
}

declare module "express-serve-static-core" {
  interface Request { scimWorkspace?: string }
}

const hits = new Map<string, number[]>();
scim.use(express.json({ type: ["application/json", "application/scim+json"], limit: "1mb" }));
scim.use(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const m = /^Bearer\s+(\S+)$/i.exec(req.get("authorization") ?? "");
    const t = m ? (await db().query<{ id: string; workspace_id: string }>("SELECT id, workspace_id FROM scim_tokens WHERE token_hash=$1 AND revoked_at IS NULL", [sha256(m[1])])).rows[0] : undefined;
    if (!t) throw new ScimError(401, "Invalid or revoked token");
    // 600 requests a minute per token: plenty for a full sync, not enough to hurt the server.
    const now = Date.now(), arr = (hits.get(t.id) ?? []).filter((x) => x > now - 60_000);
    if (arr.length >= 600) throw new ScimError(429, "Too many requests");
    arr.push(now); hits.set(t.id, arr);
    req.scimWorkspace = t.workspace_id;
    void db().query("UPDATE scim_tokens SET last_used_at=now() WHERE id=$1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')", [t.id]).catch(() => {});
    res.type("application/scim+json");
    next();
  } catch (e) { next(e); }
});
const h = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);
const base = () => `${config.publicUrl}/scim/v2`;
const actorLabel = { id: null, label: "SCIM (identity provider)" };

interface Row { id: string; email: string; display_name: string; created_at: string; external_id: string | null; active: boolean | null; member: boolean; updated_at: string | null }
const SELECT = `SELECT u.id, u.email, u.display_name, u.created_at, s.external_id, s.active, s.updated_at,
  EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id=$1 AND m.user_id=u.id) AS member
  FROM users u LEFT JOIN scim_users s ON s.workspace_id=$1 AND s.user_id=u.id
  WHERE (s.user_id IS NOT NULL OR EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id=$1 AND m.user_id=u.id))
    AND split_part(u.email, '@', 2) IN (SELECT domain FROM workspace_domains WHERE workspace_id=$1 AND verified_at IS NOT NULL)`;

const toScim = (r: Row) => ({
  schemas: [USER], id: r.id, externalId: r.external_id ?? undefined, userName: r.email,
  name: { formatted: r.display_name || r.email }, displayName: r.display_name || r.email,
  emails: [{ value: r.email, type: "work", primary: true }],
  active: r.active === null ? r.member : r.active && r.member,
  meta: { resourceType: "User", created: r.created_at, lastModified: r.updated_at ?? r.created_at, location: `${base()}/Users/${r.id}` },
});

async function find(ws: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ScimError(404, "User not found");
  const r = (await db().query<Row>(`${SELECT} AND u.id=$2`, [ws, id])).rows[0];
  if (!r) throw new ScimError(404, "User not found");
  return r;
}

async function defaultRole(ws: string) {
  return (await db().query<{ default_role: string }>("SELECT default_role FROM workspace_sso WHERE workspace_id=$1", [ws])).rows[0]?.default_role ?? "member";
}

/** Turns someone's access on or off: membership comes and goes; the account stays. */
async function setActive(ws: string, userId: string, active: boolean) {
  if (!active) {
    const lastOwner = (await db().query(
      `SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2 AND role='owner'
       AND (SELECT count(*) FROM workspace_members WHERE workspace_id=$1 AND role='owner') = 1`, [ws, userId])).rows.length;
    if (lastOwner) throw new ScimError(400, "This person is the workspace's only owner. Make someone else an owner in Orbital first.", "mutability");
    await db().tx(async (q) => {
      await q.query("DELETE FROM workspace_members WHERE workspace_id=$1 AND user_id=$2", [ws, userId]);
      // Departments of this company too.
      await q.query("DELETE FROM workspace_members WHERE user_id=$2 AND workspace_id IN (SELECT id FROM workspaces WHERE parent_id=$1)", [ws, userId]);
      await q.query("DELETE FROM sessions WHERE user_id=$1", [userId]);
      await q.query("INSERT INTO scim_users(workspace_id, user_id, active) VALUES ($1,$2,false) ON CONFLICT (workspace_id, user_id) DO UPDATE SET active=false, updated_at=now()", [ws, userId]);
    });
    await audit(ws, actorLabel, "member.deprovisioned", { type: "user", id: userId });
  } else {
    await db().query("INSERT INTO workspace_members(workspace_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [ws, userId, await defaultRole(ws)]);
    await db().query("INSERT INTO scim_users(workspace_id, user_id, active) VALUES ($1,$2,true) ON CONFLICT (workspace_id, user_id) DO UPDATE SET active=true, updated_at=now()", [ws, userId]);
  }
}

const truthy = (v: unknown) => v === true || (typeof v === "string" && v.toLowerCase() === "true");
const emailOf = (b: any) => {
  const raw = [b?.userName, ...(Array.isArray(b?.emails) ? [...b.emails].sort((a: any, c: any) => Number(!!c?.primary) - Number(!!a?.primary)).map((e: any) => e?.value) : [])]
    .find((v) => typeof v === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim()));
  return raw ? String(raw).trim().toLowerCase() : "";
};
const nameOf = (b: any) => String(b?.displayName || b?.name?.formatted || [b?.name?.givenName, b?.name?.familyName].filter(Boolean).join(" ") || "").slice(0, 80);

// ── Discovery ────────────────────────────────────────────────────────────────────────────────────
scim.get("/ServiceProviderConfig", (_req, res) => {
  res.json({
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
    patch: { supported: true }, bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 200 }, changePassword: { supported: false }, sort: { supported: false }, etag: { supported: false },
    authenticationSchemes: [{ type: "oauthbearertoken", name: "Bearer token", description: "A token from Orbital: Team → Security → Provisioning", primary: true }],
  });
});
scim.get("/ResourceTypes", (_req, res) => {
  res.json({ schemas: [LIST], totalResults: 1, Resources: [{ schemas: ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"], id: "User", name: "User", endpoint: "/Users", schema: USER }] });
});
scim.get("/Schemas", (_req, res) => {
  res.json({ schemas: [LIST], totalResults: 1, Resources: [{ id: USER, name: "User", attributes: [
    { name: "userName", type: "string", required: true, uniqueness: "server" }, { name: "displayName", type: "string" },
    { name: "emails", type: "complex", multiValued: true }, { name: "active", type: "boolean" }, { name: "externalId", type: "string" },
  ] }] });
});

// ── Users ────────────────────────────────────────────────────────────────────────────────────────
scim.get("/Users", h(async (req, res) => {
  const ws = req.scimWorkspace!;
  const start = Math.max(1, Number(req.query.startIndex) || 1);
  const count = Math.min(200, Math.max(0, req.query.count === undefined ? 100 : Number(req.query.count) || 0));
  let where = "", params: unknown[] = [ws];
  const filter = typeof req.query.filter === "string" ? req.query.filter.trim() : "";
  if (filter) {
    const m = /^(userName|externalId|emails(?:\.value)?|emails\[type eq "work"\]\.value)\s+eq\s+"([^"]{1,300})"$/i.exec(filter);
    if (!m) throw new ScimError(400, "Only filters like userName eq \"name@company.com\" are supported", "invalidFilter");
    if (/^externalId$/i.test(m[1])) { where = " AND s.external_id=$2"; params = [ws, m[2]]; }
    else { where = " AND u.email=$2"; params = [ws, m[2].toLowerCase()]; }
  }
  const all = (await db().query<Row>(`${SELECT}${where} ORDER BY u.created_at, u.id`, params)).rows;
  res.json({ schemas: [LIST], totalResults: all.length, startIndex: start, itemsPerPage: Math.min(count, Math.max(0, all.length - start + 1)), Resources: all.slice(start - 1, start - 1 + count).map(toScim) });
}));

scim.get("/Users/:id", h(async (req, res) => { res.json(toScim(await find(req.scimWorkspace!, req.params.id as string))); }));

scim.post("/Users", h(async (req, res) => {
  const ws = req.scimWorkspace!;
  const email = emailOf(req.body);
  if (!email || email.length > 200) throw new ScimError(400, "userName must be an email address", "invalidValue");
  const verified = (await db().query("SELECT 1 FROM workspace_domains WHERE workspace_id=$1 AND domain=$2 AND verified_at IS NOT NULL", [ws, domainOf(email)])).rows.length;
  if (!verified) throw new ScimError(400, `${domainOf(email)} isn't one of this workspace's verified domains`, "invalidValue");
  const existing = (await db().query<{ id: string }>("SELECT id FROM users WHERE email=$1", [email])).rows[0];
  if (existing && (await db().query("SELECT 1 FROM scim_users WHERE workspace_id=$1 AND user_id=$2 AND active", [ws, existing.id])).rows.length) {
    throw new ScimError(409, "User already exists", "uniqueness");
  }
  const userId = existing?.id ?? await db().tx(async (q) => {
    const id = (await q.query<{ id: string }>("INSERT INTO users(email, password_hash, display_name, email_verified_at) VALUES ($1,'!sso',$2,now()) RETURNING id", [email, nameOf(req.body)])).rows[0].id;
    await q.query("INSERT INTO user_preferences(user_id) VALUES ($1)", [id]);
    await createPersonalWorkspace(q, id);
    return id;
  });
  const externalId = typeof req.body?.externalId === "string" ? req.body.externalId.slice(0, 300) : null;
  await db().query("INSERT INTO scim_users(workspace_id, user_id, external_id, active) VALUES ($1,$2,$3,true) ON CONFLICT (workspace_id, user_id) DO UPDATE SET external_id=COALESCE($3, scim_users.external_id), active=true, updated_at=now()", [ws, userId, externalId]);
  const active = req.body?.active === undefined ? true : truthy(req.body.active);
  await setActive(ws, userId, active);
  await audit(ws, actorLabel, "member.provisioned", { type: "user", id: userId }, { email, active });
  res.status(201).json(toScim(await find(ws, userId)));
}));

async function applyChanges(ws: string, r: Row, changes: { active?: boolean; externalId?: string | null; name?: string }) {
  if (changes.externalId !== undefined) await db().query("INSERT INTO scim_users(workspace_id, user_id, external_id, active) VALUES ($1,$2,$3,true) ON CONFLICT (workspace_id, user_id) DO UPDATE SET external_id=$3, updated_at=now()", [ws, r.id, changes.externalId]);
  if (changes.name) await db().query("UPDATE users SET display_name=$2 WHERE id=$1 AND (display_name IS NULL OR display_name='' OR password_hash IN ('!sso','!oauth'))", [r.id, changes.name]);
  const isActive = r.active === null ? r.member : r.active && r.member;
  if (changes.active !== undefined && changes.active !== isActive) await setActive(ws, r.id, changes.active);
}

scim.put("/Users/:id", h(async (req, res) => {
  const ws = req.scimWorkspace!;
  const r = await find(ws, req.params.id as string);
  const email = emailOf(req.body);
  if (email && email !== r.email) throw new ScimError(400, "Changing someone's email isn't supported; they change it in Orbital", "mutability");
  await applyChanges(ws, r, {
    active: req.body?.active === undefined ? undefined : truthy(req.body.active),
    externalId: typeof req.body?.externalId === "string" ? req.body.externalId.slice(0, 300) : undefined,
    name: nameOf(req.body) || undefined,
  });
  res.json(toScim(await find(ws, r.id)));
}));

scim.patch("/Users/:id", h(async (req, res) => {
  const ws = req.scimWorkspace!;
  const r = await find(ws, req.params.id as string);
  const ops = Array.isArray(req.body?.Operations) ? req.body.Operations : null;
  if (!ops || (Array.isArray(req.body?.schemas) && !req.body.schemas.includes(PATCH))) throw new ScimError(400, "Expected a PatchOp with Operations", "invalidSyntax");
  const changes: { active?: boolean; externalId?: string | null; name?: string } = {};
  for (const op of ops) {
    const kind = String(op?.op ?? "").toLowerCase();
    if (!["replace", "add", "remove"].includes(kind)) throw new ScimError(400, `Unsupported op ${op?.op}`, "invalidSyntax");
    // Either { path: "active", value: false } or { value: { active: false, ... } }.
    const pairs: [string, unknown][] = op?.path ? [[String(op.path), op.value]] : Object.entries(op?.value ?? {});
    for (const [path, value] of pairs) {
      const p = path.toLowerCase();
      if (p === "active") changes.active = kind === "remove" ? false : truthy(value);
      else if (p === "externalid") changes.externalId = kind === "remove" ? null : String(value ?? "").slice(0, 300);
      else if (p === "displayname" || p === "name.formatted") changes.name = String(value ?? "").slice(0, 80);
      // Other attributes (title, phone numbers, manager…) aren't stored; accepted and ignored.
    }
  }
  await applyChanges(ws, r, changes);
  res.json(toScim(await find(ws, r.id)));
}));

scim.delete("/Users/:id", h(async (req, res) => {
  const ws = req.scimWorkspace!;
  const r = await find(ws, req.params.id as string);
  await setActive(ws, r.id, false);
  await db().query("DELETE FROM scim_users WHERE workspace_id=$1 AND user_id=$2", [ws, r.id]);
  res.status(204).end();
}));

scim.all("/Groups*", (_req, _res, next) => next(new ScimError(501, "Groups aren't supported. Manage roles in Orbital.")));
scim.use((_req, _res, next) => next(new ScimError(404, "Not found")));
scim.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  const e = err instanceof ScimError ? err : err?.type === "entity.parse.failed" ? new ScimError(400, "Invalid JSON", "invalidSyntax") : null;
  if (!e) log.error("scim request failed", { err });
  const status = e?.status ?? 500;
  res.status(status).type("application/scim+json").json({ schemas: [ERR], status: String(status), detail: e?.message ?? "Server error", ...(e?.scimType ? { scimType: e.scimType } : {}) });
});
