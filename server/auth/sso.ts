import crypto from "node:crypto";
import express, { Router, type Request, type Response } from "express";
import * as z from "zod/v4";
import { SAML, ValidateInResponseTo, type CacheProvider } from "@node-saml/node-saml";
import { db } from "../db/client.js";
import { config } from "../config.js";
import { ah, HttpError, parse } from "../lib/http.js";
import { decrypt, randomToken, sha256 } from "../lib/crypto.js";
import { authEvent } from "../lib/authEvents.js";
import { rateLimit } from "../lib/rateLimit.js";
import { log } from "../lib/log.js";
import { createPersonalWorkspace } from "./workspace.js";
import { createSession } from "./auth.js";
import { domainOf } from "./identity.js";

/**
 * Company single sign-on: a business workspace connects its identity provider (Okta, Microsoft Entra ID,
 * Google Workspace, OneLogin, JumpCloud…) with OpenID Connect or SAML 2.0.
 *
 * Who it can sign in: only addresses on a domain the workspace has proven it owns (DNS TXT record). The
 * company controls those mailboxes and its identity provider vouches for the person, so an existing
 * Orbital account with that address is signed in, and a new one is created (already confirmed).
 * An identity provider can never sign anyone in on a domain the workspace hasn't verified.
 *
 * Safety: state, nonce and a PKCE verifier per sign-in (OIDC) or a request ID the response must answer
 * (SAML), kept server-side for ten minutes and tied to the browser by a short-lived cookie; ID tokens and
 * SAML assertions have their signatures, issuer, audience and expiry checked.
 */

export const SSO_COOKIE = "orbital_sso";
const FLOW_TTL_MS = 10 * 60_000;
const allowHttp = () => process.env.ORBITAL_SSO_ALLOW_HTTP === "true" && !config.forceHttps;

export const spEntityId = (workspaceId: string) => `${config.publicUrl}/api/auth/sso/saml/${workspaceId}`;
export const samlAcsUrl = () => `${config.publicUrl}/api/auth/sso/saml/acs`;
export const oidcRedirectUri = () => `${config.publicUrl}/api/auth/sso/oidc/callback`;

export class SsoError extends Error {
  constructor(public code: string, detail: string) { super(detail); }
}

// ── OpenID Connect ─────────────────────────────────────────────────────────────────────────────────
export interface OidcMeta { issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string }
const metaCache = new Map<string, { meta: OidcMeta; at: number }>();

function checkUrl(u: unknown, what: string): string {
  let url: URL;
  try { url = new URL(String(u)); } catch { throw new SsoError("bad_config", `${what} isn't a web address`); }
  if (url.protocol !== "https:" && !(allowHttp() && url.protocol === "http:")) throw new SsoError("bad_config", `${what} must use https`);
  return url.toString().replace(/\/$/, "");
}

async function fetchJson(url: string, init?: RequestInit): Promise<any> {
  const r = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(10_000) });
  const body: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new SsoError("provider_error", `${new URL(url).host} answered ${r.status}${body?.error ? ` (${String(body.error).slice(0, 60)})` : ""}`);
  return body;
}

/** Reads the identity provider's published configuration (and checks it names itself correctly). */
export async function discoverOidc(issuer: string): Promise<OidcMeta> {
  const iss = checkUrl(issuer, "The issuer");
  const hit = metaCache.get(iss);
  if (hit && Date.now() - hit.at < 60 * 60_000) return hit.meta;
  const m = await fetchJson(`${iss}/.well-known/openid-configuration`);
  if (typeof m?.issuer !== "string" || m.issuer.replace(/\/$/, "") !== iss) throw new SsoError("bad_config", "The provider's configuration names a different issuer");
  const meta: OidcMeta = {
    issuer: m.issuer,
    authorization_endpoint: checkUrl(m.authorization_endpoint, "authorization_endpoint"),
    token_endpoint: checkUrl(m.token_endpoint, "token_endpoint"),
    jwks_uri: checkUrl(m.jwks_uri, "jwks_uri"),
  };
  metaCache.set(iss, { meta, at: Date.now() });
  return meta;
}

