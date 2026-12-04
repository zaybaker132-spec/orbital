import crypto from "node:crypto";
import { db } from "../db/client.js";
import { log } from "../lib/log.js";

/**
 * Discoveries: patterns in the workspace's own knowledge, each saying why it was suggested and linking
 * to the items behind it. Everything comes from data already in Orbital (the knowledge graph, notes,
 * research reports, open questions, memory checks); nothing is invented, and AI isn't needed.
 * One discovery per pattern (fingerprint); dismissed ones stay dismissed.
 */
export type DiscoveryKind = "recurring_topic" | "unexplored_connection" | "resurfaced" | "open_question" | "contradiction" | "follow_up";
export interface Ref { type: string; id: string; label: string; href: string | null }
interface Candidate { kind: DiscoveryKind; title: string; explanation: string; refs: Ref[]; fingerprint: string }

const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);
const q = <T = any>(sql: string, params: unknown[]) => db().query<T>(sql, params).then((r) => r.rows);
const quote = (s: string) => `“${String(s).slice(0, 120)}”`;

/** Where a knowledge-graph item lives in the app. */
export function hrefFor(type: string | null, id: string | null, nodeId?: string): string | null {
  switch (type) {
    case "document": return id ? `/knowledge/${id}` : null;
    case "research": return id ? `/research/${id}` : null;
    case "project": return id ? `/projects/${id}` : null;
    case "opportunity": return "/opportunities";
    case "memory": return "/knowledge?tab=memory";
    case "conversation": return id ? `/c/${id}` : null;
    default: return nodeId ? `/connections?node=${nodeId}` : null;
  }
}
const nodeRef = (n: { node_id: string; ref_type: string | null; ref_id: string | null; title: string; kind: string }): Ref =>
  ({ type: n.ref_type ?? n.kind, id: n.ref_id ?? n.node_id, label: n.title, href: hrefFor(n.ref_type, n.ref_id, n.node_id) });

/** A topic (concept) that keeps coming up across separate items. */
async function recurringTopics(ws: string): Promise<Candidate[]> {
  const rows = await q<any>(
    `SELECT c.id, c.title, json_agg(DISTINCT jsonb_build_object('node_id', i.id, 'ref_type', i.ref_type, 'ref_id', i.ref_id, 'title', i.title, 'kind', i.kind)) AS items, count(DISTINCT i.id)::int AS n
     FROM knowledge_nodes c
     JOIN knowledge_edges e ON (e.source_id = c.id OR e.target_id = c.id) AND e.status <> 'rejected' AND e.workspace_id = $1
     JOIN knowledge_nodes i ON i.id = CASE WHEN e.source_id = c.id THEN e.target_id ELSE e.source_id END AND i.kind <> 'concept'
     WHERE c.workspace_id = $1 AND c.kind = 'concept'
     GROUP BY c.id, c.title HAVING count(DISTINCT i.id) >= 3
     ORDER BY count(DISTINCT i.id) DESC LIMIT 5`, [ws]);
  const tags = await q<any>(
    `SELECT t AS tag, count(*)::int AS n, json_agg(json_build_object('id', d.id, 'title', d.title) ORDER BY d.updated_at DESC) AS docs
     FROM documents d, unnest(d.tags) AS t
     WHERE d.workspace_id = $1 AND d.updated_at > now() - interval '60 days' AND t NOT IN ('web-clip', 'conversation', 'imported')
     GROUP BY t HAVING count(*) >= 3 ORDER BY count(*) DESC LIMIT 3`, [ws]);
  return [
    ...rows.map((r) => ({
      kind: "recurring_topic" as const,
      title: `${r.n} items come back to ${quote(r.title)}`,
      explanation: `${quote(r.title)} keeps appearing across ${r.n} separate items. Reading them side by side may show a thread worth its own note, project or research.`,
      refs: [{ type: "concept", id: r.id, label: r.title, href: `/connections?node=${r.id}` }, ...(r.items as any[]).slice(0, 6).map(nodeRef)],
      fingerprint: `topic:${r.id}`,
    })),
    ...tags.map((t) => ({
      kind: "recurring_topic" as const,
      title: `You've written ${t.n} notes tagged #${t.tag} lately`,
      explanation: `#${t.tag} came up in ${t.n} notes in the last two months. They might belong together in a collection, or add up to something bigger.`,
      refs: (t.docs as any[]).slice(0, 6).map((d) => ({ type: "document", id: d.id, label: d.title, href: `/knowledge/${d.id}` })),
      fingerprint: `tag:${t.tag}`,
    })),
  ];
}

