import { db } from "../db/client.js";
import { log } from "./log.js";

/**
 * Data retention. Removes only operational records that have expired or served their purpose; never
 * user content. Runs shortly after start and then every 6 hours.
 *
 *   expired sessions ................ when they expire
 *   used/expired password resets .... after 1 day
 *   finished background jobs ........ after 14 days (failed jobs: 60 days, for diagnosis)
 *   email delivery log .............. after 180 days
 *   security events (auth_events) ... after 365 days
 *   AI usage records ................ after 400 days (13 months of cost history)
 *   server error log ................ after 30 days
 *
 * Plus each team workspace's own rule, if its admins set one (Team → Policies): conversations older than
 * N days are deleted. Never while the workspace (or its company) is under legal hold.
 */
export const RETENTION = [
  { what: "sessions", sql: "DELETE FROM sessions WHERE expires_at < now()" },
  { what: "password_resets", sql: "DELETE FROM password_resets WHERE expires_at < now() - interval '1 day' OR used_at < now() - interval '1 day'" },
  { what: "jobs (done)", sql: "DELETE FROM jobs WHERE status='done' AND updated_at < now() - interval '14 days'" },
  { what: "jobs (failed)", sql: "DELETE FROM jobs WHERE status='failed' AND updated_at < now() - interval '60 days'" },
  { what: "email_log", sql: "DELETE FROM email_log WHERE created_at < now() - interval '180 days'" },
  { what: "auth_events", sql: "DELETE FROM auth_events WHERE created_at < now() - interval '365 days'" },
  { what: "ai_usage", sql: "DELETE FROM ai_usage WHERE created_at < now() - interval '400 days'" },
  { what: "error_log", sql: "DELETE FROM error_log WHERE created_at < now() - interval '30 days'" },
  { what: "sso_flows", sql: "DELETE FROM sso_flows WHERE expires_at < now()" },
  { what: "email_verifications", sql: "DELETE FROM email_verifications WHERE expires_at < now()" },
  { what: "media (unfinished uploads)", sql: "DELETE FROM media WHERE status='uploading' AND created_at < now() - interval '1 day'" },
];

export async function runHousekeeping() {
  const removed: Record<string, number> = {};
  for (const r of RETENTION) {
    try {
      const res = await db().query(`${r.sql} RETURNING 1`);
      if (res.rows.length) removed[r.what] = res.rows.length;
    } catch (e) {
      log.warn("housekeeping step failed", { what: r.what, err: e });
    }
  }
  try {
    const n = await applyWorkspaceRetention();
    if (n) removed["conversations (workspace retention)"] = n;
  } catch (e) {
    log.warn("housekeeping step failed", { what: "workspace retention", err: e });
  }
  if (Object.keys(removed).length) log.info("housekeeping", { removed });
  return removed;
}

let timer: NodeJS.Timeout | null = null;
export function startHousekeeping() {
  setTimeout(() => void runHousekeeping(), 60_000).unref();
  timer = setInterval(() => void runHousekeeping(), 6 * 60 * 60_000);
  timer.unref();
}

/** Deletes conversations past each workspace's retention period (skipping workspaces under legal hold). */
export async function applyWorkspaceRetention() {
  const rules = (await db().query<{ id: string; days: number }>(
    `SELECT w.id, (w.settings->'retention'->>'conversationsDays')::int AS days
     FROM workspaces w LEFT JOIN workspaces p ON p.id=w.parent_id
     WHERE w.settings->'retention'->>'conversationsDays' IS NOT NULL
       AND COALESCE((w.settings->>'legalHold')::boolean, false) = false
       AND COALESCE((p.settings->>'legalHold')::boolean, false) = false`)).rows;
  let removed = 0;
  for (const r of rules) {
    if (!(r.days >= 7)) continue;
    const res = await db().query("DELETE FROM conversations WHERE workspace_id=$1 AND created_at < now() - make_interval(days => $2) RETURNING 1", [r.id, r.days]);
    removed += res.rows.length;
  }
  return removed;
}
