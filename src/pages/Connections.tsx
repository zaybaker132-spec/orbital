import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { NetworkCanvas, type GEdge, type GNode } from "@/components/flow/NetworkCanvas";
import { Search, Plus, List, Network as NetIcon, Trash2, Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { invalidate, useResource } from "@/lib/resource";
import { usePanel, toast, toastError } from "@/state/ui";
import { Button, Dialog, Empty, IconButton, Input, Pulse, Select, Textarea, cx } from "@/components/ui";
import { Section } from "@/components/RightPanel";
import { label, pct } from "@/lib/format";
import { useCan } from "@/state/app";
import { tn, tx } from "@/i18n";

const KIND_COLOR: Record<string, string> = {
  concept: "#e5e7eb", note: "#7dd3fc", document: "#38bdf8", memory: "#c4b5fd", finding: "#fcd34d", research: "#fbbf24", project: "#86efac", opportunity: "#fb923c",
};
const KINDS = Object.keys(KIND_COLOR);
const RELATIONS = ["related_to", "supports", "contradicts", "derived_from", "explains", "expands_upon", "similar_to", "depends_on"];

interface N { id: string; kind: string; title: string; summary: string; category: string; ref_type: string | null; ref_id: string | null; x?: number; y?: number; vx?: number; vy?: number; fx?: number | null; fy?: number | null; degree: number }
interface E { id: string; source: any; target: any; source_id: string; target_id: string; relation: string; status: string; confidence: number }

export function ConnectionsPage() {
  const [params, setParams] = useSearchParams();
  const selected = params.get("node");
  const [kinds, setKinds] = useState<string[]>([]);
  const [showSuggested, setShowSuggested] = useState(true);
  const [q, setQ] = useState("");
  const [view, setView] = useState<"graph" | "list">("graph");
  const [adding, setAdding] = useState(false);
  const can = useCan();
  const { data, loading } = useResource<any>("/graph");
  const setContent = usePanel((s) => s.setContent);

  const select = useCallback((id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("node", id); else next.delete("node");
    setParams(next, { replace: true });
  }, [params, setParams]);

  useEffect(() => {
    setContent(selected ? "Inspector" : "Connections", selected ? <Inspector id={selected} onSelect={select} /> : <GraphHelp />);
  }, [selected, setContent, select]);
  useEffect(() => () => setContent("", null), [setContent]);

  const graph = useMemo(() => {
    if (!data) return null;
    const nodes: N[] = data.nodes.filter((n: any) => !kinds.length || kinds.includes(n.kind)).map((n: any) => ({ ...n, degree: 0 }));
    const ids = new Set(nodes.map((n) => n.id));
    const edges: E[] = data.edges.filter((e: any) => ids.has(e.source_id) && ids.has(e.target_id) && (showSuggested || e.status === "confirmed"))
      .map((e: any) => ({ ...e, source: e.source_id, target: e.target_id }));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const e of edges) { byId.get(e.source_id)!.degree++; byId.get(e.target_id)!.degree++; }
    return { nodes, edges };
  }, [data, kinds, showSuggested]);

  const matches = useMemo(() => {
    if (!q.trim() || !graph) return new Set<string>();
    const s = q.toLowerCase();
    return new Set(graph.nodes.filter((n) => n.title.toLowerCase().includes(s) || n.summary.toLowerCase().includes(s)).map((n) => n.id));
  }, [q, graph]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 px-6 py-3">
        <h1 className="mr-3 text-[1.05rem] font-normal">{tx("Connections")}</h1>
        <div className="relative w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx("Search nodes")} aria-label={tx("Search nodes")} className="h-8 pl-9 text-[0.84rem]"
            onKeyDown={(e) => { if (e.key === "Enter" && matches.size) select([...matches][0]); }} />
        </div>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={tx("Filter by kind")}>
          {KINDS.map((k) => (
            <button key={k} aria-pressed={kinds.includes(k)} onClick={() => setKinds((ks) => ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k])}
              className={cx("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.74rem] transition-colors", kinds.includes(k) ? "bg-white/[0.1] text-white" : "text-mute hover:text-white")}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: KIND_COLOR[k] }} />{k}
            </button>
          ))}
        </div>
        <label className="ml-2 flex cursor-pointer items-center gap-2 text-[0.78rem] text-mute">
          <input type="checkbox" checked={showSuggested} onChange={(e) => setShowSuggested(e.target.checked)} className="accent-white" /> {tx("Show suggested")}
        </label>
        <div className="ml-auto flex items-center gap-1">
          <IconButton label={tx("Graph view")} active={view === "graph"} onClick={() => setView("graph")}><NetIcon size={15} /></IconButton>
          <IconButton label={tx("List view")} active={view === "list"} onClick={() => setView("list")}><List size={15} /></IconButton>
          {can.write && <Button size="sm" icon={<Plus size={13} />} onClick={() => setAdding(true)}>{tx("Concept")}</Button>}
        </div>
      </div>
      <div className="relative min-h-0 flex-1 border-t border-line">
        {loading && <div className="py-16 text-center"><Pulse /></div>}
        {graph && graph.nodes.length === 0 && (
          <Empty title={tx("No knowledge to connect yet")} action={<Link to="/knowledge"><Button variant="primary">{tx("Add a note")}</Button></Link>}>
            {tx("Notes, memories, research findings and projects appear here as nodes. Orbital suggests relationships; you confirm them.")}
          </Empty>
        )}
        {graph && graph.nodes.length > 0 && (view === "graph"
          ? <NetworkView graph={graph} selected={selected} matches={matches} q={q} onSelect={select} />
          : <GraphList graph={graph} onSelect={select} selected={selected} q={q} />)}
      </div>
      <AddConcept open={adding} onClose={() => setAdding(false)} onCreated={select} />
    </div>
  );
}

