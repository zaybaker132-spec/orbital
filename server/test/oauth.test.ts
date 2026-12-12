import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";

// Sign in with Google / Apple against fake providers: real signatures, real PKCE, no network.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbital-oauth-test-"));
const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const ec = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
Object.assign(process.env, {
  ORBITAL_DATA_DIR: dir, AI_PROVIDER: "none", DATABASE_URL: process.env.TEST_DATABASE_URL || "", RESEARCH_WIKIPEDIA: "false", RESEARCH_OPENALEX: "false",
  ORBITAL_PUBLIC_URL: "https://orbital.test", ORBITAL_ALLOW_SIGNUP: "true",
  GOOGLE_CLIENT_ID: "google-client", GOOGLE_CLIENT_SECRET: "google-secret",
  APPLE_CLIENT_ID: "test.orbital.web", APPLE_TEAM_ID: "TEAM123456", APPLE_KEY_ID: "KEY1234567",
  APPLE_PRIVATE_KEY: (ec.privateKey.export({ type: "pkcs8", format: "pem" }) as string).replace(/\n/g, "\\n"),
});

// ── Fake providers ───────────────────────────────────────────────────────────
type Who = { sub: string; email: string; verified?: boolean | string; name?: string; nonce?: string; aud?: string; badSig?: boolean };
let next: Who | null = null;
let lastNonce = "", lastChallenge = "";
const tokenRequests: URLSearchParams[] = [];
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
function idToken(iss: string, aud: string, w: Who) {
  const now = Math.floor(Date.now() / 1000);
  const input = `${b64({ alg: "RS256", kid: "k1" })}.${b64({ iss, aud: w.aud ?? aud, sub: w.sub, email: w.email, email_verified: w.verified ?? true, name: w.name, nonce: w.nonce ?? lastNonce, iat: now, exp: now + 600 })}`;
  const sig = crypto.sign("RSA-SHA256", Buffer.from(input), rsa.privateKey).toString("base64url");
  return `${input}.${w.badSig ? sig.slice(0, -4) + "AAAA" : sig}`;
}
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  if (url === "https://www.googleapis.com/oauth2/v3/certs" || url === "https://appleid.apple.com/auth/keys") {
    return json({ keys: [{ ...rsa.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] });
  }
  if (url === "https://oauth2.googleapis.com/token" || url === "https://appleid.apple.com/auth/token") {
    const form = new URLSearchParams(String(init?.body));
    tokenRequests.push(form);
    if (url.includes("google")) {
      if (form.get("client_secret") !== "google-secret") return json({ error: "invalid_client" }, 401);
      const challenge = crypto.createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      if (challenge !== lastChallenge) return json({ error: "invalid_grant" }, 400);
    } else {
      // Apple's client secret must be an ES256 token from the team's key.
      const [h, p, s] = (form.get("client_secret") ?? "").split(".");
      const ok = crypto.verify("sha256", Buffer.from(`${h}.${p}`), { key: ec.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s ?? "", "base64url"));
      const claims = JSON.parse(Buffer.from(p, "base64url").toString());
      if (!ok || claims.iss !== "TEAM123456" || claims.sub !== "test.orbital.web" || claims.aud !== "https://appleid.apple.com") return json({ error: "invalid_client" }, 401);
    }
    if (!next || form.get("code") !== "good-code") return json({ error: "invalid_grant" }, 400);
    const w = next; next = null;
    return json({ access_token: "x", id_token: url.includes("google") ? idToken("https://accounts.google.com", "google-client", w) : idToken("https://appleid.apple.com", "test.orbital.web", w) });
  }
  return realFetch(input, init);
}) as typeof fetch;

