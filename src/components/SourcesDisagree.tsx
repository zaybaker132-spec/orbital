import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Check, FlaskConical, Undo2 } from "lucide-react";
import { api } from "@/lib/api";
import { invalidate, useResource } from "@/lib/resource";
import { toastError } from "@/state/ui";
import { Button } from "@/components/ui";
import { useKindColour } from "@/components/LinkUp";
import { timeAgo } from "@/lib/format";
import { tx } from "@/i18n";

/**
 * Sources disagree: pairs of things in your knowledge that can't both be true, side by side, with the
 * words that differ highlighted and a red line between them. Two kinds come in:
 *  - memories the daily maintenance check found in conflict, where you keep the right one (the other is
 *    archived, and Undo brings it back), or say both are right;
 *  - connections marked "contradicts" between any two items, which you can investigate in the
 *    contradiction lab, confirm, or say aren't a conflict.
 */

type Side = { title: string; text: string; kind: string; when?: string; href?: string };
type Pair = {
  key: string; source: "memory" | "edge"; id: string; a: Side; b: Side; reason: string;
  status?: string; suggestedKeep?: "a" | "b" | null;
};

const NEG = /^(not|never|no|none|don't|doesn't|didn't|won't|isn't|aren't|wasn't|cannot|can't|cancel(l)?ed|delayed|postponed|dropped|stopped)$/i;
const MONTHS = /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;
const norm = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}$€£]+|[^\p{L}\p{N}%]+$/gu, "");
const unwiki = (t: string) => t.replace(/\[\[([^\]|]+)(\|[^\]]*)?\]\]/g, "$1");
const signal = (w: string) => /\d/.test(w) || NEG.test(w) || MONTHS.test(w);

/** Wrap the figures, dates and negations in `text` that the other side doesn't share. */
function highlight(text: string, other: string): ReactNode {
  const theirs = new Set(other.split(/\s+/).map(norm).filter(Boolean));
  return text.split(/(\s+)/).map((tok, i) => {
    const w = norm(tok);
    return w && signal(w) && !theirs.has(w) ? <mark key={i} className="rounded-[3px] bg-[#ff4d4f]/20 px-0.5 text-[#ff8a8b] [.light_&]:bg-[#e3262c]/12 [.light_&]:text-[#b3141a]">{tok}</mark> : <Fragment key={i}>{tok}</Fragment>;
  });
}

function Card({ side, other, action, picked }: { side: Side; other: Side; action?: ReactNode; picked?: "kept" | "dropped" }) {
  const kind = useKindColour()(side.kind);
  return (
    <div className={`flex min-w-0 flex-col rounded-xl border px-4 py-3.5 transition-all duration-500 ${picked === "kept" ? "border-white/50 bg-white/[0.05]" : picked === "dropped" ? "border-line opacity-35" : "border-line"}`}>
      <div className="flex items-center gap-2 text-[0.7rem] text-mute">
        <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: kind.colour }} />
        <span className="truncate">{kind.name}{side.when ? ` · ${timeAgo(side.when)}` : ""}</span>
      </div>
      {side.href ? <Link to={side.href} className="mt-1 truncate text-[0.88rem] text-white hover:underline">{side.title}</Link> : side.title && <div className="mt-1 truncate text-[0.88rem] text-white">{side.title}</div>}
      <p className="mt-1.5 line-clamp-4 text-[0.84rem] leading-relaxed text-mute-bright">{highlight(unwiki(side.text), `${other.title} ${unwiki(other.text)}`)}</p>
      {action && <div className="mt-auto pt-3">{action}</div>}
    </div>
  );
}

