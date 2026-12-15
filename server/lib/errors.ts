import type { Request } from "express";
import { db } from "../db/client.js";
import { redact } from "./log.js";

const IDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b\d{4,}\b|[A-Za-z0-9_-]{32,}/gi;

/** Keeps a server error for the admin error log: the request's shape (no body, no query, ids replaced). */
export async function recordError(req: Request, status: number, code: string, err: unknown) {
  try {
    const path = (req.originalUrl || req.url || "").split("?")[0].replace(IDS, ":id").slice(0, 200);
    const message = redact(err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, 500);
    await db().query("INSERT INTO error_log(request_id, method, path, status, code, message, user_id, workspace_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [
      String(req.res?.getHeader("x-request-id") ?? "") || null, req.method, path, status, code, message, req.user?.id ?? null, req.workspace?.id ?? null,
    ]);
  } catch { /* never fail a response because the error log is unavailable */ }
}
