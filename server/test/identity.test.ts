import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";

// Account security: two-factor sign-in, recovery codes, email confirmation, and workspace security policies.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbital-identity-test-"));
let server: Server;
let base = "";

/** A browser: keeps every cookie the server sets (the sign-in cookie and the two-factor ticket). */
class Browser {
  jar = new Map<string, string>();
  workspace = "";
  static n = 0;
  /** Each browser comes from its own address, so per-address rate limits don't spill between checks. */
  ip = `10.0.0.${++Browser.n}`;
  async req(method: string, url: string, body?: unknown) {
    const res = await fetch(base + url, {
      method,
      headers: {
        "content-type": "application/json", "x-orbital-request": "1", "x-forwarded-for": this.ip,
        cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "),
        ...(this.workspace ? { "x-orbital-workspace": this.workspace } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [kv, ...attrs] = c.split(";");
      const i = kv.indexOf("=");
      const k = kv.slice(0, i).trim(), v = kv.slice(i + 1);
      const expired = !v || attrs.some((a) => /expires=thu, 01 jan 1970/i.test(a.trim()) || /max-age=0\b/i.test(a.trim()));
      if (expired) this.jar.delete(k); else this.jar.set(k, v);
    }
    const text = await res.text();
    let data: any = null;
    try { data = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, data };
  }
}

let id: typeof import("../auth/identity.js");
let dbm: typeof import("../db/client.js");
const step = () => Math.floor(Date.now() / 30_000);

before(async () => {
  Object.assign(process.env, {
    ORBITAL_DATA_DIR: dir, AI_PROVIDER: "none", DATABASE_URL: process.env.TEST_DATABASE_URL || "",
    ORBITAL_SECRET_KEY: "a-test-secret-key-that-is-long-enough-123",
  });
  const { createApp } = await import("../index.js");
  const app = await createApp();
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
  id = await import("../auth/identity.js");
  dbm = await import("../db/client.js");
});

after(async () => {
  server?.close();
  await dbm.db().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("totp: matches the RFC 6238 test vector", () => {
  // RFC 6238 appendix B, SHA-1, T = 59s → 94287082 (8 digits); the 6-digit code is the last six.
  const secret = id.base32(Buffer.from("12345678901234567890"));
  assert.equal(id.totpAt(secret, 1), "287082");
  assert.equal(id.fromBase32(secret).toString(), "12345678901234567890");
});

test("two-factor: setup, sign-in needs the code, codes can't be replayed, recovery codes work once, reset still asks", async () => {
  const b = new Browser();
  assert.equal((await b.req("POST", "/api/auth/signup", { email: "two@factor.test", password: "long enough password" })).status, 201);
  assert.equal((await b.req("POST", "/api/auth/2fa/setup", { password: "wrong password!" })).status, 401, "setup asks for the password");
  const setup = await b.req("POST", "/api/auth/2fa/setup", { password: "long enough password" });
  assert.equal(setup.status, 200);
  assert.match(setup.data.uri, /^otpauth:\/\/totp\//);
  const secret: string = setup.data.secret;
  assert.equal((await b.req("POST", "/api/auth/2fa/enable", { code: "000000" === id.totpAt(secret, step()) ? "111111" : "000000" })).status, 400);
  const en = await b.req("POST", "/api/auth/2fa/enable", { code: id.totpAt(secret, step()) });
  assert.equal(en.status, 200);
  assert.equal(en.data.recoveryCodes.length, 10);
  assert.equal((await b.req("GET", "/api/auth/me")).data.twoFactor, true);

  // Sign in again: the password alone gives no session.
  const c = new Browser();
  const login = await c.req("POST", "/api/auth/login", { email: "two@factor.test", password: "long enough password" });
  assert.equal(login.status, 200);
  assert.equal(login.data.twoFactor, true);
  assert.equal((await c.req("GET", "/api/auth/me")).data.user, null, "no session before the second step");
  assert.equal((await c.req("POST", "/api/auth/login/2fa", { code: "12345x" })).status, 401);
  // The enabling code's step is used up, so the next step's code (allowed for clock drift) signs in.
  const next = id.totpAt(secret, step() + 1);
  assert.equal((await c.req("POST", "/api/auth/login/2fa", { code: next })).status, 200);
  assert.equal((await c.req("GET", "/api/auth/me")).data.user.email, "two@factor.test");

  // The same code can't be used again, even from another browser.
  const d = new Browser();
  await d.req("POST", "/api/auth/login", { email: "two@factor.test", password: "long enough password" });
  assert.equal((await d.req("POST", "/api/auth/login/2fa", { code: next })).status, 401, "a used code is refused");
  const rc = en.data.recoveryCodes[0];
  const viaRecovery = await d.req("POST", "/api/auth/login/2fa", { code: rc });
  assert.equal(viaRecovery.status, 200);
  assert.equal(viaRecovery.data.recoveryCodesLeft, 9);

  // A recovery code works once.
  const e = new Browser();
  await e.req("POST", "/api/auth/login", { email: "two@factor.test", password: "long enough password" });
  assert.equal((await e.req("POST", "/api/auth/login/2fa", { code: rc })).status, 401);

  // A second step needs a first: no ticket, no sign-in.
  assert.equal((await new Browser().req("POST", "/api/auth/login/2fa", { code: en.data.recoveryCodes[1] })).status, 401);

  // A password reset proves the email, not the phone.
  const uid = (await dbm.db().query<{ id: string }>("SELECT id FROM users WHERE email='two@factor.test'")).rows[0].id;
  const { createResetLink } = await import("../routes/core.js");
  const token = (await createResetLink(uid, "http://x")).split("token=")[1];
  const f = new Browser();
  const reset = await f.req("POST", "/api/auth/password/reset", { token, password: "a brand new password" });
  assert.equal(reset.status, 200);
  assert.equal(reset.data.twoFactor, true);
  assert.equal((await f.req("GET", "/api/auth/me")).data.user, null, "the reset alone doesn't sign in");

  assert.equal((await c.req("GET", "/api/auth/me")).data.user, null, "the reset signed out every device");
  assert.equal((await f.req("POST", "/api/auth/login/2fa", { code: en.data.recoveryCodes[2] })).status, 200);

  // Turning it off needs both the password and a code.
  assert.equal((await f.req("POST", "/api/auth/2fa/disable", { code: en.data.recoveryCodes[3], password: "long enough password" })).status, 401, "old password no longer works");
  assert.equal((await f.req("POST", "/api/auth/2fa/disable", { code: en.data.recoveryCodes[3], password: "a brand new password" })).status, 200);
  assert.equal((await f.req("GET", "/api/auth/me")).data.twoFactor, false);
});

test("email confirmation: a link only confirms the address it was sent to", async () => {
  const b = new Browser();
  await b.req("POST", "/api/auth/signup", { email: "confirm@me.test", password: "long enough password" });
  assert.equal((await b.req("GET", "/api/auth/me")).data.emailVerified, false);
  // Without an email service the server says so instead of pretending.
  assert.equal((await b.req("POST", "/api/auth/verify-email/send")).status, 503);

  const uid = (await dbm.db().query<{ id: string }>("SELECT id FROM users WHERE email='confirm@me.test'")).rows[0].id;
  const { sha256 } = await import("../lib/crypto.js");
  const ins = (token: string, email: string) => dbm.db().query("INSERT INTO email_verifications(token_hash, user_id, email, expires_at) VALUES ($1,$2,$3,$4)", [sha256(token), uid, email, new Date(Date.now() + 3600_000)]);
  await ins("stale-token-for-an-old-address-xxxxxxxx", "old@me.test");
  assert.equal((await b.req("POST", "/api/auth/verify-email", { token: "stale-token-for-an-old-address-xxxxxxxx" })).status, 400);
  await ins("good-token-for-the-current-address-xxxxx", "confirm@me.test");
  assert.equal((await b.req("POST", "/api/auth/verify-email", { token: "good-token-for-the-current-address-xxxxx" })).status, 200);
  assert.equal((await b.req("GET", "/api/auth/me")).data.emailVerified, true);
  assert.equal((await b.req("POST", "/api/auth/verify-email", { token: "good-token-for-the-current-address-xxxxx" })).status, 400, "single use");
});

test("workspace policies: required two-factor and legal hold are enforced by the server", async () => {
  const o = new Browser();
  await o.req("POST", "/api/auth/signup", { email: "boss@policy.test", password: "long enough password" });
  const ws = (await o.req("POST", "/api/workspaces", { name: "Policy Co" })).data.id;
  o.workspace = ws;
  const doc = await o.req("POST", "/api/projects", { name: "Keep me" });
  assert.equal(doc.status, 201);

  await dbm.db().query("UPDATE workspaces SET settings = settings || '{\"legalHold\":true}'::jsonb WHERE id=$1", [ws]);
  assert.equal((await o.req("DELETE", `/api/projects/${doc.data.id}`)).status, 423, "nothing can be deleted under legal hold");
  assert.equal((await o.req("GET", "/api/projects")).status, 200, "reading still works");
  await dbm.db().query("UPDATE workspaces SET settings = settings - 'legalHold' WHERE id=$1", [ws]);

  await dbm.db().query("UPDATE workspaces SET settings = settings || '{\"require2fa\":true}'::jsonb WHERE id=$1", [ws]);
  const r = await o.req("GET", "/api/projects");
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "2fa_required");
  assert.equal((await o.req("GET", "/api/workspaces")).status, 200, "the chooser still opens, so people can switch away");
  o.workspace = "";
  assert.equal((await o.req("GET", "/api/projects")).status, 200, "their personal workspace isn't affected");
});