/** The knowledge network in the orbital look: ideas at the centre, sources at the edge, the core orb fed by data strings. */
function NetworkView({ graph, selected, matches, q, onSelect }: { graph: { nodes: N[]; edges: E[] }; selected: string | null; matches: Set<string>; q: string; onSelect: (id: string | null) => void }) {
  const navigate = useNavigate();
  // Stable copies (the layout keeps node positions on them), rebuilt only when the graph changes.
  const data = useMemo(() => ({
    nodes: graph.nodes.map((n) => ({ id: n.id, kind: n.kind, ref_id: n.ref_id, label: n.title, degree: n.degree, summary: n.summary, ref_type: n.ref_type })) as (GNode & { ref_type: string | null })[],
    edges: graph.edges.map((e) => ({ id: e.id, kind: e.relation, weight: e.confidence, reason: "", provenance: {}, status: e.status, source: e.source_id, target: e.target_id })) as GEdge[],
  }), [graph]);
  return (
    <div className="relative h-full w-full">
      <NetworkCanvas nodes={data.nodes} edges={data.edges} selectedId={selected} highlightIds={q.trim() ? matches : null} orbital streams kindColors={KIND_COLOR}
        onSelect={onSelect} onOpen={(n: any) => { const to = sourceLink(n); if (to) navigate(to); }} focusRequest={null} />
    </div>
  );
}

