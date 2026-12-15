import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import http, { type Server } from "node:http";
import { SignedXml } from "xml-crypto";
import { startMockAnthropic } from "./mockAnthropic.js";

// Running a company on Orbital: verified domains, joining by domain, company SSO (OIDC and SAML), SCIM,
// policies (2FA, legal hold, retention, AI), departments, the admin overview, import/restore and status.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbital-enterprise-test-"));
let server: Server, idp: Server, mock: Awaited<ReturnType<typeof startMockAnthropic>>;
let base = "", idpUrl = "";

class Browser {
  jar = new Map<string, string>();
  workspace = "";
  static n = 0;
  ip = `10.1.0.${++Browser.n}`;
  async req(method: string, url: string, body?: unknown, extra: Record<string, string> = {}) {
    const isForm = body instanceof URLSearchParams || body instanceof FormData;
    const res = await fetch(base + url, {
      method, redirect: "manual",
      headers: {
        ...(isForm || body === undefined ? {} : { "content-type": "application/json" }), "x-orbital-request": "1", "x-forwarded-for": this.ip,
        cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "),
        ...(this.workspace ? { "x-orbital-workspace": this.workspace } : {}), ...extra,
      },
      body: body === undefined ? undefined : isForm ? (body as any) : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [kv, ...attrs] = c.split(";");
      const i = kv.indexOf("=");
      const k = kv.slice(0, i).trim(), v = kv.slice(i + 1);
      if (!v || attrs.some((a) => /expires=thu, 01 jan 1970/i.test(a))) this.jar.delete(k); else this.jar.set(k, v);
    }
    const text = await res.text();
    let data: any = null;
    try { data = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, data, text, location: res.headers.get("location") ?? "" };
  }
}
const scimReq = async (token: string, method: string, url: string, body?: unknown) => {
  const res = await fetch(base + "/scim/v2" + url, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/scim+json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
};

// ── A fake company identity provider (OIDC) ──────────────────────────────────────────────────────
const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", use: "sig", alg: "RS256" };
/** What the next token response says (set per check). */
let nextIdToken: (nonce: string) => Record<string, unknown> = () => ({});
function signJwt(claims: Record<string, unknown>) {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const input = `${part({ alg: "RS256", kid: "k1", typ: "JWT" })}.${part(claims)}`;
  return `${input}.${crypto.sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url")}`;
}

let ent: typeof import("../routes/enterprise.js");
let dbm: typeof import("../db/client.js");
const owner = new Browser(), member = new Browser(), outsider = new Browser();
let acme = "";

const freePort = () => new Promise<number>((r) => { const s = net.createServer().listen(0, () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });

before(async () => {
  mock = await startMockAnthropic();
  idp = http.createServer((req, res) => {
    const u = new URL(req.url!, idpUrl);
    const json = (o: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o)); };
    if (u.pathname === "/.well-known/openid-configuration") return json({ issuer: idpUrl, authorization_endpoint: `${idpUrl}/authorize`, token_endpoint: `${idpUrl}/token`, jwks_uri: `${idpUrl}/jwks` });
    if (u.pathname === "/jwks") return json({ keys: [jwk] });
    if (u.pathname === "/token" && req.method === "POST") {
      let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => {
        const f = new URLSearchParams(raw);
        if (f.get("client_secret") !== "s3cret" || !f.get("code_verifier")) { res.statusCode = 400; return json({ error: "invalid_client" }); }
        const nonce = f.get("code")!; // the test passes the nonce as the code
        const now = Math.floor(Date.now() / 1000);
        json({ id_token: signJwt({ iss: idpUrl, aud: "orbital-client", sub: "abc", iat: now, exp: now + 300, nonce, ...nextIdToken(nonce) }) });
      });
      return;
    }
    res.statusCode = 404; res.end();
  });
  await new Promise<void>((r) => idp.listen(0, () => r()));
  idpUrl = `http://127.0.0.1:${(idp.address() as net.AddressInfo).port}`;
  const port = await freePort();
  Object.assign(process.env, {
    ORBITAL_DATA_DIR: dir, AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "test-key-not-real", ANTHROPIC_BASE_URL: mock.url,
    RESEARCH_WIKIPEDIA: "false", RESEARCH_OPENALEX: "false", DATABASE_URL: process.env.TEST_DATABASE_URL || "",
    ORBITAL_SECRET_KEY: "a-test-secret-key-that-is-long-enough-123", ORBITAL_PUBLIC_URL: `http://127.0.0.1:${port}`, ORBITAL_SSO_ALLOW_HTTP: "true",
  });
  const { createApp } = await import("../index.js");
  const app = await createApp({ jobs: false } as any);
  await new Promise<void>((r) => { server = app.listen(port, () => r()); });
  base = `http://127.0.0.1:${port}`;
  ent = await import("../routes/enterprise.js");
  dbm = await import("../db/client.js");
  for (const [c, email] of [[owner, "boss@acme.test"], [member, "mia@acme.test"], [outsider, "olly@else.test"]] as const) {
    assert.equal((await c.req("POST", "/api/auth/signup", { email, password: "long enough password" })).status, 201);
  }
  acme = (await owner.req("POST", "/api/workspaces", { name: "Acme" })).data.id;
  owner.workspace = acme;
});

