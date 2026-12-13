import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Search, X } from "lucide-react";
import { api } from "@/lib/api";
import { useResource } from "@/lib/resource";
import { useLightTheme } from "@/lib/theme";
import { toastError } from "@/state/ui";
import { Button, Dialog, Pulse } from "@/components/ui";
import { KINDS } from "@/components/KnowledgeRing";
import { tn, tx } from "@/i18n";

/**
 * Link up: go through the items in your graph that aren't connected to anything, one at a time,
 * and connect each with a click. Candidates are Orbital's suggestions plus the nearest items by
 * meaning; you can also search for anything else. Keys: 1–3 link a candidate, → or N next.
 */

type Candidate = { nodeId: string; title: string; kind: string; relation: string; rationale: string; confidence: number; edgeId?: string };
type Item = { id: string; kind: string; title: string; summary: string; created_at: string; candidates: Candidate[] };
type Decision = "linked" | "dismissed";

export function relationName(r: string): string {
  switch (r) {
    case "supports": return tx("supports");
    case "contradicts": return tx("contradicts");
    case "derived_from": return tx("comes from");
    case "explains": return tx("explains");
    case "expands_upon": return tx("expands on");
    case "similar_to": return tx("similar to");
    case "depends_on": return tx("depends on");
    default: return tx("related to");
  }
}

export function useKindColour() {
  const light = useLightTheme();
  return (kind: string) => {
    const k = KINDS.find((x) => x[0] === kind) ?? KINDS[KINDS.length - 1];
    return { colour: light ? k[3] : k[2], name: tx(k[1]) };
  };
}