/** Two items Orbital thinks are related that you haven't linked yet. */
async function unexplored(ws: string): Promise<Candidate[]> {
  const rows = await q<any>(
    `SELECT e.id, e.rationale, e.relation, e.confidence,
            a.id AS a_node, a.ref_type AS a_type, a.ref_id AS a_ref, a.title AS a_title, a.kind AS a_kind,
            b.id AS b_node, b.ref_type AS b_type, b.ref_id AS b_ref, b.title AS b_title, b.kind AS b_kind
     FROM knowledge_edges e JOIN knowledge_nodes a ON a.id = e.source_id JOIN knowledge_nodes b ON b.id = e.target_id
     WHERE e.workspace_id = $1 AND e.status = 'suggested' AND e.confidence >= 0.55 AND a.kind <> 'concept' AND b.kind <> 'concept'
     ORDER BY e.confidence DESC, e.created_at DESC LIMIT 5`, [ws]);
  return rows.map((r) => ({
    kind: "unexplored_connection" as const,
    title: `${quote(r.a_title)} and ${quote(r.b_title)} may be connected`,
    explanation: `${r.rationale ? `${r.rationale.replace(/\.?$/, ".")} ` : ""}Orbital suggested this link (${Math.round(r.confidence * 100)}% confident) and you haven't confirmed or rejected it yet.`,
    refs: [nodeRef({ node_id: r.a_node, ref_type: r.a_type, ref_id: r.a_ref, title: r.a_title, kind: r.a_kind }), nodeRef({ node_id: r.b_node, ref_type: r.b_type, ref_id: r.b_ref, title: r.b_title, kind: r.b_kind }), { type: "connection", id: r.id, label: "Review in Connections", href: `/connections?node=${r.a_node}` }],
    fingerprint: `edge:${r.id}`,
  }));
}

/** An older note that's close to something you added this week. */
async function resurfaced(ws: string): Promise<Candidate[]> {
  const rows = await q<any>(
    `SELECT DISTINCT ON (o.id) o.id AS old_node, o.ref_id AS old_ref, o.title AS old_title, n.id AS new_node, n.ref_type AS new_type, n.ref_id AS new_ref, n.title AS new_title, n.kind AS new_kind,
            1 - (o.embedding <=> n.embedding) AS similarity
     FROM knowledge_nodes n
     JOIN knowledge_nodes o ON o.workspace_id = n.workspace_id AND o.id <> n.id AND o.ref_type = 'document' AND o.embedding IS NOT NULL
     JOIN documents od ON od.id = o.ref_id AND od.updated_at < now() - interval '30 days'
     WHERE n.workspace_id = $1 AND n.created_at > now() - interval '7 days' AND n.embedding IS NOT NULL
       AND n.kind IN ('note', 'document', 'research') AND 1 - (o.embedding <=> n.embedding) >= 0.6
     ORDER BY o.id, o.embedding <=> n.embedding LIMIT 3`, [ws]);
  return rows.map((r) => ({
    kind: "resurfaced" as const,
    title: `An older note fits with ${quote(r.new_title)}`,
    explanation: `You haven't touched ${quote(r.old_title)} in over a month, but it's close to something you added this week (${Math.round(r.similarity * 100)}% similar).`,
    refs: [{ type: "document", id: r.old_ref, label: r.old_title, href: `/knowledge/${r.old_ref}` }, nodeRef({ node_id: r.new_node, ref_type: r.new_type, ref_id: r.new_ref, title: r.new_title, kind: r.new_kind })],
    fingerprint: `resurfaced:${r.old_node}:${r.new_node}`,
  }));
}

/** Questions you (or Orbital) raised that are still open. */
async function openQuestions(ws: string): Promise<Candidate[]> {
  const rows = await q<any>(
    `SELECT id, question, origin, origin_id, created_at FROM knowledge_gaps
     WHERE workspace_id = $1 AND status = 'open' AND created_at < now() - interval '2 days' ORDER BY created_at DESC LIMIT 4`, [ws]);
  return rows.map((r) => ({
    kind: "open_question" as const,
    title: r.question,
    explanation: `An open question since ${new Date(r.created_at).toISOString().slice(0, 10)}${r.origin ? `, raised by ${r.origin.replace(/_/g, " ")}` : ""}. Nothing has answered it yet.`,
    refs: r.origin === "research" && r.origin_id ? [{ type: "research", id: r.origin_id, label: "Where it came up", href: `/research/${r.origin_id}` }] : [],
    fingerprint: `gap:${r.id}`,
  }));
}

