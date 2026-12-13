import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlertTriangle, Brain, Check, CheckCircle2, CircleDashed, FileText, FolderKanban, Hash, History, ListPlus, Pencil, Plus,
  RefreshCw, Scale, Sparkles, ThumbsUp, Trash2, Undo2, Wrench, X,
} from "lucide-react";
import { api } from "@/lib/api";
import { invalidate, useResource } from "@/lib/resource";
import { useApp, useCan } from "@/state/app";
import { toast, toastError } from "@/state/ui";
import { Button, Dialog, IconButton, Input, Pulse, Select, Textarea, cx } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import { NotFoundPage } from "./NotFound";
import { tn, tx } from "@/i18n";

type Kind = "good" | "bad" | "work";
type Evidence = { type: string; id: string; title: string };
type Point = {
  id: string; kind: Kind; text: string; detail: string; evidence: Evidence[]; status: "open" | "done" | "dismissed" | "suggested";
  origin: "ai" | "user"; review?: { verdict: "supported" | "questionable" | "unsupported"; note: string }; fresh?: boolean; taskId?: string;
};
type SubjectType = "workspace" | "project" | "document" | "topic";

/** The three sides of a thesis. Colour always comes with an icon and a word, never alone. */
export const SIDES: Record<Kind, { label: string; short: string; icon: typeof ThumbsUp; text: string; dot: string; ring: string; empty: string }> = {
  good: { label: "What's good", short: "good", icon: ThumbsUp, text: "text-emerald-300 [.light_&]:text-emerald-700", dot: "bg-emerald-400 [.light_&]:bg-emerald-600", ring: "border-emerald-300/20 [.light_&]:border-emerald-700/25", empty: "Nothing here yet." },
  bad: { label: "What's bad", short: "bad", icon: AlertTriangle, text: "text-rose-300 [.light_&]:text-rose-700", dot: "bg-rose-400 [.light_&]:bg-rose-600", ring: "border-rose-300/20 [.light_&]:border-rose-700/25", empty: "No problems listed." },
  work: { label: "Needs work", short: "to do", icon: Wrench, text: "text-amber-200 [.light_&]:text-amber-700", dot: "bg-amber-300 [.light_&]:bg-amber-600", ring: "border-amber-300/20 [.light_&]:border-amber-700/25", empty: "Nothing to do yet." },
};
const KINDS: Kind[] = ["good", "bad", "work"];
const SUBJECT_ICON: Record<SubjectType, typeof Brain> = { workspace: Brain, project: FolderKanban, document: FileText, topic: Hash };
const VERDICT = {
  supported: { label: "Backed by your notes", cls: "text-emerald-300 [.light_&]:text-emerald-700", icon: CheckCircle2 },
  questionable: { label: "Questionable", cls: "text-amber-200 [.light_&]:text-amber-700", icon: AlertTriangle },
  unsupported: { label: "Nothing backs this", cls: "text-rose-300 [.light_&]:text-rose-700", icon: X },
} as const;

const subjectLink = (t: any) => t.subject_type === "project" ? `/projects/${t.subject_id}` : t.subject_type === "document" ? `/knowledge/${t.subject_id}`
  : t.subject_type === "topic" ? `/search?q=${encodeURIComponent(t.subject_label)}` : "/core";
const subjectName = (t: any) => t.subject_type === "workspace" ? tx("Your whole workspace") : t.subject_label;

function useWidth<T extends HTMLElement>() {
  const [w, setW] = useState(0);
  const ro = useRef<ResizeObserver | null>(null);
  // A callback ref, so measuring starts whenever the element appears (it mounts after loading).
  const ref = useCallback((el: T | null) => {
    ro.current?.disconnect();
    if (!el) return;
    ro.current = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.current.observe(el);
  }, []);
  return [ref, w] as const;
}

export function Counts({ counts, className }: { counts: Record<Kind, number>; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2.5", className)} aria-label={tx("{g} good, {b} bad, {w} to do", { g: counts.good, b: counts.bad, w: counts.work })}>
      {KINDS.map((k) => <span key={k} className="inline-flex items-center gap-1" title={tx(SIDES[k].label)}><i className={cx("h-1.5 w-1.5 rounded-full", SIDES[k].dot)} />{counts[k]}</span>)}
    </span>
  );
}