export function LinkUp({ open, onClose }: { open: boolean; onClose: (linked: number) => void }) {
  const [data, setData] = useState<{ total: number; items: Item[] } | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [at, setAt] = useState(0);
  const [decided, setDecided] = useState<Record<string, Decision>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [linked, setLinked] = useState(0);
  const [find, setFind] = useState("");
  const kind = useKindColour();
  const { data: graph } = useResource<{ nodes: { id: string; kind: string; title: string }[] }>(open ? "/graph" : null);

  useEffect(() => {
    if (!open) return;
    setData(null); setError(null); setAt(0); setDecided({}); setLinked(0); setFind("");
    api.get<{ total: number; items: Item[] }>("/graph/unlinked?limit=30").then(setData, setError);
  }, [open]);

  const item = data?.items[at];
  const finish = () => onClose(linked);
  const next = useCallback(() => { setFind(""); setAt((i) => i + 1); }, []);

  const decide = useCallback(async (c: Candidate, d: Decision) => {
    if (!item) return;
    const key = `${item.id}:${c.nodeId}`;
    if (decided[key] || busy) return;
    setBusy(key);
    try {
      if (c.edgeId) await api.patch(`/edges/${c.edgeId}`, { status: d === "linked" ? "confirmed" : "rejected" });
      else if (d === "linked") await api.post("/edges", { sourceId: item.id, targetId: c.nodeId, relation: c.relation || "related_to" });
      else await api.post("/edges/dismiss", { sourceId: item.id, targetId: c.nodeId });
      setDecided((x) => ({ ...x, [key]: d }));
      if (d === "linked") setLinked((n) => n + 1);
    } catch (e) { toastError(e); } finally { setBusy(null); }
  }, [item, decided, busy]);

  // Search any item in the graph to connect to, when none of the candidates fit.
  const found = useMemo(() => {
    const q = find.trim().toLowerCase();
    if (!item || q.length < 2 || !graph) return [];
    const shown = new Set([item.id, ...item.candidates.map((c) => c.nodeId)]);
    return graph.nodes.filter((n) => !shown.has(n.id) && n.title.toLowerCase().includes(q)).slice(0, 5)
      .map((n): Candidate => ({ nodeId: n.id, title: n.title, kind: n.kind, relation: "related_to", rationale: "", confidence: 1 }));
  }, [find, item, graph]);

  // Keyboard: 1–3 link the matching candidate, → / N next, Enter finishes on the last screen.
  useEffect(() => {
    if (!open || !item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const n = Number(e.key);
      if (n >= 1 && n <= item.candidates.length) { e.preventDefault(); void decide(item.candidates[n - 1], "linked"); }
      else if (e.key === "ArrowRight" || e.key.toLowerCase() === "n") { e.preventDefault(); next(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, item, decide, next]);

  const done = data && at >= data.items.length;
  const itemLinks = item ? Object.entries(decided).filter(([k, v]) => k.startsWith(item.id + ":") && v === "linked").length : 0;

  return (
    <Dialog open={open} onClose={finish} title={tx("Link up")} width="max-w-2xl">
      {error ? <p className="text-[0.86rem] text-mute">{error.message}</p>
        : !data ? <div className="py-10 text-center"><Pulse /></div>
        : data.items.length === 0 ? (
          <div className="py-8 text-center">
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.08]"><Check size={18} /></div>
            <p className="text-[0.95rem] text-white">{tx("Everything is connected.")}</p>
            <p className="mt-1 text-[0.82rem] text-mute">{tx("Every item in your graph has at least one confirmed link.")}</p>
            <Button className="mt-5" variant="primary" onClick={finish}>{tx("Done")}</Button>
          </div>
        ) : done ? (
          <div className="py-8 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white text-black"><Check size={22} /></div>
            <p className="text-[1.05rem] text-white">{linked ? tn(linked, "You made {n} new connection.", "You made {n} new connections.") : tx("All caught up for now.")}</p>
            <p className="mt-1 text-[0.82rem] text-mute">
              {data.total > data.items.length ? tn(data.total - data.items.length, "{n} more item is waiting for next time.", "{n} more items are waiting for next time.") : tx("Connected notes come up together in answers, search and the ring.")}
            </p>
            <Button className="mt-5" variant="primary" onClick={finish}>{tx("See it on the Core")}</Button>
          </div>
        ) : item && (
          <div>
            <div className="flex items-center gap-3 text-[0.74rem] text-mute">
              <span className="tabular-nums">{tx("{n} of {total}", { n: at + 1, total: data.items.length })}</span>
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                <div className="h-full rounded-full bg-white transition-[width] duration-500" style={{ width: `${(at / data.items.length) * 100}%` }} />
              </div>
              {linked > 0 && <span className="tabular-nums text-white">{tn(linked, "{n} link made", "{n} links made")}</span>}
            </div>

            <div key={item.id} className="mt-5 animate-[fadeIn_.25s_ease-out]">
              <div className="flex items-center gap-2 text-[0.72rem] text-mute">
                <span className="h-2 w-2 rounded-sm" style={{ background: kind(item.kind).colour }} />{kind(item.kind).name}
                <span className="text-mute-soft">· {tx("not connected to anything yet")}</span>
              </div>
              <h3 className="mt-1.5 text-[1.15rem] font-normal leading-snug text-white">{item.title}</h3>
              {item.summary && !item.summary.startsWith(item.title) && <p className="mt-1.5 line-clamp-3 text-[0.84rem] leading-relaxed text-mute-bright">{item.summary.replace(/\[\[([^\]|]+)(\|[^\]]*)?\]\]/g, "$1")}</p>}
            </div>

            <h4 className="label mt-6">{item.candidates.length ? tx("Connect it to") : tx("Nothing close to it yet")}</h4>
            {item.candidates.length === 0 && <p className="mt-1.5 text-[0.8rem] text-mute">{tx("Search below for something it belongs with, or skip it for now.")}</p>}
            <ul className="mt-2 space-y-2">
              {[...item.candidates, ...found].map((c, i) => {
                const key = `${item.id}:${c.nodeId}`, d = decided[key], k = kind(c.kind);
                const isCandidate = i < item.candidates.length;
                return (
                  <li key={c.nodeId} className={`rounded-lg border px-3.5 py-2.5 transition-colors ${d === "linked" ? "border-white/40 bg-white/[0.06]" : d === "dismissed" ? "border-line opacity-45" : "border-line"}`}>
                    <div className="flex items-center gap-3">
                      {isCandidate && <kbd className="hidden h-5 w-5 shrink-0 items-center justify-center rounded border border-line text-[0.66rem] text-mute sm:flex">{i + 1}</kbd>}
                      <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: k.colour }} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[0.88rem] text-white">{c.title}</div>
                        <div className="truncate text-[0.72rem] text-mute">
                          {k.name}{isCandidate && <> · {relationName(c.relation)}{c.edgeId ? ` · ${tx("suggested")}` : ""} · {tx("{p}% match", { p: Math.round(c.confidence * 100) })}</>}
                        </div>
                      </div>
                      {d === "linked" ? <span className="flex items-center gap-1 text-[0.78rem] text-white"><Check size={14} /> {tx("Linked")}</span>
                        : d === "dismissed" ? <span className="text-[0.76rem] text-mute">{tx("Not related")}</span>
                        : <>
                          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => decide(c, "dismissed")}>{tx("Not related")}</Button>
                          <Button size="sm" variant="primary" loading={busy === key} onClick={() => decide(c, "linked")}>{tx("Link")}</Button>
                        </>}
                    </div>
                    {c.rationale && !d && !/^(Semantic similarity|Possible duplicate)/.test(c.rationale) && <p className="mt-1.5 pl-5 text-[0.74rem] leading-relaxed text-mute sm:pl-[3.25rem]">{c.rationale}</p>}
                  </li>
                );
              })}
            </ul>

            <div className="relative mt-3">
              <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={tx("Search for something else to connect it to…")} aria-label={tx("Search for something else to connect it to…")}
                className="w-full rounded-lg border border-line bg-transparent py-2 pl-8 pr-8 text-[0.82rem] text-white outline-none placeholder:text-mute-soft focus:border-line-strong" />
              {find && <button aria-label={tx("Clear")} onClick={() => setFind("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-mute hover:text-white"><X size={13} /></button>}
            </div>

            <div className="mt-6 flex items-center gap-2 border-t border-line pt-4">
              <span className="hidden text-[0.72rem] text-mute-soft sm:inline">{tx("Keys: 1–3 to link, → for next")}</span>
              <Button className="ml-auto" variant="ghost" onClick={finish}>{tx("Finish later")}</Button>
              <Button variant={itemLinks ? "primary" : "secondary"} onClick={next}>{itemLinks ? tx("Next") : tx("Skip")} →</Button>
            </div>
          </div>
        )}
    </Dialog>
  );
}
