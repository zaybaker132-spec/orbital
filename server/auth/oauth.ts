import crypto from "node:crypto";
import express, { Router, type Request, type Response } from "express";
import { db } from "../db/client.js";
import { config } from "../config.js";
import { ah, HttpError } from "../lib/http.js";
import { randomToken, sha256 } from "../lib/crypto.js";
import { authEvent } from "../lib/authEvents.js";
import { rateLimit } from "../lib/rateLimit.js";
import { log } from "../lib/log.js";
import { createPersonalWorkspace } from "./workspace.js";
import { createSession, COOKIE, requireUser } from "./auth.js";
import { assertSsoNotRequired, startSession } from "./identity.js";
import { maySignUp } from "../routes/waitlist.js";

/**
 * Sign in with Google and Sign in with Apple (OpenID Connect, authorization code flow).
 *
 * Hosted web version only: both providers need a fixed public https return address, which the desktop
 * app (a local address that changes) can't give them. A provider is offered only when its keys are set.
 *
 * Safety:
 * - state, nonce and (for Google) a PKCE verifier are made per sign-in, kept server-side for ten minutes,
 *   and tied to the browser that started it with a short-lived cookie. A code someone else obtained
 *   can't be replayed in another person's browser to sign them into the wrong account.
 * - The id_token's signature is checked against the provider's published keys, and its issuer, audience,
 *   expiry and nonce are checked too. Only verified email addresses are accepted.
 * - An email that already has an Orbital account is never joined to a Google/Apple login automatically.
 *   Orbital doesn't confirm email addresses at sign-up, so someone could have registered a person's
 *   address before them. The owner signs in with their password and connects Google/Apple in Settings.
 */

export type ProviderId = "google" | "apple";

interface Provider {
  id: ProviderId;
  label: string;
  authUrl: string;
  tokenUrl: string;
  jwksUrl: string;
  issuers: string[];
  scope: string;
  pkce: boolean;
  clientId: () => string;
  clientSecret: () => string;
  configured: () => boolean;
}

const env = (k: string) => (process.env[k] ?? "").trim();
const appleKey = () => env("APPLE_PRIVATE_KEY").replace(/\\n/g, "\n");

/** Apple's client secret is a short-lived ES256 token signed with the key from the Apple Developer account. */
function appleClientSecret() {
  const now = Math.floor(Date.now() / 1000);
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const input = `${part({ alg: "ES256", kid: env("APPLE_KEY_ID") })}.${part({ iss: env("APPLE_TEAM_ID"), iat: now, exp: now + 300, aud: "https://appleid.apple.com", sub: env("APPLE_CLIENT_ID") })}`;
  const sig = crypto.sign("sha256", Buffer.from(input), { key: appleKey(), dsaEncoding: "ieee-p1363" });
  return `${input}.${sig.toString("base64url")}`;
}

const PROVIDERS: Record<ProviderId, Provider> = {
  google: {
    id: "google", label: "Google",
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    jwksUrl: "https://www.googleapis.com/oauth2/v3/certs",
    issuers: ["https://accounts.google.com", "accounts.google.com"],
    scope: "openid email profile", pkce: true,
    clientId: () => env("GOOGLE_CLIENT_ID"),
    clientSecret: () => env("GOOGLE_CLIENT_SECRET"),
    configured: () => !!(env("GOOGLE_CLIENT_ID") && env("GOOGLE_CLIENT_SECRET")),
  },
  apple: {
    id: "apple", label: "Apple",
    authUrl: "https://appleid.apple.com/auth/authorize",
    tokenUrl: "https://appleid.apple.com/auth/token",
    jwksUrl: "https://appleid.apple.com/auth/keys",
    issuers: ["https://appleid.apple.com"],
    scope: "name email", pkce: false,
    clientId: () => env("APPLE_CLIENT_ID"),
    clientSecret: appleClientSecret,
    configured: () => !!(env("APPLE_CLIENT_ID") && env("APPLE_TEAM_ID") && env("APPLE_KEY_ID") && appleKey()),
  },
};

