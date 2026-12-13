import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useResource } from "@/lib/resource";
import { useLightTheme } from "@/lib/theme";
import { tn, tx } from "@/i18n";

/**
 * Every node in the workspace's knowledge graph around a ring, grouped and coloured by kind.
 * Each node's bar is how often it's been opened; the lines inside are its real connections.
 * Typing a question lights up the notes whose words match and the notes they connect to:
 * the material Orbital has to work with when answering it.
 */

type Node = { id: string; kind: string; title: string; summary: string | null; access_count: number; ref_type?: string | null; ref_id?: string | null };
type Edge = { id: string; source_id: string; target_id: string; status: string };

// The Core's palette, as on the Connections page; light mode uses deeper steps of the same hues.
export const KINDS: [string, string, string, string][] = [
  ["concept", "Concepts", "#ff2bd6", "#c81f95"],
  ["note", "Notes", "#1fd0ff", "#0891b2"],
  ["document", "Documents", "#2f7dff", "#2563eb"],
  ["memory", "Memories", "#b02bff", "#8b2fe0"],
  ["finding", "Findings", "#ffd23a", "#b07800"],
  ["research", "Research", "#ff9a1a", "#d9600a"],
  ["project", "Projects", "#a6ff2e", "#4f8a00"],
  ["opportunity", "Opportunities", "#ff5a1f", "#d63a0a"],
  ["other", "Other", "#9ca3af", "#6b7280"],
];
const MAX_NODES = 160;
const R0 = 248, RL = 258, RB = 384, BL = 106, HUB = 74;
const TAU = Math.PI * 2;
const pt = (a: number, r: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];