// ── Test browser ─────────────────────────────────────────────────────────────
let server: Server;
let base = "";
class Browser {
  jar = new Map<string, string>();
  get cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  keep(res: Response) {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";"); const i = pair.indexOf("=");
      const k = pair.slice(0, i), v = pair.slice(i + 1);
      if (!v || /expires=Thu, 01 Jan 1970/i.test(c)) this.jar.delete(k); else this.jar.set(k, v);
    }
  }
  async req(method: string, url: string, body?: unknown, headers: Record<string, string> = { "content-type": "application/json", "x-orbital-request": "1" }) {
    const res = await fetch(base + url, { method, redirect: "manual", headers: { ...headers, cookie: this.cookie }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    this.keep(res);
    const text = await res.text();
    let data: any = text; try { data = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, data, location: res.headers.get("location") ?? "" };
  }
  /** Leave for the provider; returns the provider URL's parameters. */
  async start(provider: string, query = "") {
    const r = await this.req("GET", `/api/auth/oauth/${provider}/start${query}`);
    assert.equal(r.status, 302, JSON.stringify(r.data));
    const u = new URL(r.location);
    lastNonce = u.searchParams.get("nonce") ?? "";
    lastChallenge = u.searchParams.get("code_challenge") ?? "";
    return u;
  }
  /** Come back from the provider having signed in as `who`. */
  async back(provider: string, state: string, who: Who | null, extra: Record<string, string> = {}) {
    next = who;
    if (provider === "apple") {
      const form = new URLSearchParams({ code: "good-code", state, ...extra }).toString();
      return this.req("POST", `/api/auth/oauth/apple/callback`, form, { "content-type": "application/x-www-form-urlencoded" }); // no Orbital header: a plain form POST
    }
    return this.req("GET", `/api/auth/oauth/google/callback?${new URLSearchParams({ code: "good-code", state, ...extra })}`);
  }
  async signIn(provider: string, who: Who, extra?: Record<string, string>) {
    const u = await this.start(provider);
    return this.back(provider, u.searchParams.get("state")!, who, extra);
  }
}

before(async () => {
  const { createApp } = await import("../index.js");
  const app = await createApp();
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
});
after(async () => {
  globalThis.fetch = realFetch;
  server?.close();
  const { db } = await import("../db/client.js");
  await db().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the sign-in screen offers configured providers", async () => {
  const me = await new Browser().req("GET", "/api/auth/me");
  assert.deepEqual(me.data.oauth, ["google", "apple"]);
});

test("Google: start sends state, nonce and PKCE; a new person gets an account and stays signed in", async () => {
  const b = new Browser();
  const u = await b.start("google");
  assert.equal(u.origin + u.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(u.searchParams.get("redirect_uri"), "https://orbital.test/api/auth/oauth/google/callback");
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("client_id"), "google-client");
  assert.ok(b.jar.has("orbital_oauth"), "the browser that started holds the flow cookie");
  const r = await b.back("google", u.searchParams.get("state")!, { sub: "g-100", email: "Grace@Example.test", name: "Grace Hopper" });
  assert.equal(r.status, 303);
  assert.equal(r.location, "/");
  assert.ok(!b.jar.has("orbital_oauth"), "flow cookie cleared");
  const me = await b.req("GET", "/api/auth/me");
  assert.equal(me.data.user.email, "grace@example.test");
  assert.equal(me.data.user.displayName, "Grace Hopper");
  assert.equal(me.data.hasPassword, false);
  assert.ok(me.data.workspaces.length >= 1, "personal workspace made");
  assert.equal(tokenRequests.at(-1)!.get("redirect_uri"), "https://orbital.test/api/auth/oauth/google/callback");

  const again = new Browser();
  assert.equal((await again.signIn("google", { sub: "g-100", email: "grace@example.test" })).location, "/");
  assert.equal((await again.req("GET", "/api/auth/me")).data.user.id, me.data.user.id, "same person, same account");

  const pw = await again.req("POST", "/api/auth/login", { email: "grace@example.test", password: "!oauth!oauth" });
  assert.equal(pw.status, 401, "no password works on an account made with Google");
});

test("forged or replayed returns are refused", async () => {
  const b = new Browser();
  const u = await b.start("google");
  const state = u.searchParams.get("state")!;
  const wrong = await b.back("google", "not-the-state", { sub: "g-200", email: "eve@example.test" });
  assert.equal(wrong.location, "/login?oauth_error=expired");
  const replay = await b.back("google", state, { sub: "g-200", email: "eve@example.test" });
  assert.equal(replay.location, "/login?oauth_error=expired", "a flow is used once, even after a failure");

  // A code obtained in one browser can't be finished in another (login CSRF).
  const attacker = new Browser(), victim = new Browser();
  const au = await attacker.start("google");
  const r = await victim.back("google", au.searchParams.get("state")!, { sub: "g-201", email: "mallory@example.test" });
  assert.equal(r.location, "/login?oauth_error=expired");
  assert.equal((await victim.req("GET", "/api/auth/me")).data.user, null);

  assert.equal((await new Browser().signIn("google", { sub: "g-202", email: "x@example.test", badSig: true })).location, "/login?oauth_error=bad_token");
  assert.equal((await new Browser().signIn("google", { sub: "g-203", email: "x@example.test", nonce: "other" })).location, "/login?oauth_error=bad_token");
  assert.equal((await new Browser().signIn("google", { sub: "g-204", email: "x@example.test", aud: "someone-else" })).location, "/login?oauth_error=bad_token");
  assert.equal((await new Browser().signIn("google", { sub: "g-205", email: "x@example.test", verified: false })).location, "/login?oauth_error=no_email");
  const cancelled = new Browser(); const cu = await cancelled.start("google");
  assert.equal((await cancelled.back("google", cu.searchParams.get("state")!, null, { error: "access_denied" })).location, "/login?oauth_error=cancelled");
  assert.equal((await new Browser().start("google", "?return=//evil.test/x")).searchParams.get("state") !== null, true);
});

test("an existing email isn't taken over; its owner connects Google from Settings", async () => {
  const owner = new Browser();
  assert.equal((await owner.req("POST", "/api/auth/signup", { email: "ada@example.test", password: "long enough password" })).status, 201);
  const ownerId = (await owner.req("GET", "/api/auth/me")).data.user.id;

  const stranger = new Browser();
  assert.equal((await stranger.signIn("google", { sub: "g-300", email: "ada@example.test" })).location, "/login?oauth_error=account_exists");
  assert.equal((await stranger.req("GET", "/api/auth/me")).data.user, null);

  assert.equal((await new Browser().req("GET", "/api/auth/oauth/google/start?intent=link")).status, 401, "linking needs a signed-in person");
  const u = await owner.start("google", "?intent=link&return=/settings");
  const linked = await owner.back("google", u.searchParams.get("state")!, { sub: "g-300", email: "ada@example.test" });
  assert.equal(linked.location, "/settings?connected=google");
  const ids = await owner.req("GET", "/api/auth/oauth/identities");
  assert.equal(ids.data.hasPassword, true);
  assert.deepEqual(ids.data.identities.map((i: any) => i.provider), ["google"]);

  const viaGoogle = new Browser();
  assert.equal((await viaGoogle.signIn("google", { sub: "g-300", email: "ada@example.test" })).location, "/");
  assert.equal((await viaGoogle.req("GET", "/api/auth/me")).data.user.id, ownerId);

  // Someone else can't attach that Google account to theirs.
  const other = new Browser();
  await other.req("POST", "/api/auth/signup", { email: "bob@example.test", password: "long enough password" });
  const ou = await other.start("google", "?intent=link");
  assert.equal((await other.back("google", ou.searchParams.get("state")!, { sub: "g-300", email: "ada@example.test" })).location, "/settings?oauth_error=identity_in_use");

  // With a password, disconnecting is fine.
  assert.equal((await owner.req("DELETE", "/api/auth/oauth/identities/google")).status, 200);
  assert.equal((await new Browser().signIn("google", { sub: "g-300", email: "ada@example.test" })).location, "/login?oauth_error=account_exists");
});

test("Apple: a cross-site form POST without Orbital's header completes, with the name Apple sends once", async () => {
  const b = new Browser();
  const u = await b.start("apple");
  assert.equal(u.origin + u.pathname, "https://appleid.apple.com/auth/authorize");
  assert.equal(u.searchParams.get("response_mode"), "form_post");
  assert.equal(u.searchParams.get("scope"), "name email");
  const r = await b.back("apple", u.searchParams.get("state")!, { sub: "a-1.xyz", email: "abc123@privaterelay.appleid.com", verified: "true" }, { user: JSON.stringify({ name: { firstName: "Ada", lastName: "Lovelace" } }) });
  assert.equal(r.status, 303);
  assert.equal(r.location, "/");
  const me = await b.req("GET", "/api/auth/me");
  assert.equal(me.data.user.email, "abc123@privaterelay.appleid.com");
  assert.equal(me.data.user.displayName, "Ada Lovelace");
  // Other POSTs still need the header.
  assert.equal((await b.req("POST", "/api/auth/logout", {}, { "content-type": "application/json" })).status, 403);
});

test("without a password: setting one or deleting the account needs a fresh confirmation", async () => {
  const b = new Browser();
  await b.signIn("google", { sub: "g-400", email: "lin@example.test", name: "Lin" });
  assert.equal((await b.req("DELETE", "/api/auth/oauth/identities/google")).status, 409, "can't remove the only way in");
  const set = await b.req("POST", "/api/auth/password", { next: "a brand new password" });
  assert.equal(set.status, 401);
  assert.equal(set.data.code, "reauth_required");
  assert.equal((await b.req("POST", "/api/account/delete", { confirm: "DELETE" })).status, 401);

  // Confirming with a different Google account doesn't count.
  const wrong = await b.start("google", "?intent=reauth&return=/settings");
  assert.equal((await b.back("google", wrong.searchParams.get("state")!, { sub: "g-999", email: "zz@example.test" })).location, "/settings?oauth_error=wrong_account");

  const ru = await b.start("google", "?intent=reauth&return=/settings");
  assert.equal((await b.back("google", ru.searchParams.get("state")!, { sub: "g-400", email: "lin@example.test" })).location, "/settings?reauth=google");
  assert.equal((await b.req("POST", "/api/auth/password", { next: "a brand new password" })).status, 200);
  assert.equal((await new Browser().req("POST", "/api/auth/login", { email: "lin@example.test", password: "a brand new password" })).status, 200);
  assert.equal((await b.req("DELETE", "/api/auth/oauth/identities/google")).status, 200, "now there's a password to fall back on");
});

test("account made with Apple can be deleted after confirming", async () => {
  const b = new Browser();
  await b.signIn("apple", { sub: "a-2", email: "del@example.test" });
  const ru = await b.start("apple", "?intent=reauth");
  await b.back("apple", ru.searchParams.get("state")!, { sub: "a-2", email: "del@example.test" });
  assert.equal((await b.req("POST", "/api/account/delete", { confirm: "DELETE" })).status, 200);
  assert.equal((await b.req("GET", "/api/auth/me")).data.user, null);
  const { db } = await import("../db/client.js");
  assert.equal((await db().query("SELECT 1 FROM oauth_identities WHERE subject='a-2'")).rows.length, 0, "identity removed with the account");
});

test("closed sign-up and the desktop app", async () => {
  const { config } = await import("../config.js");
  (config as any).allowSignup = false;
  try {
    assert.equal((await new Browser().signIn("google", { sub: "g-500", email: "late@example.test" })).location, "/login?oauth_error=signup_closed");
  } finally { (config as any).allowSignup = true; }
  (config as any).desktop = true;
  try {
    assert.deepEqual((await new Browser().req("GET", "/api/auth/me")).data.oauth, []);
    assert.equal((await new Browser().req("GET", "/api/auth/oauth/google/start")).status, 404);
  } finally { (config as any).desktop = false; }
});
