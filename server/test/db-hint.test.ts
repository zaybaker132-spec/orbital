import { test } from "node:test";
import assert from "node:assert/strict";
import { postgresHint } from "../db/client.js";

// The first-deploy database mistakes get a plain-English hint; the hint never repeats the password.
test("direct Supabase host (IPv6 only) points to the Session pooler", () => {
  const h = postgresHint("postgresql://postgres:secretpw@db.abcd1234.supabase.co:5432/postgres", { code: "ENETUNREACH", address: "2600:1f14::1" });
  assert.match(h!, /Session pooler/);
  assert.doesNotMatch(h!, /secretpw/);
});
test("any IPv6 ENETUNREACH gets the same hint", () => {
  assert.match(postgresHint("postgresql://u:p@example.com/db", { code: "ENETUNREACH", address: "2600::1" })!, /Session pooler/);
});
test("pooler with a bare user asks for postgres.<project-ref>", () => {
  assert.match(postgresHint("postgresql://postgres:pw@aws-0-us-west-2.pooler.supabase.com:5432/postgres", { code: "XX000" })!, /postgres\.<project-ref>/);
});
test("wrong password", () => {
  assert.match(postgresHint("postgresql://postgres.abcd:pw@aws-0-us-west-2.pooler.supabase.com:5432/postgres", { code: "28P01" })!, /password/);
});
test("a correct pooler string with an unrelated error gets no hint", () => {
  assert.equal(postgresHint("postgresql://postgres.abcd:pw@aws-0-us-west-2.pooler.supabase.com:5432/postgres", { code: "ECONNRESET" }), null);
});
test("not a URL", () => {
  assert.match(postgresHint("[YOUR-DATABASE-PASSWORD]", {})!, /postgresql:\/\//);
});