export function KnowledgeRing({ suggestions = [] }: { suggestions?: string[] }) {
  const { data } = useResource<{ nodes: Node[]; edges: Edge[] }>("/graph");
  const light = useLightTheme();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const figRef = useRef<HTMLDivElement>(null);

  const layout = useMemo(() => {
    if (!data) return null;
    const degree = new Map<string, number>();
    for (const e of data.edges) for (const id of [e.source_id, e.target_id]) degree.set(id, (degree.get(id) ?? 0) + 1);
    // Keep the most used and most connected notes when there are too many to label.
    const picked = [...data.nodes]
      .sort((a, b) => (b.access_count + (degree.get(b.id) ?? 0) * 2) - (a.access_count + (degree.get(a.id) ?? 0) * 2))
      .slice(0, MAX_NODES);
    const kindIndex = (k: string) => { const i = KINDS.findIndex((x) => x[0] === k); return i < 0 ? KINDS.length - 1 : i; };
    picked.sort((a, b) => kindIndex(a.kind) - kindIndex(b.kind) || a.title.localeCompare(b.title));
    const groups = new Set(picked.map((n) => kindIndex(n.kind))).size;
    const GAP = picked.length > 60 ? 1.6 : 1;
    const slots = picked.length + groups * GAP;
    let slot = GAP / 2, prev = -1;
    const items = picked.map((n) => {
      const ki = kindIndex(n.kind);
      if (prev !== -1 && ki !== prev) slot += GAP;
      prev = ki;
      const a = (slot / slots) * TAU - Math.PI / 2;
      slot += 1;
      return { n, ki, a, links: [] as number[] };
    });
    const index = new Map(items.map((it, i) => [it.n.id, i]));
    const links: { a: number; b: number; confirmed: boolean }[] = [];
    for (const e of data.edges) {
      const a = index.get(e.source_id), b = index.get(e.target_id);
      if (a === undefined || b === undefined || a === b) continue;
      items[a].links.push(links.length); items[b].links.push(links.length);
      links.push({ a, b, confirmed: e.status === "confirmed" });
    }
    const maxUsed = Math.max(1, ...items.map((it) => it.n.access_count));
    return { items, links, maxUsed, slots, total: data.nodes.length };
  }, [data]);

  // Notes whose words match the question, plus the notes they connect to.
  const lit = useMemo(() => {
    const out = new Map<number, "match" | "near">();
    if (!layout) return out;
    const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
    if (!words.length) return out;
    const scored = layout.items
      .map((it, i) => {
        const hay = `${it.n.title} ${it.n.summary ?? ""}`.toLowerCase();
        return { i, s: words.reduce((a, w) => a + (it.n.title.toLowerCase().includes(w) ? 3 : hay.includes(w) ? 1 : 0), 0) };
      })
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 24);
    for (const { i } of scored) out.set(i, "match");
    for (const { i } of scored) for (const li of layout.items[i].links) {
      const l = layout.links[li], other = l.a === i ? l.b : l.a;
      if (!out.has(other) && out.size < 48) out.set(other, "near");
    }
    return out;
  }, [q, layout]);

  // Draw the rays in again whenever the set of lit notes changes.
  const [rayKey, setRayKey] = useState(0);
  useEffect(() => setRayKey((k) => k + 1), [lit]);

  if (!layout || layout.items.length < 3) return null;
  const { items, links, maxUsed, slots } = layout;
  const colour = (ki: number) => (light ? KINDS[ki][3] : KINDS[ki][2]);
  const bw = Math.min(12, (TAU * RB / slots) * 0.62);
  const showLabels = items.length <= MAX_NODES;
  const fontSize = items.length > 110 ? 7.4 : 8.6;
  const maxChars = items.length > 110 ? 26 : 22;
  const hoverLinks = hover ? new Set(items[hover.i].links) : null;
  const active = lit.size > 0;
  const kindsShown = [...new Set(items.map((it) => it.ki))].sort((a, b) => a - b);
  // The documents that matched best (in score order) travel with the question, so the answer reads them in full.
  const attachable = [...lit.entries()].filter(([, v]) => v === "match").map(([i]) => items[i].n)
    .filter((n) => n.ref_type === "document" && n.ref_id).slice(0, 5);
  const ask = () => {
    const question = q.trim();
    if (question.length < 3) return;
    navigate("/", { state: { ask: question, attach: attachable.map((n) => ({ id: n.ref_id!, title: n.title })) } });
  };
  const litList = [...lit.keys()].sort((a, b) => items[a].ki - items[b].ki || (lit.get(a) === "match" ? -1 : 1));

  return (
    <section className="mt-10">
      <h2 className="label">{tx("Your knowledge, all at once")}</h2>
      <p className="mt-1.5 max-w-2xl text-[0.8rem] leading-relaxed text-mute">
        {tx("Each line around the ring is something in this workspace; its bar shows how often it's been opened, and the lines inside are its connections. Type a question to light up what matches and what it links to.")}
      </p>
      <div className="mt-5 grid items-center gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div ref={figRef} className="relative">
          <svg viewBox="-500 -500 1000 1000" className="block h-auto w-full overflow-visible" role="img"
            aria-label={tx("A ring of {n} items from your knowledge graph, grouped by kind.", { n: items.length })}>
            <circle r={498} className="fill-white/[0.03] stroke-line" />
            <g>
              {links.map((l, li) => {
                const A = items[l.a], B = items[l.b];
                const [x1, y1] = pt(A.a, R0), [x2, y2] = pt(B.a, R0);
                const on = active && lit.has(l.a) && lit.has(l.b);
                const hot = hoverLinks?.has(li);
                return (
                  <path key={li} d={`M${x1},${y1} Q${(x1 + x2) * 0.18},${(y1 + y2) * 0.18} ${x2},${y2}`} fill="none"
                    stroke={on || hot ? colour(A.ki) : "currentColor"} strokeDasharray={l.confirmed ? undefined : "3 4"}
                    className="text-mute-soft transition-[opacity,stroke] duration-500"
                    strokeWidth={hot ? 1.4 : on ? 1 : 0.6} opacity={hot ? 0.95 : on ? 0.8 : active ? 0.1 : 0.25} />
                );
              })}
            </g>
            <g key={rayKey}>
              {litList.map((i, k) => {
                const it = items[i];
                const [x, y] = pt(it.a, R0), [cx, cy] = pt(it.a + 0.5, 150), [ex, ey] = pt(it.a, HUB);
                return (
                  <path key={it.n.id} d={`M${x},${y} Q${cx},${cy} ${ex},${ey}`} pathLength={1} fill="none" stroke={colour(it.ki)}
                    strokeWidth={lit.get(i) === "match" ? 1.4 : 0.8} opacity={lit.get(i) === "match" ? 0.9 : 0.55}
                    className="ring-ray" style={{ animationDelay: `${Math.min(k, 30) * 0.03}s` }} />
                );
              })}
            </g>
            <circle r={R0} fill="none" className="stroke-line-strong" />
            {items.map((it, i) => {
              const deg = (it.a * 180) / Math.PI, flip = Math.cos(it.a) < 0;
              const [bx1, by1] = pt(it.a, RB), [bx2, by2] = pt(it.a, RB + 8 + (it.n.access_count / maxUsed) * (BL - 8));
              const [hx1, hy1] = pt(it.a, R0), [hx2, hy2] = pt(it.a, RB + BL);
              const state = lit.get(i);
              const dim = active && !state && hover?.i !== i;
              const name = it.n.title.length > maxChars ? it.n.title.slice(0, maxChars - 1) + "…" : it.n.title;
              return (
                <g key={it.n.id} className="cursor-pointer">
                  <line x1={bx1} y1={by1} x2={bx2} y2={by2} strokeWidth={bw}
                    stroke={state || !active ? colour(it.ki) : "currentColor"}
                    className="text-mute-soft transition-[opacity,stroke] duration-500"
                    opacity={state === "match" ? 1 : state === "near" ? 0.7 : active ? 0.35 : 0.5} />
                  {showLabels && (
                    <text transform={`rotate(${flip ? deg + 180 : deg})`} x={flip ? -RL : RL} y={3} textAnchor={flip ? "end" : "start"}
                      className={`hidden fill-current font-mono uppercase transition-opacity duration-300 sm:block ${state || hover?.i === i ? "text-white" : "text-mute-soft"}`}
                      style={{ fontSize, letterSpacing: "0.02em" }} opacity={dim ? 0.45 : 1}>{name}</text>
                  )}
                  <line x1={hx1} y1={hy1} x2={hx2} y2={hy2} stroke="transparent" strokeWidth={Math.max(14, bw * 1.6)}
                    onPointerEnter={(e) => place(i, e)} onPointerMove={(e) => place(i, e)} onPointerLeave={() => setHover(null)}
                    onClick={() => navigate(`/connections?node=${it.n.id}`)} />
                </g>
              );
            })}
            <circle r={HUB} className="fill-black stroke-line-strong" />
            <text y={8} textAnchor="middle" className="fill-current font-sans font-bold text-white" style={{ fontSize: 46, letterSpacing: "-0.04em" }}>
              {active ? lit.size : layout.total}
            </text>
            <text y={32} textAnchor="middle" className="fill-current text-mute" style={{ fontSize: 13 }}>
              {active ? tx("lit up") : tx("in your graph")}
            </text>
          </svg>
          {hover && (
            <div className="pointer-events-none absolute z-10 max-w-[240px] rounded-lg border border-line-strong bg-black px-3 py-2 text-[0.76rem] text-mute shadow-xl"
              style={{ left: hover.x, top: hover.y }}>
              <b className="mb-0.5 block font-medium text-white">{items[hover.i].n.title}</b>
              {tx(KINDS[items[hover.i].ki][1])} · {tn(items[hover.i].n.access_count, "opened once", "opened {n} times")} · {tn(items[hover.i].links.length, "{n} connection", "{n} connections")}
            </div>
          )}
        </div>

        <div>
          <form onSubmit={(e) => { e.preventDefault(); ask(); }} className="relative">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx("Ask about something…")} aria-label={tx("Ask about something…")}
              className="w-full rounded-xl border border-line bg-transparent py-3 pl-4 pr-[7.5rem] text-[0.9rem] text-white outline-none transition-colors placeholder:text-mute-soft focus:border-line-strong" />
            {q.trim().length >= 3 && (
              <button type="submit" title={tx("Ask Orbital, with the matching notes attached")}
                className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[0.78rem] font-medium text-black transition-opacity hover:opacity-90">
                {tx("Ask Orbital")} <span aria-hidden="true">→</span>
              </button>
            )}
          </form>
          {suggestions.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {suggestions.slice(0, 4).map((s) => (
                <button key={s} type="button" onClick={() => setQ(s)}
                  className="rounded-full border border-line px-3 py-1 text-[0.74rem] text-mute transition-colors hover:border-line-strong hover:text-white">
                  {s.slice(0, 40)}
                </button>
              ))}
            </div>
          )}
          <p className="mt-4 text-[0.82rem] text-mute" aria-live="polite">
            {!q.trim() ? tx("Hover the ring to see connections; click to open one.")
              : active ? tx("{n} matches and {m} connected items.", { n: [...lit.values()].filter((v) => v === "match").length, m: [...lit.values()].filter((v) => v === "near").length })
              : tx("Nothing in your graph matches that yet.")}
          </p>
          {active && attachable.length > 0 && (
            <p className="mt-1 text-[0.74rem] text-mute-soft">{tn(attachable.length, "Asking attaches the best-matching document.", "Asking attaches the {n} best-matching documents.")}</p>
          )}
          {active && (
            <ul className="mt-3 max-h-[260px] columns-2 gap-4 overflow-y-auto text-[0.8rem]">
              {litList.map((i) => (
                <li key={items[i].n.id} className="break-inside-avoid py-0.5">
                  <button type="button" onClick={() => navigate(`/connections?node=${items[i].n.id}`)}
                    className={`flex w-full items-center gap-2 text-left hover:text-white ${lit.get(i) === "match" ? "text-white" : "text-mute-bright"}`}>
                    <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: colour(items[i].ki) }} />
                    <span className="truncate">{items[i].n.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <ul className="mt-5 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-line pt-4 text-[0.74rem] text-mute">
            {kindsShown.map((ki) => (
              <li key={ki} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: colour(ki) }} />{tx(KINDS[ki][1])}</li>
            ))}
          </ul>
          {layout.total > items.length && (
            <p className="mt-3 text-[0.72rem] text-mute-soft">{tx("Showing the {n} most used and connected of {total}.", { n: items.length, total: layout.total })}</p>
          )}
        </div>
      </div>
    </section>
  );

  function place(i: number, e: React.PointerEvent) {
    const r = figRef.current?.getBoundingClientRect();
    if (!r) return;
    let x = e.clientX - r.left + 14;
    if (x + 240 > r.width) x = e.clientX - r.left - 254;
    setHover({ i, x: Math.max(0, x), y: e.clientY - r.top + 14 });
  }
}