/** Providers people can use on this server, in display order. */
export function enabledProviders(): ProviderId[] {
  if (config.desktop || !config.publicUrl) return [];
  return (["google", "apple"] as const).filter((p) => PROVIDERS[p].configured());
}

function provider(id: string): Provider {
  if ((id === "google" || id === "apple") && enabledProviders().includes(id)) return PROVIDERS[id];
  throw new HttpError(404, "That sign-in method isn't available here", "oauth_unavailable");
}

const redirectUri = (p: Provider) => `${config.publicUrl}/api/auth/oauth/${p.id}/callback`;

// ── Flow state ──────────────────────────────────────────────────────────────
const FLOW_COOKIE = "orbital_oauth";
const FLOW_TTL_MS = 10 * 60_000;
const REAUTH_WINDOW_MIN = 10;
type Intent = "signin" | "link" | "reauth";

/**
 * Apple returns with a cross-site form POST, which only carries a cookie marked SameSite=None (and that
 * needs https). Google returns with an ordinary link, so Lax works.
 */
function flowCookieOptions(p: Provider) {
  const none = p.id === "apple" && config.cookieSecure;
  return { httpOnly: true, secure: config.cookieSecure, sameSite: none ? ("none" as const) : ("lax" as const), path: "/api/auth/oauth" };
}

/** Only paths inside this app, never another site. */
function safeReturn(v: unknown, fallback: string) {
  const s = typeof v === "string" ? v : "";
  return /^\/(?![/\\])[^\s\\]{0,299}$/.test(s) ? s : fallback;
}

function withParam(path: string, key: string, value: string) {
  return `${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}`;
}

// ── id_token verification ──────────────────────────────────────────────────
const jwksCache = new Map<string, { keys: Map<string, crypto.KeyObject>; at: number }>();

async function fetchJson(url: string, init?: RequestInit): Promise<any> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  const body: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new OAuthError("provider_error", `${url} answered ${r.status}${body?.error ? ` (${body.error})` : ""}`);
  return body;
}

async function signingKey(p: Provider, kid: string) {
  let entry = jwksCache.get(p.jwksUrl);
  // Providers rotate keys; look again when a token names a key we haven't seen (at most once a minute).
  if (!entry || (!entry.keys.has(kid) && Date.now() - entry.at > 60_000)) {
    const body = await fetchJson(p.jwksUrl);
    const keys = new Map<string, crypto.KeyObject>();
    for (const k of Array.isArray(body?.keys) ? body.keys : []) {
      if (k?.kty === "RSA" && typeof k.kid === "string") {
        try { keys.set(k.kid, crypto.createPublicKey({ key: { kty: "RSA", n: k.n, e: k.e }, format: "jwk" })); } catch { /* skip a malformed key */ }
      }
    }
    entry = { keys, at: Date.now() };
    jwksCache.set(p.jwksUrl, entry);
  }
  const key = entry.keys.get(kid);
  if (!key) throw new OAuthError("bad_token", "id_token is signed with an unknown key");
  return key;
}

const decodePart = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

export interface IdClaims { sub: string; email: string; name: string }

