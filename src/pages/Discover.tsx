import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bookmark, BookmarkCheck, Compass, RefreshCw, X } from "lucide-react";
import { api } from "@/lib/api";
import { invalidate, useResource } from "@/lib/resource";
import { toast, toastError } from "@/state/ui";
import { useCan } from "@/state/app";
import { Badge, Button, Empty, IconButton, PageHeader, Pulse, cx } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import { tx } from "@/i18n";

/**
 * Discoveries: patterns Orbital found in your own knowledge (recurring topics, links you haven't
 * made, older notes that fit new work, open questions, disagreements, follow-ups). Each says why
 * and links to the items behind it. Built from your data only; no AI needed.
 */
type Ref = { type: string; id: string; label: string; href: string | null };
type Discovery = { id: string; kind: string; title: string; explanation: string; refs: Ref[]; status: string; created_at: string };

const KIND: Record<string, string> = {
  recurring_topic: "Recurring topic",
  unexplored_connection: "Possible connection",
  resurfaced: "Worth revisiting",
  open_question: "Open question",
  contradiction: "Disagreement",
  follow_up: "Follow-up",
};

export function DiscoverPage() {
  const [tab, setTab] = useState<"new" | "saved">("new");
  const { data } = useResource<{ items: Discovery[]; counts: Record<string, number> }>(`/discoveries?status=${tab}`);
  const [busy, setBusy] = useState(false);
  const can = useCan();
  const navigate = useNavigate();
  const refresh = () => invalidate("/discoveries");

  const look = async () => {
    setBusy(true);
    try { const r = await api.post("/discoveries/refresh"); refresh(); toast(r.added ? tx("{n} new discoveries", { n: r.added }) : tx("Nothing new right now")); }
    catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const set = async (d: Discovery, status: string) => { try { await api.patch(`/discoveries/${d.id}`, { status }); refresh(); } catch (e) { toastError(e); } };
  const research = async (d: Discovery) => {
    try { const r = await api.post("/research", { question: d.title }); invalidate("/research"); navigate(`/research/${r.id}`); } catch (e) { toastError(e); }
  };

  return (
    <div className="h-full overflow-y-auto pb-16">
      <PageHeader title={tx("Discoveries")} subtitle={tx("Patterns Orbital found in your own notes, research and questions, with the reason for each and the items behind it.")}
        actions={can.write ? <Button icon={<RefreshCw size={14} className={cx(busy && "animate-spin")} />} onClick={look} disabled={busy}>{tx("Look again")}</Button> : undefined} />
      <div className="mx-auto max-w-[860px] px-8">
        <div className="mb-5 flex gap-1.5" role="tablist">
          {(["new", "saved"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={cx("rounded-full border px-3 py-1 text-[0.8rem]", tab === t ? "border-white bg-white text-black" : "border-line text-mute-bright hover:text-white")}>
              {t === "new" ? tx("New") : tx("Saved")}{data?.counts?.[t] ? ` · ${data.counts[t]}` : ""}
            </button>
          ))}
        </div>
        {!data && <Pulse />}
        {data?.items.length === 0 && (
          <Empty title={tab === "new" ? tx("Nothing to point out yet") : tx("Nothing saved")}>
            {tab === "new" ? tx("As your notes, research and questions grow, Orbital looks for recurring topics, links you haven't made, older notes that fit new work, disagreements and follow-ups.") : tx("Save a discovery to keep it here.")}
          </Empty>
        )}
        <ul className="space-y-3">
          {data?.items.map((d) => (
            <li key={d.id} className="glow-card group rounded-xl border border-line p-4 hover:border-line-strong">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={d.kind === "contradiction" ? "warn" : undefined}>{tx(KIND[d.kind] ?? d.kind)}</Badge>
                    <span className="text-[0.72rem] text-mute-soft">{timeAgo(d.created_at)}</span>
                  </div>
                  <h3 className="mt-2 text-[0.98rem] leading-snug text-white">{d.title}</h3>
                  <p className="mt-1 text-[0.84rem] leading-relaxed text-mute-bright">{d.explanation}</p>
                  {d.refs.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {d.refs.map((r, i) => r.href
                        ? <Link key={i} to={r.href} className="max-w-[16rem] truncate rounded-md border border-line px-2 py-0.5 text-[0.76rem] text-white/85 hover:border-line-strong hover:text-white">{r.label}</Link>
                        : <span key={i} className="max-w-[16rem] truncate rounded-md border border-line px-2 py-0.5 text-[0.76rem] text-mute">{r.label}</span>)}
                    </div>
                  )}
                  {can.write && (d.kind === "open_question" || d.kind === "follow_up") && (
                    <Button size="sm" className="mt-3" icon={<Compass size={13} />} onClick={() => research(d)}>{tx("Research this")}</Button>
                  )}
                </div>
                {can.write && (
                  <div className="flex shrink-0 gap-0.5">
                    <IconButton label={d.status === "saved" ? tx("Move back to New") : tx("Save")} onClick={() => set(d, d.status === "saved" ? "new" : "saved")}>
                      {d.status === "saved" ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
                    </IconButton>
                    {d.status !== "saved" && <IconButton label={tx("Dismiss")} onClick={() => set(d, "dismissed")}><X size={15} /></IconButton>}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