/** The red dashed line between the two cards, broken by a pill; the reason and actions sit below it. */
function Between({ reason, wide, children }: { reason: string; wide: boolean; children?: ReactNode }) {
  const line = (flip: boolean) => wide && (
    <span className={`flex min-w-0 flex-1 items-center ${flip ? "flex-row-reverse" : ""}`} aria-hidden="true">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff4d4f]" />
      <svg className="h-2 w-full min-w-0 flex-1" preserveAspectRatio="none" viewBox="0 0 100 8">
        <line x1="0" y1="4" x2="100" y2="4" stroke="#ff4d4f" strokeWidth="1.4" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" className="sd-line" />
      </svg>
    </span>
  );
  return (
    <div className={`flex flex-col items-center justify-center gap-2 ${wide ? "" : "py-2"}`}>
      <div className={`flex w-full items-center justify-center gap-1.5 ${wide ? "px-2" : ""}`}>
        {line(false)}
        <span className="shrink-0 whitespace-nowrap rounded-full border border-[#ff4d4f]/50 px-2.5 py-1 text-[0.7rem] font-medium text-[#ff6b6d] [.light_&]:text-[#c8171d]">{tx("Sources disagree")}</span>
        {line(true)}
      </div>
      {reason && <p className="max-w-[184px] text-center text-[0.7rem] leading-snug text-mute">{reason}</p>}
      {children && <div className="flex flex-wrap justify-center gap-1">{children}</div>}
    </div>
  );
}

