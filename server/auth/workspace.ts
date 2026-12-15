import type { RequestHandler } from "express";
import { db, type Queryable } from "../db/client.js";
import { HttpError } from "../lib/http.js";
import { annotateContext } from "../lib/context.js";

/** GET endpoints a browser loads without custom headers (EventSource, <img>) may name the workspace in the query. */
const QUERY_WORKSPACE_PATHS = /^\/(events|export|documents\/[^/]+\/file)$/;

export type Role = "owner" | "admin" | "member" | "viewer";
const RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };
export const atLeast = (role: Role, min: Role) => RANK[role] >= RANK[min];

/** Every account gets a private personal workspace whose id equals the user id. */
export async function createPersonalWorkspace(q: Queryable, userId: string) {
  await q.query("INSERT INTO workspaces(id, name, kind, created_by) VALUES ($1,'Personal','personal',$1) ON CONFLICT DO NOTHING", [userId]);
  await q.query("INSERT INTO workspace_members(workspace_id, user_id, role) VALUES ($1,$1,'owner') ON CONFLICT DO NOTHING", [userId]);
}

/** Company-wide rules: a department workspace follows its company's rules as well as its own. */
export interface Policy { require2fa: boolean; legalHold: boolean; enforceSso: boolean }
const policyOf = (own: any, parent: any): Policy => ({
  require2fa: !!(own?.require2fa || parent?.require2fa),
  legalHold: !!(own?.legalHold || parent?.legalHold),
  enforceSso: !!(own?.enforceSso || parent?.enforceSso),
});

/**
 * Your role in a workspace. Owners and admins of a company workspace manage its department workspaces
 * as admins even when they aren't members of them.
 */
export async function membership(userId: string, workspaceId: string) {
  const r = (await db().query<{ id: string; name: string; kind: "personal" | "business"; role: Role | null; parent_role: Role | null; parent_id: string | null; settings: any; parent_settings: any }>(
    `SELECT w.id, w.name, w.kind, w.parent_id, w.settings, p.settings AS parent_settings, m.role, pm.role AS parent_role
     FROM workspaces w
     LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = $2
     LEFT JOIN workspaces p ON p.id = w.parent_id
     LEFT JOIN workspace_members pm ON pm.workspace_id = w.parent_id AND pm.user_id = $2
     WHERE w.id = $1`,
    [workspaceId, userId],
  )).rows[0];
  if (!r) return undefined;
  const role: Role | null = r.role ?? (r.parent_role && atLeast(r.parent_role, "admin") ? "admin" : null);
  if (!role) return undefined;
  return { id: r.id, name: r.name, kind: r.kind, role, parentId: r.parent_id, policy: policyOf(r.settings, r.parent_settings) };
}

/** Under legal hold, managing people and access is still allowed; deleting content isn't. */
const HOLD_OK = /^\/(workspace\/(members|invites|tokens|domains|scim-tokens)\/[^/]+|workspace\/sso|recent\/[^/]+|bookmarks\/[^/]+|nudges\/[^/]+)$/;

/** Paths a person may still use in a workspace that requires two-factor before they've turned it on. */
const NO_2FA_OK = /^\/(workspaces|workspace|events)$/;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Viewers can read everything in a workspace and ask Orbital questions (their conversations are private),
 * but cannot change shared knowledge. These are the only writes they may make.
 */
const VIEWER_WRITES = [
  /^\/conversations(\/[^/]+)?$/,
  /^\/conversations\/[^/]+\/messages$/,
  /^\/feedback$/,
  /^\/preferences$/,
  /^\/invites\/accept$/,
  /^\/workspaces$/,
  /^\/(reminders|focus)(\/[^/]+(\/end)?)?$/, // personal: reminders and focus sessions
  /^\/nudges\/dismiss$/,
  /^\/(recent|bookmarks)(\/[^/]+)?$/, // personal: recently viewed and favorites
  /^\/voice\/transcribe$/,
  /^\/docs\/[^/]+\/(awareness|sync)$/, // viewers see live edits and show their cursor; sync only reads for them
  /^\/meetings(\/[^/]+(\/(signal|state|chat|lock|remove|end))?)?$/, // meetings are personal, not workspace knowledge
];

/** Resolve the active workspace from the X-Orbital-Workspace header (default: personal) and check membership. */
export const resolveWorkspace: RequestHandler = async (req, _res, next) => {
  try {
    if (!req.user) return next(new HttpError(401, "Not authenticated", "unauthenticated"));
    // EventSource can't set headers, so the live event stream passes the workspace as a query parameter.
    const requested = req.get("x-orbital-workspace") ?? (QUERY_WORKSPACE_PATHS.test(req.path) && typeof req.query.workspace === "string" ? req.query.workspace : undefined);
    const id = requested && UUID_RE.test(requested) ? requested : req.user.id;
    const m = await membership(req.user.id, id);
    if (!m) return next(new HttpError(404, "Workspace not found", "workspace_not_found"));
    req.workspace = m;
    annotateContext({ workspaceId: m.id });
    // With company sign-in required, the identity provider is responsible for the second factor.
    if (m.policy.require2fa && !m.policy.enforceSso && !NO_2FA_OK.test(req.path) && !(await db().query("SELECT 1 FROM users WHERE id=$1 AND totp_enabled_at IS NOT NULL", [req.user.id])).rows.length) {
      return next(new HttpError(403, `${m.name} requires two-factor sign-in. Turn it on in Settings → Security to continue.`, "2fa_required"));
    }
    // Legal hold: nothing in the workspace can be deleted until the hold is lifted.
    if (m.policy.legalHold && req.method === "DELETE" && !HOLD_OK.test(req.path)) {
      return next(new HttpError(423, `${m.name} is under legal hold, so nothing in it can be deleted.`, "legal_hold"));
    }
    if (m.role === "viewer" && !["GET", "HEAD", "OPTIONS"].includes(req.method) && !VIEWER_WRITES.some((r) => r.test(req.path))) {
      return next(new HttpError(403, "Viewers can read and ask questions, but not change workspace knowledge.", "forbidden"));
    }
    next();
  } catch (e) {
    next(e);
  }
};

export const requireRole = (min: Role): RequestHandler => (req, _res, next) => {
  if (!req.workspace || !atLeast(req.workspace.role, min)) return next(new HttpError(403, `This requires the ${min} role in this workspace.`, "forbidden"));
  next();
};