const jwksCache = new Map<string, { keys: Map<string, crypto.KeyObject>; at: number }>();
async function signingKey(jwksUri: string, kid: string) {
  let entry = jwksCache.get(jwksUri);
  if (!entry || (!entry.keys.has(kid) && Date.now() - entry.at > 60_000)) {
    const body = await fetchJson(jwksUri);
    const keys = new Map<string, crypto.KeyObject>();
    for (const k of Array.isArray(body?.keys) ? body.keys : []) {
      if (k?.kty === "RSA" && typeof k.kid === "string" && (!k.use || k.use === "sig")) {
        try { keys.set(k.kid, crypto.createPublicKey({ key: { kty: "RSA", n: k.n, e: k.e }, format: "jwk" })); } catch { /* skip */ }
      }
    }
    entry = { keys, at: Date.now() };
    jwksCache.set(jwksUri, entry);
  }
  const key = entry.keys.get(kid);
  if (!key) throw new SsoError("bad_token", "id_token is signed with an unknown key");
  return key;
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export async function verifyOidcToken(meta: OidcMeta, clientId: string, token: string, nonce: string) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3) throw new SsoError("bad_token", "id_token is not a JWT");
  let header: any, claims: any;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString());
    claims = JSON.parse(Buffer.from(parts[1], "base64url").toString());
  } catch { throw new SsoError("bad_token", "id_token is unreadable"); }
  if (header?.alg !== "RS256" || typeof header.kid !== "string") throw new SsoError("bad_token", "id_token uses an unexpected algorithm");
  const ok = crypto.verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), await signingKey(meta.jwks_uri, header.kid), Buffer.from(parts[2], "base64url"));
  if (!ok) throw new SsoError("bad_token", "id_token signature is invalid");
  const now = Date.now() / 1000;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== meta.issuer) throw new SsoError("bad_token", "id_token issuer mismatch");
  if (!aud.includes(clientId)) throw new SsoError("bad_token", "id_token audience mismatch");
  if (aud.length > 1 && claims.azp !== clientId) throw new SsoError("bad_token", "id_token authorized party mismatch");
  if (typeof claims.exp !== "number" || claims.exp < now - 60) throw new SsoError("bad_token", "id_token expired");
  if (typeof claims.nonce !== "string" || !safeEqual(claims.nonce, nonce)) throw new SsoError("bad_token", "id_token nonce mismatch");
  // Microsoft Entra ID often has no "email" claim; its sign-in name is the address.
  const raw = [claims.email, claims.preferred_username, claims.upn].find((v) => typeof v === "string" && v.includes("@"));
  const email = String(raw ?? "").trim().toLowerCase();
  if (!email || email.length > 200) throw new SsoError("no_email", "no email address in id_token");
  return { email, name: typeof claims.name === "string" ? claims.name.slice(0, 80) : "" };
}

// ── SAML 2.0 ───────────────────────────────────────────────────────────────────────────────────────
/** Outstanding SAML request IDs (shared by every SAML object, so the response can be matched to its request). */
const pending = new Map<string, { value: string; createdAt: number }>();
const samlCache: CacheProvider = {
  async saveAsync(key, value) {
    for (const [k, v] of pending) if (Date.now() - v.createdAt > FLOW_TTL_MS) pending.delete(k);
    if (pending.has(key)) return null;
    const item = { value, createdAt: Date.now() };
    pending.set(key, item);
    return item;
  },
  async getAsync(key) { return pending.get(key)?.value ?? null; },
  async removeAsync(key) {
    if (!key) return null;
    const v = pending.get(key);
    pending.delete(key);
    return v?.value ?? null;
  },
};

export const normalizeCert = (pem: string) => pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");

