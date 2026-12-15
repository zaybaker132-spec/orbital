import crypto from "node:crypto";
import { db, type Queryable } from "../db/client.js";
import { enqueue } from "../lib/jobs.js";
import { createMemory, type MemoryInput } from "./memory.js";

/**
 * Restores an Orbital export (GET /api/export) into a workspace. Everything is added as a copy with new
 * ids, and links between items (a task's project, a document's folder, a message's conversation) are
 * kept. Nothing already in the workspace is changed or removed, so importing the same file twice gives
 * two copies.
 *
 * Restored: folders, projects, milestones, tasks, documents (re-indexed for search), memories,
 * conversations and their messages (as the person importing). Not restored: the knowledge graph (it's
 * rebuilt from the documents and memories), research runs, reminders and preferences.
 */

type Row = Record<string, unknown>;
const MAX_ROWS = 50_000;

/** Column names and types of a table, read from the database (so the import follows the live schema). */
async function columnsOf(q: Queryable, table: string) {
  const r = await q.query<{ column_name: string; data_type: string; is_generated: string; column_default: string | null }>(
    "SELECT column_name, data_type, is_generated, column_default FROM information_schema.columns WHERE table_schema = current_schema() AND table_name=$1", [table]);
  return new Map(r.rows.filter((c) => c.is_generated !== "ALWAYS" && !/tsvector/.test(c.data_type)).map((c) => [c.column_name, c.data_type]));
}

export interface ImportResult { added: Record<string, number>; skipped: Record<string, number>; documentsQueued: number }

export async function importExport(workspaceId: string, userId: string, data: any): Promise<ImportResult> {
  if (!data || typeof data !== "object" || typeof data.exportedAt !== "string") throw new Error("not_an_export");
  const total = ["folders", "projects", "milestones", "tasks", "documents", "memories", "conversations", "messages"]
    .reduce((n, k) => n + (Array.isArray(data[k]) ? data[k].length : 0), 0);
  if (total > MAX_ROWS) throw new Error("too_large");

  const ids = new Map<string, string>(); // old id → new id (ids are uuids, unique across tables)
  const added: Record<string, number> = {}, skipped: Record<string, number> = {};
  const map = (v: unknown) => (typeof v === "string" ? ids.get(v) ?? null : null);
  const bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
  const newDocs: { id: string; title: string }[] = [];

  /** Inserts rows of one table; `refs` are columns pointing at items imported earlier (mapped or nulled). */
  async function copy(q: Queryable, table: string, rows: Row[], opts: { refs?: string[]; required?: string[]; set?: Row; drop?: string[] } = {}) {
    const cols = await columnsOf(q, table);
    for (const raw of rows) {
      if (!raw || typeof raw !== "object" || typeof raw.id !== "string") { bump(skipped, table); continue; }
      const row: Row = { ...raw };
      for (const d of ["workspace_id", "user_id", "created_by", "embedding", "embedding_model", ...(opts.drop ?? [])]) delete row[d];
      for (const r of opts.refs ?? []) if (r in row) row[r] = map(row[r]);
      if ((opts.required ?? []).some((r) => !row[r])) { bump(skipped, table); continue; }
      const newId = crypto.randomUUID();
      ids.set(raw.id, newId);
      Object.assign(row, { id: newId, ...(cols.has("workspace_id") ? { workspace_id: workspaceId } : {}), ...(opts.set ?? {}) });
      const keys = Object.keys(row).filter((k) => cols.has(k));
      const values = keys.map((k) => {
        const v = row[k], type = cols.get(k)!;
        if (v !== null && typeof v === "object" && (type === "jsonb" || type === "json")) return JSON.stringify(v);
        return v;
      });
      await q.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, values);
      bump(added, table);
      if (table === "documents") newDocs.push({ id: newId, title: String(row.title ?? "") });
    }
  }

  const arr = (k: string): Row[] => (Array.isArray(data[k]) ? data[k] : []);
  // Folders reference their parent folder: put parents first.
  const folders = arr("folders");
  const byId = new Map(folders.map((f) => [f.id, f]));
  const depth = (f: Row, seen = new Set<unknown>()): number => (f.parent_id && byId.has(f.parent_id as string) && !seen.has(f.id) ? 1 + depth(byId.get(f.parent_id as string)!, seen.add(f.id)) : 0);
  folders.sort((a, b) => depth(a) - depth(b));

  await db().tx(async (q) => {
    await copy(q, "folders", folders, { refs: ["parent_id"] });
    await copy(q, "projects", arr("projects"));
    await copy(q, "milestones", arr("milestones"), { refs: ["project_id"], required: ["project_id"] });
    await copy(q, "tasks", arr("tasks"), { refs: ["project_id", "milestone_id"] });
    await copy(q, "documents", arr("documents"), { refs: ["folder_id", "project_id"] });
    await copy(q, "conversations", arr("conversations"), { refs: ["project_id"], set: { created_by: userId } });
    await copy(q, "messages", arr("messages"), { refs: ["conversation_id"], required: ["conversation_id"], set: { user_id: userId } });
  });

  // Memories go through the usual path: duplicates are merged and each one is indexed.
  for (const m of arr("memories")) {
    if (typeof m?.content !== "string" || !m.content.trim() || m.status === "rejected") { bump(skipped, "memories"); continue; }
    const r = await createMemory(workspaceId, {
      content: m.content, category: (m.category as MemoryInput["category"]) ?? "fact", confidence: Number(m.confidence) || 1, importance: Number(m.importance) || 0.5,
      status: m.status === "pending" ? "pending" : "active", origin: "user", reason: "Restored from an export",
    });
    bump(r.duplicate ? skipped : added, "memories");
  }
  for (const d of newDocs) await enqueue(workspaceId, "document.index", { documentId: d.id, _label: d.title });
  return { added, skipped, documentsQueued: newDocs.length };
}
