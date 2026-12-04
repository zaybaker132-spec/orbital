import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, RotateCcw } from "lucide-react";
import { api } from "@/lib/api";
import { invalidate, useResource } from "@/lib/resource";
import { toast, toastError } from "@/state/ui";
import { Button, Empty, PageHeader, Pulse, cx } from "@/components/ui";
import { FLOW_STAGES, FlowStrings, STATUS_WORD } from "@/components/flow/FlowStrings";
import { timeAgo } from "@/lib/format";
import { tx } from "@/i18n";

/**
 * Data Flow: everything Orbital works on in the background (indexing notes, research, learning from
 * conversations…) and the stages each item really went through. Driven only by recorded jobs.
 */
type StageRec = { stage: string; status: string; started_at?: string; finished_at?: string; detail?: string };
type Job = { id: string; kind: string; label: string; action: string; status: string; current_stage: string | null; stages: StageRec[]; link: string | null; error: string | null; created_at: string; started_at: string | null; finished_at: string | null };

const STAGE_DESC: Record<string, string> = {
  input: "Orbital received it",
  extraction: "Its text was read",
  processing: "Split into passages and turned into search vectors",
  classification: "Sorted: kind, tags and topics",
  relationships: "Linked to what you already know",
  storage: "Saved to your knowledge",
  retrieval: "Ready to find in search and chat",
};
const COLOR: Record<string, string> = { completed: "#5ad19a", processing: "#e0a650", failed: "#de4a86", skipped: "rgb(var(--c-mute-soft, 120 120 128))", pending: "rgb(255 255 255 / 0.18)" };