async function verifyIdToken(p: Provider, token: string, nonce: string): Promise<IdClaims> {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3) throw new OAuthError("bad_token", "id_token is not a JWT");
  let header: any, claims: any;
  try { header = decodePart(parts[0]); claims = decodePart(parts[1]); } catch { throw new OAuthError("bad_token", "id_token is unreadable"); }
  if (header?.alg !== "RS256" || typeof header.kid !== "string") throw new OAuthError("bad_token", "id_token uses an unexpected algorithm");
  const ok = crypto.verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), await signingKey(p, header.kid), Buffer.from(parts[2], "base64url"));
  if (!ok) throw new OAuthError("bad_token", "id_token signature is invalid");
  const now = Date.now() / 1000;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!p.issuers.includes(claims.iss)) throw new OAuthError("bad_token", "id_token issuer mismatch");
  if (!aud.includes(p.clientId())) throw new OAuthError("bad_token", "id_token audience mismatch");
  if (typeof claims.exp !== "number" || claims.exp < now - 60) throw new OAuthError("bad_token", "id_token expired");
  if (typeof claims.iat === "number" && claims.iat > now + 300) throw new OAuthError("bad_token", "id_token issued in the future");
  if (typeof claims.nonce !== "string" || !safeEqual(claims.nonce, nonce)) throw new OAuthError("bad_token", "id_token nonce mismatch");
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 255) throw new OAuthError("bad_token", "id_token has no subject");
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  const verified = claims.email_verified === true || claims.email_verified === "true";
  if (!email || email.length > 200 || !verified) throw new OAuthError("no_email", "no verified email in id_token");
  return { sub: claims.sub, email, name: typeof claims.name === "string" ? claims.name.slice(0, 80) : "" };
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** A failure that sends the person back to the app with a short code the screen explains. */
class OAuthError extends Error {
  constructor(public code: string, detail: string) { super(detail); }
}

// ── Routes ─────────────────────────────────────────────────────────────────
export const oauthRouter = Router();
const startLimit = rateLimit({ windowMs: 15 * 60_000, max: 30, key: "ip", name: "oauth" });