export function samlFor(workspaceId: string, cfg: { idp_sso_url: string; idp_cert: string; idp_entity_id: string | null }) {
  return new SAML({
    callbackUrl: samlAcsUrl(),
    entryPoint: cfg.idp_sso_url,
    issuer: spEntityId(workspaceId),
    audience: spEntityId(workspaceId),
    idpCert: normalizeCert(cfg.idp_cert),
    idpIssuer: cfg.idp_entity_id || undefined,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: FLOW_TTL_MS,
    cacheProvider: samlCache,
    acceptedClockSkewMs: 60_000,
    identifierFormat: "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress",
    signatureAlgorithm: "sha256",
    digestAlgorithm: "sha256",
  });
}

/** Checks the certificate is a readable X.509 certificate (so setup fails now, not at the first sign-in). */
export function checkCert(pem: string) {
  const b64 = normalizeCert(pem);
  try {
    const c = new crypto.X509Certificate(Buffer.from(b64, "base64"));
    return { validTo: new Date(c.validTo).toISOString(), subject: c.subject };
  } catch { throw new HttpError(400, "That isn't a valid X.509 certificate. Paste the signing certificate from your identity provider.", "bad_cert"); }
}

// ── Signing the person in ──────────────────────────────────────────────────────────────────────────
export async function ssoConfig(workspaceId: string) {
  return (await db().query<{ workspace_id: string; protocol: "oidc" | "saml"; issuer: string | null; client_id: string | null; client_secret: string | null; idp_entity_id: string | null; idp_sso_url: string | null; idp_cert: string | null; enabled: boolean; default_role: "member" | "viewer" }>(
    "SELECT * FROM workspace_sso WHERE workspace_id=$1", [workspaceId])).rows[0];
}

/** The workspace whose single sign-on covers this address (a verified domain with SSO turned on). */
async function workspaceForEmail(email: string) {
  return (await db().query<{ workspace_id: string }>(
    `SELECT d.workspace_id FROM workspace_domains d JOIN workspace_sso s ON s.workspace_id=d.workspace_id AND s.enabled
     WHERE d.domain=$1 AND d.verified_at IS NOT NULL`, [domainOf(email)])).rows[0]?.workspace_id ?? null;
}