export function SourcesDisagree() {
  const { data: m } = useResource<{ suggestions: any[] }>("/maintenance");
  const { data: g } = useResource<{ contradictions: any[] }>("/growth/maintenance");
  const navigate = useNavigate();
  const [done, setDone] = useState<Record<string, { keep: "a" | "b" | "both" | "dismissed"; undo?: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  // Side by side when the section has room for it (the window can be wide while the column is narrow).
  const ref = useRef<HTMLElement>(null);
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWide(el.clientWidth >= 640));
    ro.observe(el);
    return () => ro.disconnect();
  });
  if (!m || !g) return null;

  const pairs: Pair[] = [
    ...m.suggestions.filter((s) => s.kind === "conflicting_memories" && s.status === "open" && s.items?.length === 2).map((s): Pair => ({
      key: `m:${s.id}`, source: "memory", id: s.id, reason: s.reason ?? "", suggestedKeep: s.proposal?.keep ?? null,
      a: { title: "", text: s.items[0].text, kind: "memory", when: s.items[0].meta?.updated_at },
      b: { title: "", text: s.items[1].text, kind: "memory", when: s.items[1].meta?.updated_at },
    })),
    ...g.contradictions.map((c): Pair => ({
      key: `e:${c.id}`, source: "edge", id: c.id, reason: c.rationale ?? "", status: c.status,
      a: { title: c.a_title, text: c.a_summary ?? "", kind: c.a_kind ?? "other", href: `/connections?node=${c.a_id}` },
      b: { title: c.b_title, text: c.b_summary ?? "", kind: c.b_kind ?? "other", href: `/connections?node=${c.b_id}` },
    })),
  ];
  // Resolved pairs stay on screen for this visit, so the result (and Undo) stays visible.
  const live = pairs;
  if (!live.length) return null;
  const shown = all ? live : live.slice(0, 3);

  const run = async (p: Pair, fn: () => Promise<any>, result: { keep: "a" | "b" | "both" | "dismissed"; undo?: string }) => {
    setBusy(p.key);
    try { await fn(); setDone((d) => ({ ...d, [p.key]: result })); }
    catch (e) { toastError(e); } finally { setBusy(null); }
  };
  const keep = (p: Pair, k: "a" | "b" | "both") => run(p, () => api.post(`/maintenance/${p.id}/apply`, { action: "resolve", keep: k }), { keep: k, undo: p.id });
  const undo = async (p: Pair) => {
    setBusy(p.key);
    try {
      await api.post(`/maintenance/${p.id}/undo`);
      setDone((d) => { const x = { ...d }; delete x[p.key]; return x; });
      invalidate("/memories");
    } catch (e) { toastError(e); } finally { setBusy(null); }
  };
  const edge = (p: Pair, status: "confirmed" | "rejected") => run(p, () => api.patch(`/edges/${p.id}`, { status }), { keep: status === "rejected" ? "dismissed" : "both" })
    .then(() => invalidate("/graph"));
  const investigate = async (p: Pair) => {
    try { const r = await api.post(`/edges/${p.id}/investigate`); invalidate("/research"); navigate(`/research/${r.id}`); } catch (e) { toastError(e); }
  };
  const open = live.filter((p) => !done[p.key]).length;

  return (
    <section ref={ref} id="disagree" className="mt-10 scroll-mt-6">
      <div className="flex items-baseline gap-3">
        <h2 className="label">{tx("Sources disagree")}</h2>
        {open > 0 && <span className="rounded-full bg-[#ff4d4f]/15 px-2 py-0.5 text-[0.68rem] tabular-nums text-[#ff6b6d]">{open}</span>}
      </div>
      <p className="mt-1.5 max-w-2xl text-[0.8rem] leading-relaxed text-mute">
        {tx("Things in your knowledge that can't both be true. Orbital highlights what differs; you decide which is right, and answers use your choice from then on.")}
      </p>
      <ul className="mt-5 space-y-4">
        {shown.map((p) => {
          const d = done[p.key];
          const pickedA = d ? (d.keep === "a" ? "kept" : d.keep === "b" ? "dropped" : undefined) : undefined;
          const pickedB = d ? (d.keep === "b" ? "kept" : d.keep === "a" ? "dropped" : undefined) : undefined;
          const keepBtn = (k: "a" | "b") => p.source === "memory" && !d && (
            <Button size="sm" variant={p.suggestedKeep === k ? "primary" : "secondary"} loading={busy === p.key} onClick={() => keep(p, k)}>
              {p.suggestedKeep === k ? tx("Keep this · likely current") : tx("Keep this")}
            </Button>
          );
          return (
            <li key={p.key} className={`grid items-stretch ${wide ? "grid-cols-[minmax(0,1fr)_200px_minmax(0,1fr)]" : "gap-2"}`}>
              <Card side={p.a} other={p.b} picked={pickedA} action={keepBtn("a")} />
              <Between reason={d ? "" : p.reason} wide={wide}>
                {d ? (
                  <div className="flex flex-col items-center gap-1.5 text-center">
                    <span className="flex items-center gap-1 text-[0.76rem] text-white"><Check size={13} />
                      {d.keep === "both" ? (p.source === "edge" ? tx("Conflict confirmed") : tx("Kept both")) : d.keep === "dismissed" ? tx("Not a conflict") : tx("Resolved; the other was archived")}
                    </span>
                    {d.undo && d.keep !== "both" && <button onClick={() => undo(p)} className="flex items-center gap-1 text-[0.72rem] text-mute hover:text-white"><Undo2 size={11} /> {tx("Undo")}</button>}
                  </div>
                ) : p.source === "memory" ? (
                  <Button size="sm" variant="ghost" disabled={busy === p.key} onClick={() => keep(p, "both")}>{tx("Both are right")}</Button>
                ) : (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => investigate(p)}><FlaskConical size={12} /> {tx("Investigate")}</Button>
                    {p.status === "suggested" && <Button size="sm" variant="ghost" disabled={busy === p.key} onClick={() => edge(p, "confirmed")}>{tx("Confirm")}</Button>}
                    <Button size="sm" variant="ghost" disabled={busy === p.key} onClick={() => edge(p, "rejected")}>{tx("Not a conflict")}</Button>
                  </>
                )}
              </Between>
              <Card side={p.b} other={p.a} picked={pickedB} action={keepBtn("b")} />
            </li>
          );
        })}
      </ul>
      {live.length > 3 && (
        <button onClick={() => setAll((x) => !x)} className="mt-3 text-[0.78rem] text-mute hover:text-white">
          {all ? tx("Show fewer") : tx("Show all {n}", { n: live.length })}
        </button>
      )}
    </section>
  );
}
