import { db } from "../db/client.js";

/**
 * Link up: the items in a workspace's graph that have no confirmed connection yet, each with the
 * best candidates to connect it to. Candidates are, in order, the connections Orbital already
 * suggested for the item, then its nearest neighbours by meaning (computed here, not stored), so
 * every item gets something to decide on even when no suggestion passed the usual bar.
 * Nothing is written until the person accepts ("Link") or dismisses ("Not related") a candidate.
 */

export type Candidate = {
  nodeId: string; title: string; kind: string;
  relation: string; rationale: string; confidence: number;
  /** Present when this is an existing suggested connection; accept/dismiss it by id. */
  edgeId?: string;
};
export type UnlinkedItem = { id: string; kind: string; title: string; summary: string; created_at: string; candidates: Candidate[] };

const NEAREST_FLOOR = 0.12;
const PER_ITEM = 3;

const NO_CONFIRMED = `NOT EXISTS (SELECT 1 FROM knowledge_edges e WHERE e.workspace_id = n.workspace_id AND e.status = 'confirmed' AND (e.source_id = n.id OR e.target_id = n.id))`;

export async function countUnlinked(workspaceId: string): Promise<number> {
  const r = await db().query<{ n: number }>(`SELECT count(*)::int AS n FROM knowledge_nodes n WHERE n.workspace_id=$1 AND ${NO_CONFIRMED}`, [workspaceId]);
  return r.rows[0].n;
}

export async function listUnlinked(workspaceId: string, limit = 24): Promise<{ total: number; items: UnlinkedItem[] }> {
  const total = await countUnlinked(workspaceId);
  // Items with a pending suggestion first (quickest wins), then the newest.
  const nodes = await db().query<{ id: string; kind: string; title: string; summary: string; created_at: string; has_embedding: boolean }>(
    `SELECT n.id, n.kind, n.title, left(n.summary, 360) AS summary, n.created_at, (n.embedding IS NOT NULL) AS has_embedding
     FROM knowledge_nodes n
     WHERE n.workspace_id=$1 AND ${NO_CONFIRMED}
     ORDER BY EXISTS (SELECT 1 FROM knowledge_edges s WHERE s.workspace_id=$1 AND s.status='suggested' AND (s.source_id=n.id OR s.target_id=n.id)) DESC,
              n.created_at DESC
     LIMIT $2`,
    [workspaceId, limit],
  );
  const items: UnlinkedItem[] = [];
  for (const n of nodes.rows) {
    const suggested = await db().query<{ edge_id: string; node_id: string; title: string; kind: string; relation: string; rationale: string; confidence: number }>(
      `SELECT e.id AS edge_id, o.id AS node_id, o.title, o.kind, e.relation, e.rationale, e.confidence
       FROM knowledge_edges e JOIN knowledge_nodes o ON o.id = CASE WHEN e.source_id=$2 THEN e.target_id ELSE e.source_id END
       WHERE e.workspace_id=$1 AND e.status='suggested' AND (e.source_id=$2 OR e.target_id=$2)
       ORDER BY e.confidence DESC LIMIT ${PER_ITEM}`,
      [workspaceId, n.id],
    );
    const candidates: Candidate[] = suggested.rows.map((s) => ({
      nodeId: s.node_id, title: s.title, kind: s.kind, relation: s.relation, rationale: s.rationale, confidence: Number(s.confidence), edgeId: s.edge_id,
    }));
    if (candidates.length < PER_ITEM && n.has_embedding) {
      // Nearest neighbours the person hasn't already linked, suggested or dismissed against this item.
      const near = await db().query<{ id: string; title: string; kind: string; sim: number }>(
        `SELECT o.id, o.title, o.kind, 1 - (o.embedding <=> s.embedding) AS sim
         FROM knowledge_nodes o, knowledge_nodes s
         WHERE s.id=$2 AND s.workspace_id=$1 AND o.workspace_id=$1 AND o.id <> s.id
           AND o.embedding IS NOT NULL AND o.embedding_model = s.embedding_model
           AND NOT EXISTS (SELECT 1 FROM knowledge_edges e WHERE e.workspace_id=$1 AND
               ((e.source_id=s.id AND e.target_id=o.id) OR (e.source_id=o.id AND e.target_id=s.id)))
         ORDER BY o.embedding <=> s.embedding LIMIT $3`,
        [workspaceId, n.id, PER_ITEM - candidates.length],
      );
      for (const o of near.rows) {
        const sim = Number(o.sim);
        if (!(sim >= NEAREST_FLOOR)) continue;
        candidates.push({ nodeId: o.id, title: o.title, kind: o.kind, relation: "related_to", rationale: "", confidence: Math.min(0.95, sim) });
      }
    }
    items.push({ id: n.id, kind: n.kind, title: n.title, summary: n.summary, created_at: n.created_at, candidates });
  }
  return { total, items };
}

/** "Not related": remember the decision so the pair isn't offered again. */
export async function dismissPair(workspaceId: string, sourceId: string, targetId: string): Promise<boolean> {
  const owned = await db().query<{ n: number }>("SELECT count(*)::int AS n FROM knowledge_nodes WHERE workspace_id=$1 AND id = ANY($2::uuid[])", [workspaceId, [sourceId, targetId]]);
  if (owned.rows[0].n !== 2) return false;
  await db().query(
    `INSERT INTO knowledge_edges(workspace_id, source_id, target_id, relation, status, origin, confidence, rationale)
     VALUES ($1,$2,$3,'related_to','rejected','user',0,'Marked not related in Link up')
     ON CONFLICT (workspace_id, source_id, target_id, relation) DO UPDATE SET status='rejected', confirmed_at=NULL`,
    [workspaceId, sourceId, targetId],
  );
  return true;
}