/** After the identity provider has vouched for `email`: find or create the account, add it to the workspace, sign in. */
export async function completeSsoSignIn(req: Request, res: Response, workspaceId: string, email: string, name: string) {
  const owns = (await db().query("SELECT 1 FROM workspace_domains WHERE workspace_id=$1 AND domain=$2 AND verified_at IS NOT NULL", [workspaceId, domainOf(email)])).rows.length;
  if (!owns) throw new SsoError("domain_not_verified", `${domainOf(email)} isn't a verified domain of this workspace`);
  const cfg = await ssoConfig(workspaceId);
  if (!cfg?.enabled) throw new SsoError("sso_off", "single sign-on is turned off");
  let userId = (await db().query<{ id: string }>("SELECT id FROM users WHERE email=$1", [email])).rows[0]?.id;
  if (userId) {
    const off = (await db().query("SELECT 1 FROM scim_users WHERE workspace_id=$1 AND user_id=$2 AND NOT active", [workspaceId, userId])).rows.length;
    if (off) throw new SsoError("deactivated", "this person's access was turned off by their company");
  }
  userId = await db().tx(async (q) => {
    let id = userId;
    if (!id) {
      // "!sso" never matches a password: this account signs in through the company until a password is set.
      id = (await q.query<{ id: string }>("INSERT INTO users(email, password_hash, display_name, email_verified_at) VALUES ($1,'!sso',$2,now()) RETURNING id", [email, name])).rows[0].id;
      await q.query("INSERT INTO user_preferences(user_id) VALUES ($1)", [id]);
      await createPersonalWorkspace(q, id);
    } else {
      await q.query("UPDATE users SET email_verified_at=COALESCE(email_verified_at, now()) WHERE id=$1", [id]);
    }
    await q.query("INSERT INTO workspace_members(workspace_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [workspaceId, id, cfg.default_role]);
    return id!;
  });
  await createSession(res, userId, req.get("user-agent"));
  await authEvent("sso_login", { req, userId, email });
}

// ── Routes (mounted at /api/auth/sso) ──────────────────────────────────────────────────────────────
export const ssoRouter = Router();
const startLimit = rateLimit({ windowMs: 15 * 60_000, max: 30, key: "ip", name: "sso" });

function flowCookie() {
  // SAML answers with a cross-site form POST, which only carries a SameSite=None cookie (and that needs https).
  return { httpOnly: true, secure: config.cookieSecure, sameSite: config.cookieSecure ? ("none" as const) : ("lax" as const), path: "/api/auth/sso" };
}
const safeReturn = (v: unknown) => (typeof v === "string" && /^\/(?![/\\])[^\s\\]{0,299}$/.test(v) ? v : "/");
const fail = (res: Response, code: string) => res.redirect(303, `/login?sso_error=${encodeURIComponent(code)}`);

/** Which company sign-in covers an address. Answers the same shape either way. */
ssoRouter.post("/check", startLimit, ah(async (req, res) => {
  const { email } = parse(z.object({ email: z.string().trim().toLowerCase().max(200).pipe(z.email()) }), req.body);
  res.json({ sso: !!(config.publicUrl && (await workspaceForEmail(email))) });
}));

/** Start a company sign-in for an address; answers with the identity provider's address to open. */
ssoRouter.post("/start", startLimit, ah(async (req, res) => {
  const b = parse(z.object({ email: z.string().trim().toLowerCase().max(200).pipe(z.email()), return: z.string().max(300).optional() }), req.body);
  if (!config.publicUrl) throw new HttpError(503, "Company sign-in needs ORBITAL_PUBLIC_URL to be set on the server.", "sso_unavailable");
  const workspaceId = await workspaceForEmail(b.email);
  if (!workspaceId) throw new HttpError(404, "No company sign-in is set up for that email's domain. Sign in with your password instead.", "sso_not_found");
  const cfg = (await ssoConfig(workspaceId))!;
  const token = randomToken(), state = randomToken(), nonce = randomToken(), verifier = randomToken(48);
  await db().query("DELETE FROM sso_flows WHERE expires_at < now()");
  await db().query("INSERT INTO sso_flows(id, workspace_id, state, nonce, verifier, return_to, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [sha256(token), workspaceId, state, nonce, verifier, safeReturn(b.return), new Date(Date.now() + FLOW_TTL_MS)]);
  res.cookie(SSO_COOKIE, token, { ...flowCookie(), maxAge: FLOW_TTL_MS });
  let url: string;
  try {
    if (cfg.protocol === "oidc") {
      const meta = await discoverOidc(cfg.issuer!);
      const q = new URLSearchParams({
        client_id: cfg.client_id!, redirect_uri: oidcRedirectUri(), response_type: "code", scope: "openid email profile", state, nonce,
        code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", login_hint: b.email,
      });
      url = `${meta.authorization_endpoint}?${q}`;
    } else {
      url = await samlFor(workspaceId, { idp_sso_url: cfg.idp_sso_url!, idp_cert: cfg.idp_cert!, idp_entity_id: cfg.idp_entity_id }).getAuthorizeUrlAsync(state, undefined, {});
    }
  } catch (e) {
    log.warn("sso start failed", { workspaceId, err: e instanceof Error ? e.message : String(e) });
    throw new HttpError(502, "Your company's sign-in service didn't answer. Try again, or ask your IT team.", "sso_provider_error");
  }
  res.json({ url });
}));

/** Takes the flow tied to this browser (single use). */
async function takeFlow(req: Request, res: Response) {
  const token = req.cookies?.[SSO_COOKIE];
  res.clearCookie(SSO_COOKIE, flowCookie());
  if (typeof token !== "string") return undefined;
  return (await db().query<{ workspace_id: string; state: string; nonce: string; verifier: string; return_to: string }>(
    "DELETE FROM sso_flows WHERE id=$1 AND expires_at > now() RETURNING workspace_id, state, nonce, verifier, return_to", [sha256(token)])).rows[0];
}

ssoRouter.get("/oidc/callback", ah(async (req, res) => {
  const flow = await takeFlow(req, res);
  try {
    if (typeof req.query.error === "string") return fail(res, /denied|cancel/.test(req.query.error) ? "cancelled" : "provider_error");
    if (!flow || typeof req.query.state !== "string" || !safeEqual(req.query.state, flow.state)) return fail(res, "expired");
    const code = req.query.code;
    if (typeof code !== "string" || !code || code.length > 4096) return fail(res, "provider_error");
    const cfg = await ssoConfig(flow.workspace_id);
    if (!cfg?.enabled || cfg.protocol !== "oidc") return fail(res, "sso_off");
    const meta = await discoverOidc(cfg.issuer!);
    const form = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: oidcRedirectUri(), client_id: cfg.client_id!, client_secret: cfg.client_secret ? decrypt(cfg.client_secret) : "", code_verifier: flow.verifier });
    const tokens = await fetchJson(meta.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: form });
    const who = await verifyOidcToken(meta, cfg.client_id!, tokens?.id_token, flow.nonce);
    await completeSsoSignIn(req, res, flow.workspace_id, who.email, who.name);
    return res.redirect(303, flow.return_to);
  } catch (e) {
    const code = e instanceof SsoError ? e.code : "provider_error";
    log.warn("sso sign-in failed", { protocol: "oidc", code, err: e instanceof Error ? e.message : String(e) });
    await authEvent("sso_failed", { req });
    return fail(res, code);
  }
}));