after(async () => {
  ent?.setTxtResolver(null);
  server?.close(); idp?.close(); mock?.close();
  await dbm.db().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("domains: public providers refused, DNS proof required, one workspace per domain", async () => {
  assert.equal((await owner.req("POST", "/api/workspace/domains", { domain: "gmail.com" })).status, 400);
  const personal = new Browser(); personal.jar = owner.jar;
  assert.equal((await personal.req("POST", "/api/workspace/domains", { domain: "acme.test" })).status, 400, "not on a personal workspace");
  const d = await owner.req("POST", "/api/workspace/domains", { domain: "@Acme.test" });
  assert.equal(d.status, 201);
  assert.equal(d.data.domain, "acme.test");
  assert.equal(d.data.record.name, "_orbital-verification.acme.test");
  ent.setTxtResolver(async () => [["something-else"]]);
  assert.equal((await owner.req("POST", `/api/workspace/domains/${d.data.id}/verify`)).data.code, "record_not_found");
  ent.setTxtResolver(async (name) => (name === "_orbital-verification.acme.test" ? [[d.data.record.value.slice(0, 10), d.data.record.value.slice(10)]] : []));
  const v = await owner.req("POST", `/api/workspace/domains/${d.data.id}/verify`);
  assert.equal(v.status, 200);
  assert.equal(v.data.verified, true);
  // Someone else can't claim it now.
  const other = new Browser();
  await other.req("POST", "/api/auth/signup", { email: "rival@rival.test", password: "long enough password" });
  other.workspace = (await other.req("POST", "/api/workspaces", { name: "Rival" })).data.id;
  assert.equal((await other.req("POST", "/api/workspace/domains", { domain: "acme.test" })).status, 409);
});

test("joining by domain: needs a confirmed email and auto-join turned on", async () => {
  assert.deepEqual((await member.req("GET", "/api/workspaces/joinable")).data, { verified: false, workspaces: [] });
  assert.equal((await member.req("POST", `/api/workspaces/${acme}/join`)).status, 403);
  await dbm.db().query("UPDATE users SET email_verified_at=now() WHERE email IN ('mia@acme.test','olly@else.test')");
  assert.equal((await member.req("GET", "/api/workspaces/joinable")).data.workspaces.length, 0, "auto-join is off by default");
  const id = (await owner.req("GET", "/api/workspace/domains")).data[0].id;
  assert.equal((await member.req("PATCH", `/api/workspace/domains/${id}`, { autoJoin: true })).status, 404, "not a member yet: can't see Acme");
  await owner.req("PATCH", `/api/workspace/domains/${id}`, { autoJoin: true, joinRole: "member" });
  assert.equal((await member.req("GET", "/api/workspaces/joinable")).data.workspaces[0].id, acme);
  assert.equal((await outsider.req("POST", `/api/workspaces/${acme}/join`)).status, 404, "other domains can't join");
  const j = await member.req("POST", `/api/workspaces/${acme}/join`);
  assert.equal(j.status, 200);
  assert.equal(j.data.role, "member");
  member.workspace = acme;
  assert.equal((await member.req("GET", "/api/workspace/members")).status, 200);
});

test("company sign-in (OIDC): signs in verified-domain people, refuses other domains, can be required", async () => {
  const cfg = { protocol: "oidc", issuer: idpUrl, clientId: "orbital-client", clientSecret: "s3cret", enabled: true };
  assert.equal((await member.req("PUT", "/api/workspace/sso", cfg)).status, 403, "only owners");
  const put = await owner.req("PUT", "/api/workspace/sso", cfg);
  assert.equal(put.status, 200);
  assert.equal(put.data.hasClientSecret, true);
  assert.ok(!JSON.stringify(put.data).includes("s3cret"), "the secret never comes back");
  assert.equal((await owner.req("PUT", "/api/workspace/sso", { ...cfg, issuer: "http://127.0.0.1:1" })).data.code, "bad_issuer");
  await owner.req("PUT", "/api/workspace/sso", { ...cfg, clientSecret: undefined }); // keeps the stored secret

  const signIn = async (b: Browser, email: string) => {
    const s = await b.req("POST", "/api/auth/sso/start", { email });
    if (s.status !== 200) return s;
    const q = new URL(s.data.url).searchParams;
    assert.equal(q.get("code_challenge_method"), "S256");
    return b.req("GET", `/api/auth/sso/oidc/callback?code=${q.get("nonce")}&state=${q.get("state")}`);
  };
  assert.equal((await new Browser().req("POST", "/api/auth/sso/check", { email: "x@acme.test" })).data.sso, true);
  assert.equal((await new Browser().req("POST", "/api/auth/sso/check", { email: "x@else.test" })).data.sso, false);
  assert.equal((await signIn(new Browser(), "x@else.test")).status, 404);

  // A new person: account created (confirmed), added to Acme with the default role.
  nextIdToken = () => ({ email: "carl@acme.test", name: "Carl" });
  const carl = new Browser();
  const r = await signIn(carl, "carl@acme.test");
  assert.equal(r.status, 303);
  assert.equal(r.location, "/");
  const me = (await carl.req("GET", "/api/auth/me")).data;
  assert.equal(me.user.email, "carl@acme.test");
  assert.equal(me.emailVerified, true);
  assert.ok(me.workspaces.some((w: any) => w.id === acme && w.role === "member"));

  // The identity provider vouching for another domain gets nowhere.
  nextIdToken = () => ({ email: "eve@else.test" });
  const eve = await signIn(new Browser(), "carl@acme.test");
  assert.match(eve.location, /sso_error=domain_not_verified/);
  // A replayed callback (flow used up) fails.
  const b = new Browser();
  const s = await b.req("POST", "/api/auth/sso/start", { email: "carl@acme.test" });
  const q = new URL(s.data.url).searchParams;
  nextIdToken = () => ({ email: "carl@acme.test" });
  assert.equal((await b.req("GET", `/api/auth/sso/oidc/callback?code=${q.get("nonce")}&state=${q.get("state")}`)).status, 303);
  assert.match((await b.req("GET", `/api/auth/sso/oidc/callback?code=${q.get("nonce")}&state=${q.get("state")}`)).location, /sso_error=expired/);
  // A token for another nonce is refused.
  const c = new Browser();
  const s2 = await c.req("POST", "/api/auth/sso/start", { email: "carl@acme.test" });
  assert.match((await c.req("GET", `/api/auth/sso/oidc/callback?code=wrong-nonce&state=${new URL(s2.data.url).searchParams.get("state")}`)).location, /sso_error=bad_token/);

  // Require company sign-in: passwords stop working for acme.test people, except the owner (break-glass).
  assert.equal((await owner.req("PATCH", "/api/workspace/policies", { enforceSso: true })).status, 200);
  const pw = await new Browser().req("POST", "/api/auth/login", { email: "mia@acme.test", password: "long enough password" });
  assert.equal(pw.status, 403);
  assert.equal(pw.data.code, "sso_required");
  assert.equal((await new Browser().req("POST", "/api/auth/login", { email: "boss@acme.test", password: "long enough password" })).status, 200);
  assert.equal((await new Browser().req("POST", "/api/auth/login", { email: "olly@else.test", password: "long enough password" })).status, 200, "other domains unaffected");
  await owner.req("PATCH", "/api/workspace/policies", { enforceSso: false });
});

test("company sign-in (SAML): a signed assertion answering our request signs in; tampering doesn't", async () => {
  const keyFile = path.join(dir, "idp.key"), certFile = path.join(dir, "idp.crt");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", keyFile, "-out", certFile, "-days", "2", "-subj", "/CN=test-idp"], { stdio: "ignore" });
  const cert = fs.readFileSync(certFile, "utf8"), key = fs.readFileSync(keyFile, "utf8");
  const put = await owner.req("PUT", "/api/workspace/sso", { protocol: "saml", idpEntityId: "https://idp.test/entity", idpSsoUrl: "https://idp.test/sso", certificate: cert, enabled: true });
  assert.equal(put.status, 200);
  assert.equal(put.data.protocol, "saml");
  assert.ok(put.data.certificate?.validTo);
  assert.equal((await owner.req("PUT", "/api/workspace/sso", { protocol: "saml", idpSsoUrl: "https://idp.test/sso", certificate: "nope", enabled: true })).data.code, "bad_cert");
  const meta = await new Browser().req("GET", `/api/auth/sso/saml/${acme}/metadata`);
  assert.match(meta.text, /AssertionConsumerService/);

  const respond = (requestId: string, email: string, sign = true) => {
    const now = new Date(), later = new Date(Date.now() + 5 * 60_000);
    const aud = put.data.sp.samlEntityId, acs = put.data.sp.samlAcsUrl;
    const assertion = `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_a${crypto.randomUUID()}" Version="2.0" IssueInstant="${now.toISOString()}"><saml:Issuer>https://idp.test/entity</saml:Issuer><saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${email}</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${requestId}" NotOnOrAfter="${later.toISOString()}" Recipient="${acs}"/></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="${new Date(Date.now() - 60_000).toISOString()}" NotOnOrAfter="${later.toISOString()}"><saml:AudienceRestriction><saml:Audience>${aud}</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="${now.toISOString()}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:Password</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement><saml:AttributeStatement><saml:Attribute Name="displayName"><saml:AttributeValue>Sam Lee</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion>`;
    let signed = assertion;
    if (sign) {
      const sig = new SignedXml({ privateKey: key, canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#", signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256" });
      sig.addReference({ xpath: "//*[local-name(.)='Assertion']", transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"], digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256" });
      sig.computeSignature(assertion, { location: { reference: "//*[local-name(.)='Assertion']/*[local-name(.)='Issuer']", action: "after" } });
      signed = sig.getSignedXml();
    }
    const xml = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="_r${crypto.randomUUID()}" Version="2.0" IssueInstant="${now.toISOString()}" Destination="${acs}" InResponseTo="${requestId}"><saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">https://idp.test/entity</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>${signed}</samlp:Response>`;
    return Buffer.from(xml).toString("base64");
  };
  const begin = async (b: Browser) => {
    const s = await b.req("POST", "/api/auth/sso/start", { email: "sam@acme.test", return: "/workspaces" });
    const u = new URL(s.data.url);
    assert.equal(u.origin + u.pathname, "https://idp.test/sso");
    const reqXml = zlib.inflateRawSync(Buffer.from(u.searchParams.get("SAMLRequest")!, "base64")).toString();
    return { id: /ID="([^"]+)"/.exec(reqXml)![1], relay: u.searchParams.get("RelayState")! };
  };
  const post = (b: Browser, relay: string, resp: string) => b.req("POST", "/api/auth/sso/saml/acs", new URLSearchParams({ SAMLResponse: resp, RelayState: relay }), { "x-orbital-request": "" });

  const sam = new Browser();
  const f1 = await begin(sam);
  const ok = await post(sam, f1.relay, respond(f1.id, "sam@acme.test"));
  assert.equal(ok.status, 303);
  assert.equal(ok.location, "/workspaces");
  assert.equal((await sam.req("GET", "/api/auth/me")).data.user.email, "sam@acme.test");

  const t = new Browser();
  const f2 = await begin(t);
  const tampered = Buffer.from(Buffer.from(respond(f2.id, "sam@acme.test"), "base64").toString().replace("sam@acme.test", "boss@acme.test")).toString("base64");
  assert.match((await post(t, f2.relay, tampered)).location, /sso_error=/, "an edited assertion fails its signature");
  const u = new Browser();
  const f3 = await begin(u);
  assert.match((await post(u, f3.relay, respond(f3.id, "sam@acme.test", false))).location, /sso_error=/, "unsigned assertions are refused");
  const v = new Browser();
  const f4 = await begin(v);
  assert.match((await post(v, f4.relay, respond("_not-our-request", "sam@acme.test"))).location, /sso_error=/, "must answer our request");
  await owner.req("DELETE", "/api/workspace/sso");
});

test("SCIM: provisions verified-domain people, deactivation removes access but never the account", async () => {
  assert.equal((await member.req("POST", "/api/workspace/scim-tokens")).status, 403);
  const t = await owner.req("POST", "/api/workspace/scim-tokens");
  assert.equal(t.status, 201);
  const token: string = t.data.token;
  assert.equal((await scimReq("wrong", "GET", "/Users")).status, 401);
  assert.equal((await scimReq(token, "GET", "/ServiceProviderConfig")).data.patch.supported, true);
  const list = await scimReq(token, "GET", "/Users");
  assert.ok(list.data.Resources.every((u: any) => u.userName.endsWith("@acme.test")), "only verified-domain people are visible");

  assert.equal((await scimReq(token, "POST", "/Users", { schemas: [], userName: "zed@else.test" })).status, 400);
  const dana = await scimReq(token, "POST", "/Users", { schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"], userName: "Dana@acme.test", externalId: "ext-1", name: { givenName: "Dana", familyName: "Ray" }, active: true });
  assert.equal(dana.status, 201);
  assert.equal(dana.data.active, true);
  assert.equal((await scimReq(token, "POST", "/Users", { userName: "dana@acme.test" })).status, 409);
  const found = await scimReq(token, "GET", `/Users?filter=${encodeURIComponent('userName eq "dana@acme.test"')}`);
  assert.equal(found.data.totalResults, 1);
  assert.equal((await scimReq(token, "GET", `/Users?filter=${encodeURIComponent('externalId eq "ext-1"')}`)).data.Resources[0].id, dana.data.id);

  // Mia (joined by domain) is deactivated by the identity provider: out of Acme and signed out.
  const mia = list.data.Resources.find((u: any) => u.userName === "mia@acme.test");
  const off = await scimReq(token, "PATCH", `/Users/${mia.id}`, { schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"], Operations: [{ op: "Replace", value: { active: "False" } }] });
  assert.equal(off.status, 200);
  assert.equal(off.data.active, false);
  assert.equal((await member.req("GET", "/api/workspace/members")).status, 401, "signed out everywhere");
  const back = new Browser();
  assert.equal((await back.req("POST", "/api/auth/login", { email: "mia@acme.test", password: "long enough password" })).status, 200, "the account still exists");
  back.workspace = acme;
  assert.equal((await back.req("GET", "/api/documents")).status, 404, "but Acme is gone for her");
  back.workspace = "";
  assert.equal((await back.req("GET", "/api/workspaces/joinable")).data.workspaces.length, 0, "and she can't rejoin by domain");
  back.workspace = acme;
  await scimReq(token, "PATCH", `/Users/${mia.id}`, { schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"], Operations: [{ op: "replace", path: "active", value: true }] });
  assert.equal((await back.req("GET", "/api/documents")).status, 200, "reactivated");
  member.jar = back.jar;

  const ownerRow = list.data.Resources.find((u: any) => u.userName === "boss@acme.test");
  assert.equal((await scimReq(token, "DELETE", `/Users/${ownerRow.id}`)).status, 400, "the only owner can't be removed");
  assert.equal((await scimReq(token, "DELETE", `/Users/${dana.data.id}`)).status, 204);
  assert.equal((await dbm.db().query("SELECT 1 FROM users WHERE email='dana@acme.test'")).rows.length, 1, "deleting in SCIM never deletes the Orbital account");

  await owner.req("DELETE", `/api/workspace/scim-tokens/${t.data.id}`);
  assert.equal((await scimReq(token, "GET", "/Users")).status, 401, "revoked");
});

test("policies: owner-only legal hold, 2FA needs your own first, department inherits the company's", async () => {
  await owner.req("PATCH", `/api/workspace/members/${(await owner.req("GET", "/api/workspace/members")).data.find((m: any) => m.email === "mia@acme.test").id}`, { role: "admin" });
  assert.equal((await member.req("PATCH", "/api/workspace/policies", { legalHold: true })).status, 403);
  assert.equal((await owner.req("PATCH", "/api/workspace/policies", { require2fa: true })).data.code, "2fa_self_first");
  assert.equal((await owner.req("PATCH", "/api/workspace/policies", { retention: { conversationsDays: 3 } })).status, 400, "at least a week");

  const dept = await owner.req("POST", "/api/workspace/departments", { name: "Finance" });
  assert.equal(dept.status, 201);
  const fin = new Browser(); fin.jar = owner.jar; fin.workspace = dept.data.id;
  const doc = await fin.req("POST", "/api/documents", { title: "Budget", body: "Q3 numbers" });
  assert.equal(doc.status, 201);
  assert.equal((await owner.req("PATCH", "/api/workspace/policies", { legalHold: true })).status, 200);
  assert.equal((await fin.req("DELETE", `/api/documents/${doc.data.id}`)).status, 423, "the company's hold covers its departments");
  await owner.req("PATCH", "/api/workspace/policies", { legalHold: false });
  assert.equal((await fin.req("DELETE", `/api/documents/${doc.data.id}`)).status, 200);
});

test("departments: private to their members and the company's admins", async () => {
  const dept = (await owner.req("GET", "/api/workspace/departments")).data.find((d: any) => d.name === "Finance");
  const carl = new Browser();
  await carl.req("POST", "/api/auth/login", { email: "carl@acme.test", password: "x".repeat(12) }); // SSO-only account: no password
  assert.equal((await new Browser().req("GET", "/api/auth/me")).data.user, null);
  // Mia is now an admin of Acme, so she manages Finance without being in it.
  const asMia = new Browser(); asMia.jar = member.jar; asMia.workspace = dept.id;
  assert.equal((await asMia.req("GET", "/api/documents")).status, 200);
  // An ordinary company member who isn't in Finance can't open it or see it listed.
  const ann = new Browser();
  await ann.req("POST", "/api/auth/signup", { email: "ann@acme.test", password: "long enough password" });
  const annId = (await dbm.db().query<{ id: string }>("SELECT id FROM users WHERE email='ann@acme.test'")).rows[0].id;
  await dbm.db().query("INSERT INTO workspace_members(workspace_id, user_id, role) VALUES ($1,$2,'member')", [acme, annId]);
  ann.workspace = acme;
  assert.equal((await ann.req("GET", "/api/workspace/departments")).data.length, 0);
  ann.workspace = dept.id;
  assert.equal((await ann.req("GET", "/api/documents")).status, 404);
  // Added directly from the company's people.
  assert.equal((await asMia.req("POST", "/api/workspace/department-members", { userId: annId, role: "viewer" })).status, 201);
  assert.equal((await ann.req("GET", "/api/documents")).status, 200);
  const outsiderId = (await dbm.db().query<{ id: string }>("SELECT id FROM users WHERE email='olly@else.test'")).rows[0].id;
  assert.equal((await asMia.req("POST", "/api/workspace/department-members", { userId: outsiderId, role: "member" })).data.code, "not_in_company");
});

test("AI controls: turned off, monthly cap, personal data hidden from the provider", async () => {
  const { getLLM } = await import("../ai/provider.js");
  const { runInContext } = await import("../lib/context.js");
  const llm = (await getLLM())!;
  const ask = (text: string) => runInContext({ requestId: "t", workspaceId: acme }, () => llm.stream({ system: "Be brief.", messages: [{ role: "user", content: text }] }));

  await owner.req("PATCH", "/api/workspace/policies", { ai: { enabled: false } });
  await assert.rejects(ask("hello"), (e: any) => e.name === "AiDisabledError");
  await owner.req("PATCH", "/api/workspace/policies", { ai: { enabled: true, redactPii: true } });
  const before = mock.calls.length;
  await ask("Email jane.doe@example.com or call +1 (415) 555-0134 about card 4111 1111 1111 1111 on 2026-12-15.");
  const sent = JSON.stringify(mock.calls.slice(before).map((c) => c.body.messages));
  assert.ok(!sent.includes("jane.doe@example.com") && !sent.includes("555-0134") && !sent.includes("4111 1111"), "nothing personal reaches the provider");
  assert.ok(sent.includes("[email]") && sent.includes("[phone]") && sent.includes("[card number]") && sent.includes("2026-12-15"), "dates are left alone");

  await dbm.db().query("INSERT INTO ai_usage(workspace_id, feature, provider, model, input_tokens, output_tokens) VALUES ($1,'test','anthropic','mock',5000,0)", [acme]);
  await owner.req("PATCH", "/api/workspace/policies", { ai: { monthlyTokens: 1000, redactPii: false } });
  await assert.rejects(ask("hello"), (e: any) => e.name === "AiBudgetError" && /admins set/.test(e.message));
  await owner.req("PATCH", "/api/workspace/policies", { ai: { monthlyTokens: null } });
  await ask("hello");
});

test("retention: old conversations go, unless the workspace is under legal hold", async () => {
  const { applyWorkspaceRetention } = await import("../lib/housekeeping.js");
  const c = await owner.req("POST", "/api/conversations", { title: "Old chat" });
  assert.equal(c.status, 201);
  await dbm.db().query("UPDATE conversations SET created_at = now() - interval '40 days' WHERE id=$1", [c.data.id]);
  await owner.req("PATCH", "/api/workspace/policies", { retention: { conversationsDays: 30 }, legalHold: true });
  await applyWorkspaceRetention();
  assert.equal((await dbm.db().query("SELECT 1 FROM conversations WHERE id=$1", [c.data.id])).rows.length, 1, "kept under legal hold");
  await owner.req("PATCH", "/api/workspace/policies", { legalHold: false });
  await applyWorkspaceRetention();
  assert.equal((await dbm.db().query("SELECT 1 FROM conversations WHERE id=$1", [c.data.id])).rows.length, 0);
});

test("import/restore: an export comes back as copies with its links intact", async () => {
  const me = new Browser(); me.jar = outsider.jar;
  const p = (await me.req("POST", "/api/projects", { name: "Launch" })).data;
  await me.req("POST", `/api/projects/${p.id}/tasks`, { title: "Write the plan" });
  await me.req("POST", "/api/documents", { title: "Launch notes", body: "We launch in spring.", projectId: p.id });
  const conv = (await me.req("POST", "/api/conversations", { title: "Planning" })).data;
  await dbm.db().query("INSERT INTO messages(conversation_id, workspace_id, role, content) VALUES ($1,$2,'user','When do we launch?')", [conv.id, (await me.req("GET", "/api/auth/me")).data.user.id]);
  const exp = await me.req("GET", "/api/export");
  assert.equal(exp.status, 200);

  const target = new Browser(); target.jar = outsider.jar;
  target.workspace = (await target.req("POST", "/api/workspaces", { name: "Restored" })).data.id;
  const form = new FormData();
  form.append("file", new Blob([JSON.stringify(exp.data)], { type: "application/json" }), "orbital-export.json");
  const imp = await target.req("POST", "/api/import", form);
  assert.equal(imp.status, 200, JSON.stringify(imp.data));
  assert.equal(imp.data.added.projects, 1);
  assert.equal(imp.data.added.documents, 1);
  assert.equal(imp.data.added.messages, 1);
  const projects = (await target.req("GET", "/api/projects")).data;
  const restored = (Array.isArray(projects) ? projects : projects.projects).find((x: any) => x.name === "Launch");
  assert.ok(restored && restored.id !== p.id, "a copy with a new id");
  const docs = (await dbm.db().query<{ project_id: string }>("SELECT project_id FROM documents WHERE workspace_id=$1", [target.workspace])).rows;
  assert.equal(docs[0].project_id, restored.id, "the document still belongs to its project");
  const bad = new FormData();
  bad.append("file", new Blob(["{\"hello\":1}"], { type: "application/json" }), "x.json");
  assert.equal((await target.req("POST", "/api/import", bad)).data.code, "not_an_export");
});

test("admin overview and public status", async () => {
  const o = await owner.req("GET", "/api/workspace/overview");
  assert.equal(o.status, 200);
  assert.ok(o.data.people.total >= 3);
  assert.equal(o.data.departments, 1);
  assert.ok(o.data.domains[0].verified);
  assert.ok(o.data.without2fa.length >= 1);
  const asMember = new Browser(); asMember.jar = (await (async () => { const b = new Browser(); await b.req("POST", "/api/auth/login", { email: "ann@acme.test", password: "long enough password" }); return b; })()).jar;
  asMember.workspace = acme;
  assert.equal((await asMember.req("GET", "/api/workspace/overview")).status, 403);

  const s = await new Browser().req("GET", "/api/public/status");
  assert.equal(s.status, 200);
  assert.equal(s.data.status, "operational");
  assert.deepEqual(s.data.components.map((c: any) => c.id), ["app", "database", "ai", "email"]);

  const { recordError } = await import("../lib/errors.js");
  await recordError({ method: "GET", originalUrl: "/api/documents/3f2504e0-4f89-11d3-9a0c-0305e82c3301?token=secret", res: { getHeader: () => "rid1" } } as any, 500, "server_error", new Error("boom"));
  const row = (await dbm.db().query<{ path: string }>("SELECT path FROM error_log WHERE request_id='rid1'")).rows[0];
  assert.equal(row.path, "/api/documents/:id", "ids and query strings are not kept");
});