oauthRouter.get("/:provider/start", startLimit, ah(async (req, res) => {
  const p = provider(req.params.provider);
  const intent: Intent = req.query.intent === "link" ? "link" : req.query.intent === "reauth" ? "reauth" : "signin";
  if (intent !== "signin" && !req.user) throw new HttpError(401, "Sign in first", "unauthenticated");
  const sessionId = req.cookies?.[COOKIE] ? sha256(req.cookies[COOKIE]) : null;
  const token = randomToken(), state = randomToken(), nonce = randomToken(), verifier = randomToken(48);
  await db().query("DELETE FROM oauth_flows WHERE expires_at < now()");
  await db().query(
    `INSERT INTO oauth_flows(id, provider, state, nonce, verifier, intent, user_id, session_id, return_to, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [sha256(token), p.id, state, nonce, verifier, intent, intent === "signin" ? null : req.user!.id, intent === "signin" ? null : sessionId,
      safeReturn(req.query.return, intent === "signin" ? "/" : "/settings"), new Date(Date.now() + FLOW_TTL_MS)],
  );
  res.cookie(FLOW_COOKIE, token, { ...flowCookieOptions(p), maxAge: FLOW_TTL_MS });
  const q = new URLSearchParams({ client_id: p.clientId(), redirect_uri: redirectUri(p), response_type: "code", scope: p.scope, state, nonce });
  if (p.pkce) { q.set("code_challenge", crypto.createHash("sha256").update(verifier).digest("base64url")); q.set("code_challenge_method", "S256"); }
  if (p.id === "google") q.set("prompt", "select_account");
  if (p.id === "apple") q.set("response_mode", "form_post"); // Apple requires a form POST whenever name or email is asked for
  res.redirect(302, `${p.authUrl}?${q}`);
}));

async function callback(req: Request, res: Response) {
  const p = provider(req.params.provider);
  const params: Record<string, unknown> = req.method === "POST" ? (req.body ?? {}) : req.query;
  const token = req.cookies?.[FLOW_COOKIE];
  res.clearCookie(FLOW_COOKIE, flowCookieOptions(p));
  // Single use: the flow is removed whatever happens next.
  const flow = token
    ? (await db().query<{ provider: string; state: string; nonce: string; verifier: string; intent: Intent; user_id: string | null; session_id: string | null; return_to: string }>(
      "DELETE FROM oauth_flows WHERE id=$1 AND expires_at > now() RETURNING provider, state, nonce, verifier, intent, user_id, session_id, return_to", [sha256(token)])).rows[0]
    : undefined;
  const back = flow ? flow.return_to : "/login";
  const fail = (code: string) => res.redirect(303, withParam(flow?.intent === "signin" || !flow ? "/login" : back, "oauth_error", code));
  try {
    if (typeof params.error === "string") return fail(/cancel|denied/.test(params.error) ? "cancelled" : "provider_error");
    if (!flow || flow.provider !== p.id || typeof params.state !== "string" || !safeEqual(params.state, flow.state)) return fail("expired");
    if (typeof params.code !== "string" || !params.code || params.code.length > 2048) return fail("provider_error");

    const form = new URLSearchParams({ grant_type: "authorization_code", code: params.code, redirect_uri: redirectUri(p), client_id: p.clientId(), client_secret: p.clientSecret() });
    if (p.pkce) form.set("code_verifier", flow.verifier);
    const tokens = await fetchJson(p.tokenUrl, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: form });
    const claims = await verifyIdToken(p, tokens?.id_token, flow.nonce);
    if (!claims.name && p.id === "apple") claims.name = appleName(params.user); // Apple sends the name once, on the first sign-in

    const owner = (await db().query<{ user_id: string }>("SELECT user_id FROM oauth_identities WHERE provider=$1 AND subject=$2", [p.id, claims.sub])).rows[0]?.user_id;

    if (flow.intent === "link" || flow.intent === "reauth") {
      const live = flow.user_id && flow.session_id
        ? (await db().query("SELECT 1 FROM sessions WHERE id=$1 AND user_id=$2 AND expires_at > now()", [flow.session_id, flow.user_id])).rows.length > 0
        : false;
      if (!live) return fail("expired");
      if (flow.intent === "reauth") {
        if (owner !== flow.user_id) return fail("wrong_account");
        await db().query("UPDATE sessions SET reauth_at=now() WHERE id=$1", [flow.session_id]);
        await db().query("UPDATE oauth_identities SET last_used_at=now() WHERE provider=$1 AND subject=$2", [p.id, claims.sub]);
        return res.redirect(303, withParam(back, "reauth", p.id));
      }
      if (owner && owner !== flow.user_id) return fail("identity_in_use");
      if (!owner) {
        const has = (await db().query("SELECT 1 FROM oauth_identities WHERE user_id=$1 AND provider=$2", [flow.user_id, p.id])).rows.length > 0;
        if (has) return fail("already_linked");
        await db().query("INSERT INTO oauth_identities(provider, subject, user_id, email, last_used_at) VALUES ($1,$2,$3,$4,now())", [p.id, claims.sub, flow.user_id, claims.email]);
        await authEvent(`oauth_linked_${p.id}`, { req, userId: flow.user_id, email: claims.email });
      }
      return res.redirect(303, withParam(back, "connected", p.id));
    }

    // Signing in.
    if (owner) {
      const ownerEmail = (await db().query<{ email: string }>("SELECT email FROM users WHERE id=$1", [owner])).rows[0]?.email ?? claims.email;
      try { await assertSsoNotRequired(ownerEmail, owner); } catch { return fail("sso_required"); }
      await db().query("UPDATE oauth_identities SET last_used_at=now(), email=$3 WHERE provider=$1 AND subject=$2", [p.id, claims.sub, claims.email]);
      const { twoFactor } = await startSession(req, res, owner);
      await authEvent(twoFactor ? `oauth_login_${p.id}_first_step` : `oauth_login_${p.id}`, { req, userId: owner, email: claims.email });
      return res.redirect(303, twoFactor ? withParam("/login", "twofactor", "1") : back);
    }
    if ((await db().query("SELECT 1 FROM users WHERE email=$1", [claims.email])).rows.length) return fail("account_exists");
    if (!(await maySignUp(claims.email))) return fail("signup_closed");
    try { await assertSsoNotRequired(claims.email, null); } catch { return fail("sso_required"); }
    const userId = await db().tx(async (q) => {
      // "!oauth" can never match a password: this account signs in with Google/Apple until a password is set.
      const r = await q.query<{ id: string }>("INSERT INTO users(email, password_hash, display_name) VALUES ($1,'!oauth',$2) RETURNING id", [claims.email, claims.name]);
      const id = r.rows[0].id;
      await q.query("INSERT INTO user_preferences(user_id) VALUES ($1)", [id]);
      await createPersonalWorkspace(q, id);
      await q.query("INSERT INTO oauth_identities(provider, subject, user_id, email, last_used_at) VALUES ($1,$2,$3,$4,now())", [p.id, claims.sub, id, claims.email]);
      // The provider confirmed this address.
      await q.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [id]);
      return id;
    });
    await createSession(res, userId, req.get("user-agent"));
    await authEvent(`oauth_signup_${p.id}`, { req, userId, email: claims.email });
    return res.redirect(303, back);
  } catch (e) {
    const code = e instanceof OAuthError ? e.code : "provider_error";
    log.warn("oauth sign-in failed", { provider: p.id, code, err: e instanceof Error ? e.message : String(e) });
    return fail(code);
  }
}

function appleName(raw: unknown) {
  try {
    const u = typeof raw === "string" ? JSON.parse(raw) : null;
    return [u?.name?.firstName, u?.name?.lastName].filter((s) => typeof s === "string" && s.trim()).join(" ").slice(0, 80);
  } catch { return ""; }
}

oauthRouter.get("/:provider/callback", ah(callback));
// Apple posts its answer as an HTML form. It can't carry Orbital's request header; the flow cookie and state are the check.
oauthRouter.post("/:provider/callback", express.urlencoded({ extended: false, limit: "16kb" }), ah(callback));

// ── Connected sign-in methods (Settings) ─────────────────────────────────────
oauthRouter.get("/identities", requireUser, ah(async (req, res) => {
  const rows = (await db().query<{ provider: string; email: string; created_at: Date; last_used_at: Date | null }>(
    "SELECT provider, email, created_at, last_used_at FROM oauth_identities WHERE user_id=$1 ORDER BY created_at", [req.user!.id])).rows;
  res.json({ available: enabledProviders(), hasPassword: await hasPassword(req.user!.id), identities: rows.map((r) => ({ provider: r.provider, email: r.email, createdAt: r.created_at, lastUsedAt: r.last_used_at })) });
}));

oauthRouter.delete("/identities/:provider", requireUser, ah(async (req, res) => {
  const id = req.user!.id;
  const rows = (await db().query<{ provider: string }>("SELECT provider FROM oauth_identities WHERE user_id=$1", [id])).rows;
  if (!rows.some((r) => r.provider === req.params.provider)) throw new HttpError(404, "That sign-in method isn't connected", "not_found");
  if (rows.length === 1 && !(await hasPassword(id))) throw new HttpError(409, "Set a password first, so you can still sign in after disconnecting.", "last_method");
  await db().query("DELETE FROM oauth_identities WHERE user_id=$1 AND provider=$2", [id, req.params.provider]);
  await authEvent(`oauth_unlinked_${req.params.provider}`, { req, userId: id });
  res.json({ ok: true });
}));

// ── Helpers for the password and account routes ─────────────────────────────
export async function hasPassword(userId: string) {
  const h = (await db().query<{ password_hash: string }>("SELECT password_hash FROM users WHERE id=$1", [userId])).rows[0]?.password_hash ?? "";
  return h.startsWith("scrypt$");
}

/** True when this session confirmed with Google/Apple in the last few minutes. */
export async function recentlyReauthenticated(req: Request) {
  const token = req.cookies?.[COOKIE];
  if (!token || !req.user) return false;
  return (await db().query("SELECT 1 FROM sessions WHERE id=$1 AND user_id=$2 AND reauth_at > now() - make_interval(mins => $3)", [sha256(token), req.user.id, REAUTH_WINDOW_MIN])).rows.length > 0;
}