// The identity provider posts its answer as an HTML form; it can't carry Orbital's request header.
ssoRouter.post("/saml/acs", express.urlencoded({ extended: false, limit: "512kb" }), ah(async (req, res) => {
  const flow = await takeFlow(req, res);
  try {
    if (!flow || typeof req.body?.RelayState !== "string" || !safeEqual(req.body.RelayState, flow.state)) return fail(res, "expired");
    if (typeof req.body?.SAMLResponse !== "string") return fail(res, "provider_error");
    const cfg = await ssoConfig(flow.workspace_id);
    if (!cfg?.enabled || cfg.protocol !== "saml") return fail(res, "sso_off");
    const { profile } = await samlFor(flow.workspace_id, { idp_sso_url: cfg.idp_sso_url!, idp_cert: cfg.idp_cert!, idp_entity_id: cfg.idp_entity_id })
      .validatePostResponseAsync({ SAMLResponse: req.body.SAMLResponse });
    const p: any = profile ?? {};
    const raw = [p.email, p.mail, p["http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress"], p.nameID].find((v) => typeof v === "string" && v.includes("@"));
    const email = String(raw ?? "").trim().toLowerCase();
    if (!email || email.length > 200) throw new SsoError("no_email", "no email address in the SAML assertion");
    const name = [p.displayName, p["http://schemas.microsoft.com/identity/claims/displayname"], [p.firstName ?? p.givenName, p.lastName ?? p.surname].filter(Boolean).join(" ")]
      .find((v) => typeof v === "string" && v.trim()) ?? "";
    await completeSsoSignIn(req, res, flow.workspace_id, email, String(name).slice(0, 80));
    return res.redirect(303, flow.return_to);
  } catch (e) {
    const code = e instanceof SsoError ? e.code : "provider_error";
    log.warn("sso sign-in failed", { protocol: "saml", code, err: e instanceof Error ? e.message : String(e) });
    await authEvent("sso_failed", { req });
    return fail(res, code);
  }
}));

/** Service-provider metadata to paste into the identity provider (public). */
ssoRouter.get("/saml/:workspaceId/metadata", ah(async (req, res) => {
  const id = String(req.params.workspaceId);
  if (!/^[0-9a-f-]{36}$/i.test(id) || !config.publicUrl) throw new HttpError(404, "Not found", "not_found");
  const xml = `<?xml version="1.0"?>
<EntityDescriptor xmlns="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${spEntityId(id)}">
  <SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</NameIDFormat>
    <AssertionConsumerService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${samlAcsUrl()}" index="1"/>
  </SPSSODescriptor>
</EntityDescriptor>`;
  res.type("application/samlmetadata+xml").send(xml);
}));