export function ThesesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: list } = useResource<any[]>("/theses");
  const [ref, w] = useWidth<HTMLDivElement>();
  // When the page is narrow (a small window with the side panel open), the list folds into a bar on top.
  const narrow = w > 0 && w < 760;
  const content = <div className="min-w-0 flex-1 overflow-y-auto">{id ? <ThesisDetail key={id} id={id} /> : <NewThesis />}</div>;
  if (narrow) return (
    <div ref={ref} className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-4 py-2.5">
        <Scale size={15} className="shrink-0 text-mute" />
        <h1 className="shrink-0 text-[0.95rem] font-normal">{tx("Theses")}</h1>
        {!!list?.length && (
          <Select label={tx("Theses")} value={id ?? ""} onChange={(v) => navigate(v ? `/theses/${v}` : "/theses")} className="min-w-0 flex-1"
            options={[{ value: "", label: tx("New thesis") }, ...list.map((t) => ({ value: t.id, label: t.title }))]} />
        )}
        {id && <Link to="/theses" className="ml-auto shrink-0"><Button size="sm" variant="secondary" icon={<Plus size={13} />}>{tx("New thesis")}</Button></Link>}
      </div>
      {content}
    </div>
  );
  return (
    <div ref={ref} className="flex h-full">
      <div className="flex w-[290px] shrink-0 flex-col border-r border-line">
        <div className="px-5 pb-3 pt-6">
          <h1 className="text-[1.05rem] font-normal">{tx("Theses")}</h1>
          <p className="mt-0.5 text-[0.78rem] text-mute">{tx("What's good, what's bad, and what needs work.")}</p>
        </div>
        <div className="px-3"><Link to="/theses"><Button variant="secondary" className="w-full" icon={<Plus size={14} />}>{tx("New thesis")}</Button></Link></div>
        <ul className="mt-3 min-h-0 flex-1 space-y-px overflow-y-auto px-3 pb-4">
          {list?.length === 0 && <li className="px-2 py-2 text-[0.8rem] text-mute">{tx("No theses yet.")}</li>}
          {list?.map((t) => {
            const Icon = SUBJECT_ICON[t.subject_type as SubjectType] ?? Brain;
            return (
              <li key={t.id}>
                <Link to={`/theses/${t.id}`} className={cx("block rounded-lg px-3 py-2 transition-colors", t.id === id ? "bg-white/[0.07]" : "hover:bg-white/[0.04]")}>
                  <div className="line-clamp-2 text-[0.84rem] leading-snug text-white/90">{t.title}</div>
                  <div className="mt-1 flex items-center gap-1.5 text-[0.7rem] text-mute">
                    <Icon size={11} className="shrink-0" /><span className="truncate">{subjectName(t)}</span>
                    <Counts counts={t.counts} className="ml-auto shrink-0" />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
      {content}
    </div>
  );
}

// ── Writing a new one ──────────────────────────────────────────────────────

const WRITING_STEPS = ["Gathering what you've saved", "Reading your notes and tasks", "Weighing what's working", "Looking for what's slipping", "Writing it up"];

function Writing({ ai }: { ai: boolean }) {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((x) => Math.min(x + 1, WRITING_STEPS.length - 1)), 2600); return () => clearInterval(t); }, []);
  return (
    <div className="mx-auto flex max-w-[520px] flex-col items-center px-8 pt-28 text-center" role="status" aria-live="polite">
      <div className="flex gap-1.5" aria-hidden>{KINDS.map((k, n) => <i key={k} className={cx("h-2 w-2 animate-pulse rounded-full", SIDES[k].dot)} style={{ animationDelay: `${n * 220}ms` }} />)}</div>
      <p className="mt-5 text-[1rem] text-white">{ai ? tx(WRITING_STEPS[i]) : tx("Checking your counts")}…</p>
      <p className="mt-2 text-[0.8rem] text-mute">{ai ? tx("This can take up to a minute.") : ""}</p>
    </div>
  );
}

function Choice({ active, onClick, icon, title, children }: { active: boolean; onClick: () => void; icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx("flex min-w-0 flex-col items-start gap-1 rounded-xl border p-3.5 text-left transition-colors",
        active ? "border-white/60 bg-white/[0.06] [.light_&]:border-black/50" : "border-line hover:border-line-strong hover:bg-white/[0.03]")}>
      <span className="flex items-center gap-2 text-[0.88rem] text-white">{icon}{title}</span>
      {children && <span className="text-[0.76rem] leading-snug text-mute">{children}</span>}
    </button>
  );
}

function DocPicker({ value, onChange }: { value: { id: string; title: string } | null; onChange: (d: { id: string; title: string } | null) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<any[]>([]);
  useEffect(() => {
    let off = false;
    const t = setTimeout(async () => {
      try {
        const [notes, papers] = await Promise.all([api.get<any[]>(`/documents?q=${encodeURIComponent(q)}`), api.get<any[]>(`/documents?kind=doc&q=${encodeURIComponent(q)}`)]);
        if (!off) setItems([...notes, ...papers].sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at)).slice(0, 8));
      } catch { /* the list just stays as it was */ }
    }, 180);
    return () => { off = true; clearTimeout(t); };
  }, [q]);
  if (value) return (
    <div className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-[0.86rem]">
      <FileText size={14} className="text-mute" /><span className="truncate">{value.title}</span>
      <button type="button" className="ml-auto text-[0.78rem] text-mute hover:text-white" onClick={() => onChange(null)}>{tx("Change")}</button>
    </div>
  );
  return (
    <div>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx("Search your notes and papers")} aria-label={tx("Search your notes and papers")} />
      <ul className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-line">
        {items.length === 0 && <li className="px-3 py-2 text-[0.8rem] text-mute">{tx("Nothing matches.")}</li>}
        {items.map((d) => (
          <li key={d.id}><button type="button" onClick={() => onChange({ id: d.id, title: d.title })} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[0.84rem] hover:bg-white/[0.05]">
            <FileText size={13} className="shrink-0 text-mute" /><span className="truncate">{d.title}</span>
            <span className="ml-auto shrink-0 text-[0.7rem] text-mute-soft">{timeAgo(d.updated_at)}</span>
          </button></li>
        ))}
      </ul>
    </div>
  );
}

