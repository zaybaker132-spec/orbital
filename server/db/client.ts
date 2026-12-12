import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";

export interface QueryResult<T> { rows: T[] }
export interface Queryable {
  query<T = any>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}
export interface Database extends Queryable {
  kind: "pglite" | "postgres";
  exec(sql: string): Promise<void>;
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

let instance: Database | null = null;

/** Normalise parameters: arrays of numbers destined for vector columns are passed as pgvector literals by callers. */
function normalize(params: unknown[] = []) {
  return params.map((p) => (p === undefined ? null : p));
}

async function createPglite(): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  fs.mkdirSync(config.dataDir, { recursive: true });
  const dir = path.join(config.dataDir, "pg");
  // DATE (oid 1082) stays a plain YYYY-MM-DD string: calendar dates have no time zone.
  const db = await PGlite.create({ dataDir: dir, extensions: { vector }, parsers: { 1082: (v: string) => v } });
  // PGlite is single-connection: serialise transactions so concurrent requests can't interleave inside one.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => undefined);
    return next;
  };
  return {
    kind: "pglite",
    query: (sql, params) => serial(() => db.query(sql, normalize(params)) as any),
    exec: (sql) => serial(async () => { await db.exec(sql); }),
    tx: (fn) => serial(() => db.transaction((t) => fn({ query: (s, p) => t.query(s, normalize(p)) as any }))),
    close: () => db.close(),
  };
}

/**
 * Hosted Postgres (Supabase, Neon, Render…) requires an encrypted connection. Set DATABASE_SSL_CA to
 * the provider's CA certificate (PEM) to also verify the server; otherwise hosted databases are
 * encrypted without verification, and localhost connects in plain text. DATABASE_SSL=off|require
 * overrides the default.
 */
export function postgresConnection(url: string) {
  const u = new URL(url);
  const local = ["localhost", "127.0.0.1", "::1"].includes(u.hostname) || u.hostname.endsWith(".internal");
  const mode = (process.env.DATABASE_SSL || u.searchParams.get("sslmode") || (local ? "disable" : "require")).toLowerCase();
  // sslmode in the URL would override the settings below (and newer drivers read "require" as "verify"), so it's applied here instead.
  u.searchParams.delete("sslmode");
  const ca = process.env.DATABASE_SSL_CA?.replace(/\\n/g, "\n");
  const ssl = ["disable", "off", "false"].includes(mode) ? false : ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false };
  return { connectionString: u.toString(), ssl };
}

/**
 * Says which database the server is connecting to (host and user, never the password), and turns the
 * usual first-deploy mistakes into a plain-English hint before the raw error.
 */
export function postgresHint(url: string, err: { code?: string; address?: string; message?: string }): string | null {
  let host = "", user = "";
  try { const u = new URL(url); host = u.hostname; user = decodeURIComponent(u.username); } catch { return "DATABASE_URL isn't a valid address. It should start with postgresql://"; }
  const ipv6 = typeof err.address === "string" && err.address.includes(":");
  if (/^db\.[a-z0-9]+\.supabase\.co$/i.test(host) || (err.code === "ENETUNREACH" && ipv6)) {
    return `DATABASE_URL points at ${host}, which is reachable only over IPv6, and this host has no IPv6. `
      + `In Supabase, click Connect, choose "Session pooler", and use that string instead (its host ends in pooler.supabase.com).`;
  }
  if (host.endsWith("pooler.supabase.com") && !user.includes(".")) {
    return `The pooler needs the user "postgres.<project-ref>", not "${user}". Copy the whole Session pooler string from Supabase.`;
  }
  if (err.code === "28P01" || /password authentication failed/i.test(err.message ?? "")) {
    return "The database password in DATABASE_URL is wrong. Reset it in Supabase (letters and numbers only) and paste the new string.";
  }
  if (err.code === "ENOTFOUND") return `The database host "${host}" doesn't exist. Check DATABASE_URL for typos.`;
  return null;
}

async function checkPostgres(pool: { query: (sql: string) => Promise<unknown> }, url: string) {
  let target = "DATABASE_URL";
  try { const u = new URL(url); target = `${u.hostname}:${u.port || 5432} as ${decodeURIComponent(u.username)}`; } catch { /* reported below */ }
  console.error(`Connecting to Postgres at ${target}`);
  try {
    await pool.query("SELECT 1");
  } catch (e: any) {
    const hint = postgresHint(url, e);
    if (hint) console.error(`\nDatabase connection failed. ${hint}\n`);
    throw e;
  }
}

async function createPostgres(): Promise<Database> {
  const pg = (await import("pg")).default;
  pg.types.setTypeParser(1082, (v: string) => v);
  const pool = new pg.Pool({ ...postgresConnection(config.databaseUrl), max: 10 });
  await checkPostgres(pool, config.databaseUrl);
  return {
    kind: "postgres",
    query: (sql, params) => pool.query(sql, normalize(params)) as any,
    exec: async (sql) => { await pool.query(sql); },
    tx: async (fn) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const out = await fn({ query: (s, p) => client.query(s, normalize(p)) as any });
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

export async function getDb(): Promise<Database> {
  if (!instance) instance = config.databaseUrl ? await createPostgres() : await createPglite();
  return instance;
}

/** Convenience accessor once initialised at boot. */
export function db(): Database {
  if (!instance) throw new Error("Database not initialised");
  return instance;
}

export const toVector = (v: number[] | null | undefined) => (v ? `[${v.map((x) => (Number.isFinite(x) ? x.toFixed(6) : "0")).join(",")}]` : null);