/** Things in your knowledge that disagree. */
async function contradictions(ws: string): Promise<Candidate[]> {
  const edges = await q<any>(
    `SELECT e.id, e.rationale, a.id AS a_node, a.ref_type AS a_type, a.ref_id AS a_ref, a.title AS a_title, a.kind AS a_kind,
            b.id AS b_node, b.ref_type AS b_type, b.ref_id AS b_ref, b.title AS b_title, b.kind AS b_kind
     FROM knowledge_edges e JOIN knowledge_nodes a ON a.id = e.source_id JOIN knowledge_nodes b ON b.id = e.target_id
     WHERE e.workspace_id = $1 AND e.relation = 'contradicts' AND e.status <> 'rejected' ORDER BY e.created_at DESC LIMIT 4`, [ws]);
  const memories = await q<any>(
    `SELECT id, title, reason FROM maintenance_suggestions WHERE workspace_id = $1 AND kind = 'conflicting_memories' AND status = 'open' ORDER BY created_at DESC LIMIT 3`, [ws]).catch(() => []);
  return [
    ...edges.map((r) => ({
      kind: "contradiction" as const,
      title: `${quote(r.a_title)} and ${quote(r.b_title)} disagree`,
      explanation: r.rationale || "These two items were marked as contradicting each other.",
      refs: [nodeRef({ node_id: r.a_node, ref_type: r.a_type, ref_id: r.a_ref, title: r.a_title, kind: r.a_kind }), nodeRef({ node_id: r.b_node, ref_type: r.b_type, ref_id: r.b_ref, title: r.b_title, kind: r.b_kind })],
      fingerprint: `contradiction:${r.id}`,
    })),
    ...memories.map((m) => ({
      kind: "contradiction" as const,
      title: m.title || "Two memories disagree",
      explanation: m.reason || "Knowledge health found two memories that can't both be true.",
      refs: [{ type: "maintenance", id: m.id, label: "Resolve in Knowledge health", href: "/maintenance" }],
      fingerprint: `memconflict:${m.id}`,
    })),
  ];
}

/** Follow-up questions a research report suggested that haven't been researched. */
async function followUps(ws: string): Promise<Candidate[]> {
  const rows = await q<any>(
    `SELECT id, question, report->'further_research' AS next FROM research_sessions
     WHERE workspace_id = $1 AND status = 'completed' AND jsonb_typeof(report->'further_research') = 'array' ORDER BY completed_at DESC NULLS LAST LIMIT 5`, [ws]);
  if (!rows.length) return [];
  const asked = new Set((await q<any>("SELECT lower(question) AS q FROM research_sessions WHERE workspace_id = $1", [ws])).map((r) => r.q));
  const out: Candidate[] = [];
  for (const r of rows) {
    const next = (r.next as unknown[]).find((x): x is string => typeof x === "string" && x.trim().length > 8 && !asked.has(x.trim().toLowerCase()));
    if (!next) continue;
    out.push({
      kind: "follow_up", title: next.trim().slice(0, 300),
      explanation: `Suggested as a next step while researching ${quote(r.question)}, and not investigated yet.`,
      refs: [{ type: "research", id: r.id, label: r.question, href: `/research/${r.id}` }],
      fingerprint: `followup:${r.id}:${hash(next.toLowerCase())}`,
    });
  }
  return out.slice(0, 3);
}

/** Look for discoveries again. Returns how many new ones appeared. */
export async function refreshDiscoveries(ws: string): Promise<number> {
  const groups = await Promise.all([recurringTopics(ws), unexplored(ws), resurfaced(ws), openQuestions(ws), contradictions(ws), followUps(ws)]
    .map((p) => p.catch((e) => { log.warn("discovery rule failed", { err: e }); return [] as Candidate[]; })));
  let created = 0;
  for (const c of groups.flat()) {
    const r = await db().query<{ inserted: boolean }>(
      `INSERT INTO discoveries(workspace_id, kind, title, explanation, refs, fingerprint) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (workspace_id, fingerprint) DO UPDATE SET title=EXCLUDED.title, explanation=EXCLUDED.explanation, refs=EXCLUDED.refs, updated_at=now()
         WHERE discoveries.status = 'new'
       RETURNING (xmax = 0) AS inserted`,
      [ws, c.kind, c.title.slice(0, 300), c.explanation.slice(0, 2000), JSON.stringify(c.refs), c.fingerprint.slice(0, 200)]);
    if (r.rows[0]?.inserted) created++;
  }
  // A pattern that no longer holds (the link was confirmed, the question answered…) quietly goes away.
  const live = groups.flat().map((c) => c.fingerprint.slice(0, 200));
  await db().query("DELETE FROM discoveries WHERE workspace_id=$1 AND status='new' AND NOT (fingerprint = ANY($2::text[]))", [ws, live]);
  return created;
}

const lastRun = new Map<string, number>();
/** Refresh at most every few minutes per workspace (it runs when the page is opened). */
export async function refreshIfStale(ws: string, minutes = 5) {
  if (Date.now() - (lastRun.get(ws) ?? 0) < minutes * 60_000) return 0;
  lastRun.set(ws, Date.now());
  return refreshDiscoveries(ws);
}
