import { test } from "node:test";
import assert from "node:assert/strict";

// Runs in its own process (node --test isolates files), so the environment can be set before config loads.
Object.assign(process.env, {
  NODE_ENV: "production",
  RENDER: "true",
  RENDER_EXTERNAL_URL: "https://orbital-test.onrender.com",
  ANTHROPIC_API_KEY: '  "ANTHROPIC_API_KEY=sk-ant-usr-notarealkey123"\n',
});
delete process.env.ORBITAL_PUBLIC_URL; delete process.env.ORBITAL_TRUST_PROXY; delete process.env.ORBITAL_FORCE_HTTPS;
delete process.env.AI_PROVIDER; delete process.env.ANTHROPIC_AUTH_TOKEN;

const { config } = await import("../config.js");
const { aiStatus } = await import("../ai/provider.js");

test("on Render, the public address, proxy and https settings work without being set by hand", () => {
  assert.equal(config.publicUrl, "https://orbital-test.onrender.com");
  assert.equal(config.trustProxy, "1");
  assert.equal(config.forceHttps, true);
});

test("a pasted key is cleaned, and a wrong kind of key is explained without showing it", () => {
  assert.equal(process.env.ANTHROPIC_API_KEY, "sk-ant-usr-notarealkey123");
  const s = aiStatus();
  assert.equal(s.provider, "anthropic");
  assert.match(s.problem ?? "", /sk-ant-api/);
  assert.doesNotMatch(JSON.stringify(s), /notarealkey/);
});