export function FlowPage() {
  const { data } = useResource<{ jobs: Job[]; counts: Record<string, number> }>("/flow");
  const [filter, setFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Live: look again every 2 seconds while the page is open.
  useEffect(() => { const t = setInterval(() => invalidate("/flow"), 2000); return () => clearInterval(t); }, []);
  const all = data?.jobs ?? [];
  const jobs = all.filter((j) => filter === "all" || j.status === filter);
  const selected = all.find((j) => j.id === selectedId) ?? jobs[0] ?? null;
  const active = all.filter((j) => j.status === "processing").length;

  const retry = async (id: string) => {
    try { await api.post(`/flow/${id}/retry`); toast(tx("Trying again")); invalidate("/flow"); } catch (e) { toastError(e); }
  };

  return (
    <div className="h-full overflow-y-auto pb-16">
      <PageHeader title={tx("Data flow")} subtitle={tx("Everything you add travels through seven stages. Every point here is a real item Orbital worked on; nothing is simulated.")} />
      <div className="mx-auto max-w-[1200px] px-8">
        <div className="mb-6 flex flex-wrap gap-x-8 gap-y-3">
          {(["queued", "processing", "completed", "failed"] as const).map((s) => (
            <button key={s} onClick={() => setFilter(filter === s ? "all" : s)} className={cx("text-left transition-opacity", filter !== "all" && filter !== s && "opacity-40")} aria-pressed={filter === s}>
              <div className="text-[1.6rem] font-light leading-none text-white">{data?.counts[s] ?? 0}</div>
              <div className="mt-1 flex items-center gap-1.5 text-[0.74rem] text-mute"><span className="h-1.5 w-1.5 rounded-full" style={{ background: COLOR[s === "queued" ? "pending" : s] }} />{tx(STATUS_WORD[s])}</div>
            </button>
          ))}
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-line bg-black">
          <FlowStrings jobs={all} selectedId={selected?.id ?? null} onSelect={setSelectedId} height={420} />
          <div className="pointer-events-none absolute bottom-3 left-4 right-4 flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-[10px] text-white/50">
            <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#c9c9c4]" />{tx("waiting")}</span>
            <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#e0a650] shadow-[0_0_8px_#e0a650]" />{tx("in progress")}</span>
            <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-white" />{tx("done")}</span>
            <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#de4a86]" />{tx("stopped")}</span>
            <span className="ml-auto">{active ? tx("{n} in progress", { n: active }) : tx("every point is a real item · the strings show the paths")}</span>
          </div>
        </div>

        {!data && <div className="mt-6"><Pulse /></div>}
        {data && all.length === 0 && <div className="mt-8"><Empty title={tx("Nothing has flowed through yet")}>{tx("Write a note, import a file or start research, and watch its journey here, stage by stage.")}</Empty></div>}

        {all.length > 0 && (
          <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,400px)_1fr]">
            <section aria-label={tx("Recent work")}>
              <h2 className="label mb-3">{tx("Recent work")} · {tx("last 7 days")}</h2>
              <ul className="divide-y divide-line border-y border-line">
                {jobs.length === 0 && <li className="py-6 text-center text-[0.82rem] text-mute">{tx("Nothing with this status.")}</li>}
                {jobs.map((j) => (
                  <li key={j.id}>
                    <button onClick={() => setSelectedId(j.id)} className={cx("flex w-full items-center gap-3 px-2 py-2.5 text-left transition-colors", selected?.id === j.id ? "bg-white/[0.06]" : "hover:bg-white/[0.03]")}>
                      <Ticks stages={j.stages} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[0.86rem] text-white/90">{j.label}</div>
                        <div className="text-[0.72rem] text-mute">{tx(j.action)} · {timeAgo(j.created_at)}</div>
                      </div>
                      <span className="shrink-0 text-[0.72rem]" style={{ color: COLOR[j.status === "queued" ? "pending" : j.status] }}>{tx(STATUS_WORD[j.status] ?? j.status)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            {selected && <Journey job={selected} onRetry={retry} />}
          </div>
        )}
      </div>
    </div>
  );
}

function Ticks({ stages }: { stages: StageRec[] }) {
  return (
    <div className="flex gap-[3px]" aria-hidden>
      {FLOW_STAGES.map((s) => {
        const st = stages.find((x) => x.stage === s.key)?.status ?? "pending";
        return <span key={s.key} className={cx("h-3 w-[3px] rounded-full", st === "processing" && "animate-pulse")} style={{ background: COLOR[st] }} />;
      })}
    </div>
  );
}

function Journey({ job, onRetry }: { job: Job; onRetry: (id: string) => void }) {
  const ms = (a?: string | null, b?: string | null) => (a && b ? Math.max(0, Date.parse(b) - Date.parse(a)) : null);
  const fmt = (n: number | null) => (n === null ? "" : n < 1000 ? `${n} ms` : `${(n / 1000).toFixed(1)} s`);
  const total = useMemo(() => fmt(ms(job.started_at, job.finished_at)), [job]);
  return (
    <section aria-label={tx("Journey")}>
      <div className="mb-4 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="label">{tx("Journey")}</h2>
          {job.link ? <Link to={job.link} className="mt-1 block text-[1.2rem] font-light leading-snug text-white hover:underline">{job.label}</Link> : <div className="mt-1 text-[1.2rem] font-light text-white">{job.label}</div>}
          <div className="mt-1 text-[0.74rem] text-mute">{tx(job.action)} · {timeAgo(job.created_at)}{total && ` · ${tx("took {t}", { t: total })}`}</div>
          {job.error && <p className="mt-2 text-[0.82rem] text-[#e0a650]">{job.error}</p>}
        </div>
        {job.status === "failed" && <Button size="sm" variant="ghost" icon={<RotateCcw size={12} />} onClick={() => onRetry(job.id)}>{tx("Try again")}</Button>}
      </div>
      <ol className="relative space-y-1">
        <span className="absolute bottom-3 left-[11px] top-3 border-l border-dashed border-line-strong" aria-hidden />
        {FLOW_STAGES.map((s, i) => {
          const st = job.stages.find((x) => x.stage === s.key) ?? { stage: s.key, status: "pending" };
          return (
            <li key={s.key} className="relative flex gap-4 py-2">
              <span className="relative z-10 mt-0.5 flex h-[23px] w-[23px] shrink-0 items-center justify-center rounded-full border bg-black" style={{ borderColor: COLOR[st.status] }}>
                {st.status === "completed" ? <Check size={11} style={{ color: COLOR.completed }} /> : <span className={cx("h-1.5 w-1.5 rounded-full", st.status === "processing" && "animate-pulse")} style={{ background: COLOR[st.status] }} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[0.66rem] text-mute-soft">{String(i + 1).padStart(2, "0")}</span>
                  <span className="text-[0.86rem] text-white">{tx(s.label)}</span>
                  <span className="font-mono text-[0.66rem] text-mute-soft">{fmt(ms(st.started_at, st.finished_at))}</span>
                  <span className="ml-auto text-[0.72rem]" style={{ color: COLOR[st.status] }}>{tx(STAGE_STATUS[st.status] ?? st.status)}</span>
                </div>
                <p className="mt-0.5 text-[0.78rem] text-mute">{st.detail ?? tx(STAGE_DESC[s.key])}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
const STAGE_STATUS: Record<string, string> = { completed: "Done", processing: "In progress", failed: "Stopped here", skipped: "Not needed", pending: "Waiting" };