function NewThesis() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const ai = useApp((s) => s.ai);
  const aiOn = !!ai && ai.provider !== "none";
  const can = useCan();
  const { data: projects } = useResource<any[]>("/projects");
  const [type, setType] = useState<SubjectType>((params.get("subject") as SubjectType) || "workspace");
  const [projectId, setProjectId] = useState(type === "project" ? params.get("id") ?? "" : "");
  const [doc, setDoc] = useState<{ id: string; title: string } | null>(type === "document" && params.get("id") ? { id: params.get("id")!, title: params.get("title") ?? tx("This document") } : null);
  const [topic, setTopic] = useState(params.get("topic") ?? "");
  const [mode, setMode] = useState<"ai" | "user">("ai");
  const [statement, setStatement] = useState("");
  const [mine, setMine] = useState<Record<Kind, string[]>>({ good: [""], bad: [""], work: [""] });
  const [busy, setBusy] = useState<false | "ai" | "basic" | "user">(false);
  useEffect(() => { if (!projectId && projects?.length && type === "project") setProjectId(projects[0].id); }, [projects, projectId, type]);

  const subject = type === "workspace" ? { type } : type === "project" ? { type, id: projectId } : type === "document" ? { type, id: doc?.id } : { type, topic: topic.trim() };
  const subjectReady = type === "workspace" || (type === "project" && !!projectId) || (type === "document" && !!doc) || (type === "topic" && topic.trim().length >= 2);
  const points = KINDS.flatMap((k) => mine[k].map((text) => ({ kind: k, text: text.trim() })).filter((p) => p.text));
  const aiNeeded = mode === "ai" && !aiOn && (type === "document" || type === "topic");
  const ready = subjectReady && !aiNeeded && (mode === "ai" || points.length > 0 || statement.trim().length > 0);

  const submit = async (review: boolean) => {
    setBusy(mode === "user" ? "user" : aiOn ? "ai" : "basic");
    try {
      const t = await api.post("/theses", { subject, mode, statement: mode === "user" ? statement : undefined, points: mode === "user" ? points : undefined });
      if (review) {
        setBusy("ai");
        try { await api.post(`/theses/${t.id}/review`); } catch (e) { toastError(e); }
      }
      invalidate("/theses");
      navigate(`/theses/${t.id}`);
    } catch (e) { toastError(e); setBusy(false); }
  };
  if (busy) return <Writing ai={busy === "ai"} />;

  const setLine = (k: Kind, i: number, v: string) => setMine((m) => {
    const list = [...m[k]]; list[i] = v;
    if (i === list.length - 1 && v.trim() && list.length < 12) list.push("");
    return { ...m, [k]: list };
  });

  return (
    <div className="mx-auto max-w-[720px] px-8 pb-20 pt-14">
      <Scale size={18} className="text-mute" />
      <h2 className="mt-3 text-[1.35rem] font-light tracking-[-0.015em]">{tx("Get an honest read on something.")}</h2>
      <p className="mt-2 text-[0.88rem] leading-relaxed text-mute">
        {tx("A thesis says what's good, what's bad and what needs work, and points at the notes, tasks and memories behind each point. Orbital can write it from what you've saved, or you write your own and Orbital checks it against your notes.")}
      </p>

      <h3 className="mt-8 text-[0.74rem] uppercase tracking-[0.12em] text-mute">{tx("What about?")}</h3>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Choice active={type === "workspace"} onClick={() => setType("workspace")} icon={<Brain size={14} />} title={tx("Everything")}>{tx("Your whole workspace")}</Choice>
        <Choice active={type === "project"} onClick={() => setType("project")} icon={<FolderKanban size={14} />} title={tx("A project")} />
        <Choice active={type === "document"} onClick={() => setType("document")} icon={<FileText size={14} />} title={tx("A document")} />
        <Choice active={type === "topic"} onClick={() => setType("topic")} icon={<Hash size={14} />} title={tx("A topic")} />
      </div>
      <div className="mt-3">
        {type === "project" && (projects?.length
          ? <Select label={tx("Project")} value={projectId} onChange={setProjectId} className="w-full" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
          : <p className="text-[0.82rem] text-mute">{tx("You don't have any projects yet.")} <Link className="underline underline-offset-2 hover:text-white" to="/projects">{tx("Create one")}</Link></p>)}
        {type === "document" && <DocPicker value={doc} onChange={setDoc} />}
        {type === "topic" && <Input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={300} aria-label={tx("Topic")} placeholder={tx("e.g. my pricing, the marketing plan, sleep")} />}
      </div>

      <h3 className="mt-8 text-[0.74rem] uppercase tracking-[0.12em] text-mute">{tx("Who writes it?")}</h3>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Choice active={mode === "ai"} onClick={() => setMode("ai")} icon={<Sparkles size={14} />} title={tx("Orbital writes it")}>
          {aiOn ? tx("From your notes, tasks and memories, with the evidence for each point.") : tx("Without AI this is a quick check from your counts, for your workspace or a project.")}
        </Choice>
        <Choice active={mode === "user"} onClick={() => setMode("user")} icon={<Pencil size={14} />} title={tx("I'll write it")}>
          {tx("Write your own take. Orbital can check each point against your notes and say what you left out.")}
        </Choice>
      </div>

      {mode === "user" && (
        <div className="mt-6">
          <Textarea rows={2} value={statement} onChange={(e) => setStatement(e.target.value)} maxLength={4000} aria-label={tx("Your overall take")} placeholder={tx("Your overall take, in a sentence or two (optional)")} />
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            {KINDS.map((k) => {
              const S = SIDES[k];
              return (
                <div key={k} className={cx("rounded-xl border p-3", S.ring)}>
                  <div className={cx("mb-2 flex items-center gap-1.5 text-[0.8rem]", S.text)}><S.icon size={13} />{tx(S.label)}</div>
                  {mine[k].map((v, i) => (
                    <input key={i} value={v} maxLength={400} onChange={(e) => setLine(k, i, e.target.value)} aria-label={`${tx(S.label)} ${i + 1}`}
                      placeholder={i === 0 ? tx(k === "good" ? "e.g. The goals are clear" : k === "bad" ? "e.g. I keep missing deadlines" : "e.g. Talk to five customers") : tx("Another point")}
                      className="mb-1 w-full border-b border-line bg-transparent py-1.5 text-[0.84rem] outline-none placeholder:text-mute-soft focus:border-line-strong" />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
        {aiNeeded && <p className="mr-auto text-[0.8rem] text-amber-200/80 [.light_&]:text-amber-700">{tx("Writing about a document or topic needs AI. Turn it on in Settings, or write your own.")}</p>}
        {mode === "ai"
          ? <Button variant="primary" disabled={!ready || !can.write} onClick={() => submit(false)} icon={<Sparkles size={14} />}>{aiOn ? tx("Write the thesis") : tx("Run a quick check")}</Button>
          : <>
              <Button disabled={!ready || !can.write} onClick={() => submit(false)}>{tx("Save")}</Button>
              {aiOn && <Button variant="primary" disabled={!ready || !can.write || points.length === 0} onClick={() => submit(true)} icon={<Sparkles size={14} />}>{tx("Save and have Orbital review it")}</Button>}
            </>}
      </div>
    </div>
  );
}

// ── Reading one ────────────────────────────────────────────────────────────

function evidenceLink(e: Evidence, tasks: Record<string, { projectId: string | null }>) {
  if (e.type === "document") return `/knowledge/${e.id}`;
  if (e.type === "project") return `/projects/${e.id}`;
  if (e.type === "task") return tasks[e.id]?.projectId ? `/projects/${tasks[e.id].projectId}` : null;
  if (e.type === "memory") return "/knowledge?tab=memory";
  if (e.type === "node") return `/connections?node=${e.id}`;
  return null;
}
const EV_ICON: Record<string, typeof Brain> = { document: FileText, project: FolderKanban, task: CheckCircle2, memory: Brain, node: CircleDashed, gap: Hash };

function ThesisDetail({ id }: { id: string }) {
  const { data: t, error } = useResource<any>(`/theses/${id}`);
  const navigate = useNavigate();
  const can = useCan();
  const ai = useApp((s) => s.ai);
  const aiOn = !!ai && ai.provider !== "none";
  const [busy, setBusy] = useState<"" | "review" | "revisit">("");
  const [editTitle, setEditTitle] = useState<string | null>(null);
  const [showDismissed, setShowDismissed] = useState(false);
  const [taskFor, setTaskFor] = useState<Point | null>(null);
  const [wrap, width] = useWidth<HTMLDivElement>();
  const wide = width >= 760;

  if (error && (error as any).status === 404) return <NotFoundPage what="thesis" back={{ to: "/theses", label: "All theses" }} />;
  if (!t) return <div className="p-10 text-center"><Pulse /></div>;
  if (busy) return <Writing ai />;

  const points: Point[] = t.points;
  const reload = () => invalidate(`/theses/${id}`, "/theses");
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); reload(); } catch (e) { toastError(e); } };
  const patch = (p: Point, body: Partial<Point>) => act(() => api.patch(`/theses/${id}/points/${p.id}`, body));
  const run = async (kind: "review" | "revisit") => {
    setBusy(kind);
    try { await api.post(`/theses/${id}/${kind}`); reload(); toast(kind === "review" ? tx("Orbital reviewed your thesis") : tx("Thesis brought up to date")); } catch (e) { toastError(e); } finally { setBusy(""); }
  };
  const makeTask = async (p: Point, projectId?: string) => {
    try {
      const r = await api.post(`/theses/${id}/points/${p.id}/task`, { projectId: projectId ?? null });
      reload(); invalidate("/projects", "/tasks");
      toast(tx("Added to the project's tasks"));
      setTaskFor(null);
      return r;
    } catch (e) { toastError(e); }
  };
  const suggested = points.filter((p) => p.status === "suggested");
  const dismissed = points.filter((p) => p.status === "dismissed");
  const last = t.history?.length ? t.history[t.history.length - 1] : null;
  const fresh = points.filter((p) => p.fresh && p.status !== "dismissed");
  const SubjIcon = SUBJECT_ICON[t.subject_type as SubjectType] ?? Brain;
  const originLabel = t.origin === "ai" ? tx("Written by Orbital") : t.origin === "basic" ? tx("Quick check, without AI") : tx("Your thesis");

  return (
    <div ref={wrap} className={cx("mx-auto max-w-[1180px] pb-24 pt-8", width > 0 && width < 520 ? "px-4" : "px-8")}>
      <div className="flex flex-wrap items-center gap-2 text-[0.78rem] text-mute">
        <Link to={subjectLink(t)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 hover:border-line-strong hover:text-white"><SubjIcon size={12} />{subjectName(t)}</Link>
        <span>{originLabel}</span>
        {t.reviewed_at && <span>· {tx("reviewed {when}", { when: timeAgo(t.reviewed_at) })}</span>}
        <span>· {tx("updated {when}", { when: timeAgo(t.updated_at) })}</span>
        <div className="ml-auto flex items-center gap-1">
          {can.write && t.origin === "user" && aiOn && <Button size="sm" icon={<Sparkles size={13} />} onClick={() => run("review")}>{t.reviewed_at ? tx("Review again") : tx("Have Orbital review it")}</Button>}
          {can.write && (t.origin !== "user" || aiOn) && <Button size="sm" variant={t.origin === "user" ? "ghost" : "secondary"} icon={<RefreshCw size={13} />} onClick={() => run("revisit")} title={tx("Write it again from what you have now, keeping what still stands")}>{tx("Check again")}</Button>}
          {can.write && <IconButton label={tx("Delete thesis")} onClick={async () => { if (!confirm(tx("Delete this thesis?"))) return; await api.del(`/theses/${id}`).catch(toastError); invalidate("/theses"); navigate("/theses"); }}><Trash2 size={14} /></IconButton>}
        </div>
      </div>

      {editTitle !== null ? (
        <form className="mt-4" onSubmit={async (e) => { e.preventDefault(); if (editTitle.trim()) await act(() => api.patch(`/theses/${id}`, { title: editTitle.trim() })); setEditTitle(null); }}>
          <Input autoFocus value={editTitle} maxLength={300} onChange={(e) => setEditTitle(e.target.value)} onBlur={(e) => e.currentTarget.form?.requestSubmit()} onKeyDown={(e) => { if (e.key === "Escape") setEditTitle(null); }} aria-label={tx("Title")} className="text-[1.3rem]" />
        </form>
      ) : (
        <h2 className="group mt-4 text-[1.55rem] font-light leading-tight tracking-[-0.015em]">
          {t.title}
          {can.write && <button className="ml-2 align-middle text-mute opacity-0 transition-opacity hover:text-white focus:opacity-100 group-hover:opacity-100" aria-label={tx("Rename")} onClick={() => setEditTitle(t.title)}><Pencil size={14} /></button>}
        </h2>
      )}
      {t.statement && <p className="mt-3 max-w-[760px] text-[0.96rem] leading-relaxed text-mute-bright">{t.statement}</p>}

      <Balance counts={t.counts} points={points} />

      {t.review_note && (
        <div className="mt-5 flex max-w-[760px] gap-3 rounded-xl border border-violet-300/20 bg-violet-300/[0.04] p-4 text-[0.88rem] leading-relaxed [.light_&]:border-violet-700/25">
          <Sparkles size={15} className="mt-0.5 shrink-0 text-violet-200 [.light_&]:text-violet-700" />
          <div><div className="text-[0.74rem] uppercase tracking-[0.12em] text-mute">{tx("Orbital's read")}</div><p className="mt-1 text-white/90">{t.review_note}</p></div>
        </div>
      )}

      {last && (last.fixed.length > 0 || fresh.length > 0) && (
        <div className="mt-5 max-w-[760px] rounded-xl border border-line p-4 text-[0.86rem]">
          <div className="flex items-center gap-2 text-[0.74rem] uppercase tracking-[0.12em] text-mute"><History size={13} />{tx("Since {when}", { when: timeAgo(last.at) })}</div>
          {last.fixed.length > 0 && (
            <ul className="mt-2 space-y-1">
              {last.fixed.map((f: string, i: number) => <li key={i} className="flex items-start gap-2"><Check size={14} className={cx("mt-0.5 shrink-0", SIDES.good.text)} /><span><span className="text-white/90">{tx("Sorted:")}</span> <span className="text-mute line-through decoration-mute/50">{f}</span></span></li>)}
            </ul>
          )}
          {fresh.length > 0 && <p className="mt-2 text-mute">{tn(fresh.length, "{n} new point, marked New below.", "{n} new points, marked New below.")}</p>}
        </div>
      )}

      <div className={cx("mt-7 grid gap-4", wide ? "grid-cols-3" : "grid-cols-1")}>
        {KINDS.map((k) => (
          <Column key={k} kind={k} points={points.filter((p) => p.kind === k && (p.status === "open" || p.status === "done"))} tasks={t.tasks ?? {}}
            canWrite={can.write} onPatch={patch} onTask={(p) => t.subject_type === "project" ? makeTask(p) : setTaskFor(p)}
            onAdd={(text) => act(() => api.post(`/theses/${id}/points`, { kind: k, text }))} />
        ))}
      </div>

      {suggested.length > 0 && (
        <section className="mt-8 max-w-[760px]">
          <h3 className="flex items-center gap-2 text-[0.74rem] uppercase tracking-[0.12em] text-mute"><Sparkles size={13} />{tx("Orbital thinks you left out")}</h3>
          <ul className="mt-2 space-y-2">
            {suggested.map((p) => {
              const S = SIDES[p.kind];
              return (
                <li key={p.id} className="flex items-start gap-3 rounded-xl border border-dashed border-line-strong p-3.5">
                  <S.icon size={14} className={cx("mt-0.5 shrink-0", S.text)} aria-label={tx(S.label)} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[0.88rem] text-white">{p.text}</div>
                    {p.detail && <p className="mt-1 text-[0.8rem] leading-relaxed text-mute">{p.detail}</p>}
                    <EvidenceChips evidence={p.evidence} tasks={t.tasks ?? {}} />
                  </div>
                  {can.write && <div className="flex shrink-0 gap-1">
                    <Button size="sm" onClick={() => patch(p, { status: "open" })} icon={<Plus size={12} />}>{tx("Add it")}</Button>
                    <IconButton label={tx("Not needed")} onClick={() => act(() => api.del(`/theses/${id}/points/${p.id}`))}><X size={13} /></IconButton>
                  </div>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {dismissed.length > 0 && (
        <div className="mt-8">
          <button className="text-[0.8rem] text-mute hover:text-white" onClick={() => setShowDismissed(!showDismissed)}>{showDismissed ? tx("Hide set-aside points") : tn(dismissed.length, "{n} point set aside", "{n} points set aside")}</button>
          {showDismissed && (
            <ul className="mt-2 space-y-1">
              {dismissed.map((p) => (
                <li key={p.id} className="flex items-center gap-2 text-[0.84rem] text-mute">
                  <i className={cx("h-1.5 w-1.5 shrink-0 rounded-full", SIDES[p.kind].dot)} /><span className="line-through decoration-mute/40">{p.text}</span>
                  {can.write && <button className="ml-2 inline-flex items-center gap-1 text-[0.76rem] hover:text-white" onClick={() => patch(p, { status: "open" })}><Undo2 size={12} />{tx("Bring back")}</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {t.history?.length > 0 && (
        <details className="mt-10 max-w-[760px] text-[0.84rem]">
          <summary className="cursor-pointer text-mute hover:text-white">{tn(t.history.length, "{n} earlier version", "{n} earlier versions")}</summary>
          <ol className="mt-3 space-y-3 border-l border-line pl-4">
            {[...t.history].reverse().map((h: any, i: number) => (
              <li key={i}>
                <div className="flex items-center gap-3 text-[0.76rem] text-mute"><span>{new Date(h.at).toLocaleDateString()}</span><Counts counts={h.counts} /></div>
                {h.statement && <p className="mt-1 text-mute-bright">{h.statement}</p>}
              </li>
            ))}
          </ol>
        </details>
      )}

      <TaskDialog point={taskFor} onClose={() => setTaskFor(null)} onPick={(pid) => taskFor && makeTask(taskFor, pid)} />
    </div>
  );
}

/** One bar, split by how many points sit on each side; done and set-aside ones aren't counted. */
function Balance({ counts, points }: { counts: Record<Kind, number>; points: Point[] }) {
  const total = counts.good + counts.bad + counts.work;
  const done = points.filter((p) => p.kind !== "good" && p.status === "done").length;
  const todo = points.filter((p) => p.kind !== "good" && p.status === "open").length;
  if (!total) return null;
  return (
    <div className="mt-6 max-w-[760px]">
      <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" aria-hidden>
        {KINDS.map((k) => counts[k] > 0 && <div key={k} className={cx("h-full transition-[flex-grow] duration-500", SIDES[k].dot)} style={{ flexGrow: counts[k] }} />)}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.78rem] text-mute">
        {KINDS.map((k) => <span key={k} className="inline-flex items-center gap-1.5"><i className={cx("h-1.5 w-1.5 rounded-full", SIDES[k].dot)} />{counts[k]} {tx(SIDES[k].short)}</span>)}
        {done + todo > 0 && <span className="ml-auto">{tx("{done} of {all} problems and to-dos sorted", { done, all: done + todo })}</span>}
      </div>
    </div>
  );
}

function EvidenceChips({ evidence, tasks }: { evidence: Evidence[]; tasks: Record<string, { projectId: string | null }> }) {
  if (!evidence?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {evidence.map((e) => {
        const Icon = EV_ICON[e.type] ?? CircleDashed;
        const to = evidenceLink(e, tasks);
        const body = <><Icon size={10} className="shrink-0" /><span className="truncate">{e.title.replace(/\[\[|\]\]/g, "")}</span></>;
        const cls = "inline-flex max-w-[220px] items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[0.7rem] text-mute";
        return to ? <Link key={e.type + e.id} to={to} className={cx(cls, "hover:border-line-strong hover:text-white")} title={e.title}>{body}</Link> : <span key={e.type + e.id} className={cls} title={e.title}>{body}</span>;
      })}
    </div>
  );
}

function Column({ kind, points, tasks, canWrite, onPatch, onTask, onAdd }: {
  kind: Kind; points: Point[]; tasks: Record<string, { done: boolean; projectId: string | null }>; canWrite: boolean;
  onPatch: (p: Point, body: Partial<Point>) => void; onTask: (p: Point) => void; onAdd: (text: string) => Promise<void>;
}) {
  const S = SIDES[kind];
  const [adding, setAdding] = useState<string | null>(null);
  const sorted = useMemo(() => [...points].sort((a, b) => (a.status === "done" ? 1 : 0) - (b.status === "done" ? 1 : 0)), [points]);
  return (
    <section aria-label={tx(S.label)} className="min-w-0">
      <h3 className={cx("flex items-center gap-2 border-b pb-2 text-[0.86rem]", S.ring, S.text)}>
        <S.icon size={14} />{tx(S.label)}<span className="ml-auto text-[0.76rem] text-mute">{points.filter((p) => p.status !== "done").length}</span>
      </h3>
      <ul className="mt-3 space-y-2">
        {sorted.length === 0 && <li className="text-[0.8rem] text-mute-soft">{tx(S.empty)}</li>}
        {sorted.map((p) => <PointCard key={p.id} p={p} tasks={tasks} canWrite={canWrite} onPatch={onPatch} onTask={onTask} />)}
      </ul>
      {canWrite && (adding === null
        ? <button className="mt-2 inline-flex items-center gap-1 text-[0.78rem] text-mute hover:text-white" onClick={() => setAdding("")}><Plus size={12} />{tx("Add a point")}</button>
        : <form className="mt-2" onSubmit={async (e) => { e.preventDefault(); if (adding.trim()) await onAdd(adding.trim()); setAdding(null); }}>
            <Input autoFocus value={adding} maxLength={400} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setAdding(null); }} placeholder={tx("Say it in a sentence")} aria-label={tx("New point")} />
            <div className="mt-1.5 flex justify-end gap-1"><Button size="sm" variant="ghost" type="button" onClick={() => setAdding(null)}>{tx("Cancel")}</Button><Button size="sm" type="submit" disabled={!adding.trim()}>{tx("Add")}</Button></div>
          </form>)}
    </section>
  );
}

function PointCard({ p, tasks, canWrite, onPatch, onTask }: {
  p: Point; tasks: Record<string, { done: boolean; projectId: string | null }>; canWrite: boolean; onPatch: (p: Point, body: Partial<Point>) => void; onTask: (p: Point) => void;
}) {
  const S = SIDES[p.kind];
  const [edit, setEdit] = useState<{ text: string; detail: string } | null>(null);
  const done = p.status === "done";
  const task = p.taskId ? tasks[p.taskId] : null;
  const V = p.review ? VERDICT[p.review.verdict] : null;
  if (edit) return (
    <li className={cx("rounded-xl border p-3", S.ring)}>
      <form onSubmit={(e) => { e.preventDefault(); if (edit.text.trim()) onPatch(p, { text: edit.text.trim(), detail: edit.detail.trim() }); setEdit(null); }}>
        <Input autoFocus value={edit.text} maxLength={400} onChange={(e) => setEdit({ ...edit, text: e.target.value })} aria-label={tx("Point")} />
        <Textarea rows={2} value={edit.detail} maxLength={1500} onChange={(e) => setEdit({ ...edit, detail: e.target.value })} className="mt-1.5 text-[0.82rem]" aria-label={tx("Why")} placeholder={tx("Why (optional)")} />
        <div className="mt-1.5 flex justify-end gap-1"><Button size="sm" variant="ghost" type="button" onClick={() => setEdit(null)}>{tx("Cancel")}</Button><Button size="sm" type="submit">{tx("Save")}</Button></div>
      </form>
    </li>
  );
  return (
    <li className={cx("group relative rounded-xl border bg-white/[0.015] p-3.5 transition-colors [animation:fadeIn_.35s_ease]", done ? "border-line opacity-60" : "border-line hover:border-line-strong")}>
      <div className="flex items-start gap-2.5">
        {p.kind === "good" ? <i className={cx("mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full", S.dot)} aria-hidden /> : (
          <button disabled={!canWrite} onClick={() => onPatch(p, { status: done ? "open" : "done" })} aria-label={done ? tx("Mark as not sorted") : tx("Mark as sorted")} aria-pressed={done}
            className={cx("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors", done ? "border-transparent bg-emerald-400 text-black [.light_&]:bg-emerald-600 [.light_&]:text-white" : "border-line-strong hover:border-white")}>
            {done && <Check size={11} strokeWidth={3} />}
          </button>
        )}
        <div className="min-w-0 flex-1">
          <div className={cx("text-[0.88rem] leading-snug text-white", done && "line-through decoration-mute/60")}>
            {p.text}
            {p.fresh && <span className="ml-2 rounded-full bg-white/[0.08] px-1.5 py-px align-middle text-[0.66rem] uppercase tracking-[0.08em] text-mute-bright">{tx("New")}</span>}
          </div>
          {p.detail && !done && <p className="mt-1 text-[0.8rem] leading-relaxed text-mute">{p.detail}</p>}
          {V && p.review && (
            <div className={cx("mt-2 flex items-start gap-1.5 text-[0.76rem] leading-snug", V.cls)}>
              <V.icon size={12} className="mt-[2px] shrink-0" /><span><span className="font-medium">{tx(V.label)}.</span> <span className="text-mute">{p.review.note}</span></span>
            </div>
          )}
          {!done && <EvidenceChips evidence={p.evidence} tasks={tasks} />}
          {task && (
            <Link to={task.projectId ? `/projects/${task.projectId}` : "/projects"} className="mt-2 inline-flex items-center gap-1 text-[0.72rem] text-mute hover:text-white">
              {task.done ? <CheckCircle2 size={11} className={SIDES.good.text} /> : <ListPlus size={11} />}{task.done ? tx("Task done") : tx("On your task list")}
            </Link>
          )}
        </div>
      </div>
      {canWrite && (
        <div className="pointer-events-none absolute right-2 top-2 flex gap-0.5 rounded-lg bg-ink-1 opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
          {p.kind !== "good" && !p.taskId && !done && <IconButton className="h-7 w-7" label={tx("Make it a task")} onClick={() => onTask(p)}><ListPlus size={13} /></IconButton>}
          <IconButton className="h-7 w-7" label={tx("Edit")} onClick={() => setEdit({ text: p.text, detail: p.detail })}><Pencil size={12} /></IconButton>
          <IconButton className="h-7 w-7" label={tx("Set aside")} onClick={() => onPatch(p, { status: "dismissed" })}><X size={13} /></IconButton>
        </div>
      )}
    </li>
  );
}

function TaskDialog({ point, onClose, onPick }: { point: Point | null; onClose: () => void; onPick: (projectId: string) => void }) {
  const { data: projects } = useResource<any[]>("/projects");
  const [pid, setPid] = useState("");
  useEffect(() => { if (!pid && projects?.length) setPid(projects[0].id); }, [projects, pid]);
  return (
    <Dialog open={!!point} onClose={onClose} title={tx("Make it a task")}>
      <p className="text-[0.86rem] text-mute-bright">{point?.text}</p>
      {projects?.length ? (
        <>
          <Select label={tx("Project")} value={pid} onChange={setPid} className="mt-4 w-full" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
          <div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>{tx("Cancel")}</Button><Button variant="primary" disabled={!pid} onClick={() => onPick(pid)}>{tx("Add task")}</Button></div>
        </>
      ) : <p className="mt-4 text-[0.84rem] text-mute">{tx("Tasks live in projects, and you don't have one yet.")} <Link className="underline underline-offset-2 hover:text-white" to="/projects">{tx("Create one")}</Link></p>}
    </Dialog>
  );
}