function GraphList({ graph, onSelect, selected, q }: { graph: { nodes: N[]; edges: E[] }; onSelect: (id: string) => void; selected: string | null; q: string }) {
  const nodes = [...graph.nodes].filter((n) => !q || n.title.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.degree - a.degree);
  return (
    <ul className="h-full divide-y divide-line overflow-y-auto px-6">
      {nodes.map((n) => (
        <li key={n.id}>
          <button onClick={() => onSelect(n.id)} className={cx("flex w-full items-center gap-3 py-2.5 text-left", selected === n.id && "text-white")}>
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: KIND_COLOR[n.kind] }} />
            <span className="min-w-0 flex-1 truncate text-[0.88rem] text-white/90">{n.title}</span>
            <span className="text-[0.72rem] text-mute">{n.kind}</span>
            <span className="w-24 text-right text-[0.72rem] text-mute">{tn(n.degree, "{n} connection", "{n} connections")}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function sourceLink(n: any): string | null {
  if (n.ref_type === "document") return `/knowledge/${n.ref_id}`;
  if (n.ref_type === "research") return `/research/${n.ref_id}`;
  if (n.ref_type === "project") return `/projects/${n.ref_id}`;
  if (n.ref_type === "memory") return `/knowledge?tab=memory`;
  if (n.ref_type === "opportunity") return `/opportunities`;
  return null;
}

function Inspector({ id, onSelect }: { id: string; onSelect: (id: string | null) => void }) {
  const { data, error } = useResource<any>(`/nodes/${id}`);
  const [connecting, setConnecting] = useState(false);
  const navigate = useNavigate();
  if (error) return <p className="text-[0.82rem] text-mute">{tx("This node no longer exists.")}</p>;
  if (!data) return <Pulse />;
  const n = data.node;
  const edge = async (eid: string, status: "confirmed" | "rejected") => {
    try { await api.patch(`/edges/${eid}`, status === "confirmed" ? { status } : { status }); invalidate("/graph", `/nodes/${id}`, "/growth"); } catch (e) { toastError(e); }
  };
  const confirmed = data.edges.filter((e: any) => e.status === "confirmed");
  const suggested = data.edges.filter((e: any) => e.status === "suggested");
  const src = sourceLink(n);
  return (
    <>
      <div className="mt-1 flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: KIND_COLOR[n.kind] }} /><span className="text-[0.72rem] text-mute">{n.kind}{n.category ? ` · ${label(n.category)}` : ""}</span></div>
      <h2 className="mt-1.5 text-[1rem] leading-snug text-white">{n.title}</h2>
      {n.summary && n.summary !== n.title && <p className="mt-2 line-clamp-[10] text-[0.83rem] leading-relaxed text-mute-bright">{n.summary}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {src && <Button size="sm" onClick={() => navigate(src)}>{tx("Open source")}</Button>}
        <Button size="sm" onClick={() => setConnecting(true)}>{tx("Connect…")}</Button>
        <Button size="sm" variant="ghost" icon={<Sparkles size={12} />} onClick={async () => { const r = await api.post(`/nodes/${id}/suggest`).catch(toastError); invalidate("/graph", `/nodes/${id}`); if (r) toast(r.added ? tn(r.added, "{n} new suggestion", "{n} new suggestions") : tx("No new relationships found")); }}>{tx("Find links")}</Button>
        {(n.kind === "concept" || n.kind === "finding") && <IconButton label={tx("Delete node")} onClick={async () => { if (!confirm(tx("Delete this node?"))) return; await api.del(`/nodes/${id}`).catch(toastError); invalidate("/graph", "/growth"); onSelect(null); }}><Trash2 size={13} /></IconButton>}
      </div>
      {data.sources?.length > 0 && (
        <Section title={tx("Sources")} count={data.sources.length}>
          <ul className="space-y-1.5">{data.sources.map((s: any) => <li key={s.ref_number + s.url} className="text-[0.8rem] leading-snug"><a href={s.url} target="_blank" rel="noreferrer noopener" className="text-white/85 hover:text-white">{s.title}</a> <span className="text-mute">· {s.provider}</span></li>)}</ul>
        </Section>
      )}
      <Section title={tx("Confirmed connections")} count={confirmed.length}>
        {confirmed.length === 0 && <p className="text-[0.8rem] text-mute">{tx("None yet.")}</p>}
        <ul className="space-y-1">{confirmed.map((e: any) => <EdgeRow key={e.id} e={e} onSelect={onSelect} />)}</ul>
      </Section>
      {suggested.length > 0 && (
        <Section title={tx("Suggested — not verified")} count={suggested.length}>
          <ul className="space-y-2">{suggested.map((e: any) => (
            <li key={e.id}>
              <EdgeRow e={e} onSelect={onSelect} />
              <div className="ml-4 mt-1 flex gap-1"><Button size="sm" variant="secondary" onClick={() => edge(e.id, "confirmed")}>{tx("Confirm")}</Button><Button size="sm" variant="ghost" onClick={() => edge(e.id, "rejected")}>{tx("Reject")}</Button></div>
            </li>
          ))}</ul>
        </Section>
      )}
      <ConnectDialog open={connecting} onClose={() => setConnecting(false)} sourceId={id} />
    </>
  );
}

function EdgeRow({ e, onSelect }: { e: any; onSelect: (id: string) => void }) {
  const rel = label(e.relation);
  return (
    <div className="text-[0.82rem] leading-snug">
      <span className={cx("text-mute", e.relation === "contradicts" && "text-amber-200/90")}>{e.direction === "out" ? rel : `← ${rel}`}</span>{" "}
      <button onClick={() => onSelect(e.other_id)} className="text-white/85 hover:text-white hover:underline">{e.other_title}</button>
      {e.rationale && <div className="mt-0.5 text-[0.72rem] text-mute-soft">{e.rationale}{e.status === "suggested" ? ` · ${pct(e.confidence)}` : ""}</div>}
    </div>
  );
}

function ConnectDialog({ open, onClose, sourceId }: { open: boolean; onClose: () => void; sourceId: string }) {
  const [q, setQ] = useState("");
  const [target, setTarget] = useState<any>(null);
  const [relation, setRelation] = useState("related_to");
  const [rationale, setRationale] = useState("");
  const { data } = useResource<any>(open ? "/graph" : null);
  const results = (data?.nodes ?? []).filter((n: any) => n.id !== sourceId && q && n.title.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
  const submit = async () => {
    try { await api.post("/edges", { sourceId, targetId: target.id, relation, rationale }); invalidate("/graph", `/nodes/${sourceId}`, "/growth"); toast(tx("Connection created")); onClose(); setTarget(null); setQ(""); } catch (e) { toastError(e); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={tx("Create a connection")}>
      <div className="space-y-3">
        {target ? (
          <div className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-[0.86rem]"><span className="flex-1">{target.title}</span><button className="text-mute hover:text-white" onClick={() => setTarget(null)}>{tx("change")}</button></div>
        ) : (
          <>
            <Input autoFocus placeholder={tx("Find a node to connect to")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={tx("Find node")} />
            <ul className="max-h-48 overflow-y-auto">{results.map((n: any) => <li key={n.id}><button className="w-full rounded-md px-2 py-1.5 text-left text-[0.85rem] hover:bg-white/[0.06]" onClick={() => setTarget(n)}>{n.title} <span className="text-[0.72rem] text-mute">{n.kind}</span></button></li>)}</ul>
          </>
        )}
        <Select label={tx("Relationship")} value={relation} onChange={setRelation} options={RELATIONS.map((r) => ({ value: r, label: label(r) }))} />
        <Textarea rows={2} placeholder={tx("Why are these connected? (optional)")} value={rationale} onChange={(e) => setRationale(e.target.value)} aria-label={tx("Rationale")} />
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>{tx("Cancel")}</Button><Button variant="primary" disabled={!target} onClick={submit}>{tx("Connect")}</Button></div>
      </div>
    </Dialog>
  );
}

function AddConcept({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const submit = async () => {
    try { const r = await api.post("/nodes", { title, summary }); invalidate("/graph", "/growth"); onCreated(r.id); onClose(); setTitle(""); setSummary(""); } catch (e) { toastError(e); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={tx("New concept")}>
      <div className="space-y-3">
        <Input placeholder={tx("Concept")} value={title} onChange={(e) => setTitle(e.target.value)} aria-label={tx("Concept title")} />
        <Textarea rows={3} placeholder={tx("What is it? (helps Orbital find connections)")} value={summary} onChange={(e) => setSummary(e.target.value)} aria-label={tx("Summary")} />
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>{tx("Cancel")}</Button><Button variant="primary" disabled={!title.trim()} onClick={submit}>{tx("Create")}</Button></div>
      </div>
    </Dialog>
  );
}

function GraphHelp() {
  return (
    <>
      <Section title={tx("Legend")}>
        <ul className="space-y-1.5">{KINDS.map((k) => <li key={k} className="flex items-center gap-2 text-[0.82rem] text-mute-bright"><span className="h-2 w-2 rounded-full" style={{ background: KIND_COLOR[k] }} />{k}</li>)}</ul>
      </Section>
      <Section title={tx("Relationships")}>
        <p className="text-[0.82rem] leading-relaxed text-mute">{tx("Solid lines are confirmed. Dashed lines are Orbital's suggestions — inspect a node to confirm or reject them. Amber lines mark possible contradictions.")}</p>
      </Section>
      <Section title={tx("Review")}><Link to="/knowledge?tab=review" className="text-[0.83rem] text-mute-bright hover:text-white">{tx("Review all suggestions →")}</Link></Section>
    </>
  );
}
