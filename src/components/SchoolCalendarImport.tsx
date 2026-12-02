import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarPlus, ChevronDown, RefreshCw, Unlink } from "lucide-react";
import { unzipSync, strFromU8 } from "fflate";
import { api } from "@/lib/api";
import { invalidate, useResource } from "@/lib/resource";
import { toast, toastError } from "@/state/ui";
import { Button, Dialog, Input, Select, cx } from "./ui";
import { locale, tn, tx } from "@/i18n";
import { timeAgo } from "@/lib/format";

/**
 * "Import a school calendar": assignments from Google Classroom/Calendar, Canvas, Moodle, Schoology or
 * Outlook, from a calendar link (kept in sync) or a .ics file (or the .zip Google Calendar exports).
 * Each class becomes a project; each assignment a task with its due date and a link back to it.
 */
const timeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return "UTC"; } };
const short = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric" });

interface Preview { name: string | null; className: string; total: number; upcoming: number; repeating: number; sample: { title: string; date: string }[] }

const HELP: [string, string[]][] = [
  ["Google Classroom / Google Calendar", [
    "Open calendar.google.com on a computer (Classroom puts each class's due dates in a calendar there).",
    "Settings (gear) → on the left, click the class's calendar → Integrate calendar → copy “Secret address in iCal format”.",
    "Don't see it? Your school may hide it. Use Settings → Import & export → Export instead, and choose the .zip it downloads here.",
  ]],
  ["Canvas", ["Calendar → “Calendar Feed” (bottom right) → copy the link."]],
  ["Moodle", ["Calendar → Import or export calendars → Export calendar → choose what to include → “Get calendar URL”, or Export to download a file."]],
  ["Schoology", ["Calendar → the export or iCal option at the top → copy the link."]],
  ["Outlook", ["Settings → Calendar → Shared calendars → Publish a calendar → copy the ICS link."]],
];

export function SchoolCalendarButton() {
  // /projects?import=school (from ⌘K) opens it straight away.
  const [open, setOpen] = useState(() => new URLSearchParams(location.search).get("import") === "school");
  return (
    <>
      <Button icon={<CalendarPlus size={14} />} onClick={() => setOpen(true)}>{tx("Import from school")}</Button>
      <SchoolCalendarDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function SchoolCalendarDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { data: projects } = useResource<any[]>(open ? "/projects" : null);
  const [mode, setMode] = useState<"link" | "file">("link");
  const [url, setUrl] = useState("");
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<Preview[] | null>(null);
  const [projectId, setProjectId] = useState("");
  const [upcomingOnly, setUpcomingOnly] = useState(true);
  const [remind, setRemind] = useState(true);
  const [keepInSync, setKeepInSync] = useState(true);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const reset = () => { setPreview(null); setProjectId(""); };
  const source = () => (mode === "link" ? { url: url.trim() } : { text: text ?? "" });

  const readFiles = async (files: FileList | null) => {
    reset(); setText(null);
    if (!files?.length) return;
    const parts: string[] = [];
    for (const f of Array.from(files)) {
      if (/\.zip$/i.test(f.name)) {
        // Google Calendar's export: a .zip with one .ics per calendar.
        const entries = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: (e) => /\.ics$/i.test(e.name) });
        for (const data of Object.values(entries)) parts.push(strFromU8(data));
      } else parts.push(await f.text());
    }
    setText(parts.join("\n"));
    setFileName(files.length === 1 ? files[0].name : tn(files.length, "{n} file", "{n} files"));
  };
  const check = async () => {
    setBusy(true);
    try { const r = await api.post("/school-calendar/preview", { ...source(), timeZone: timeZone() }); setPreview(r.calendars); }
    catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const run = async () => {
    setBusy(true);
    try {
      const r = await api.post("/school-calendar/import", { ...source(), timeZone: timeZone(), projectId: projectId || null, upcomingOnly, remind, keepInSync: mode === "link" && keepInSync });
      invalidate("/projects", "/reminders", "/school-calendar/feeds");
      const added = r.results.reduce((n: number, x: any) => n + x.added, 0);
      toast(tn(added, "Added {n} assignment", "Added {n} assignments") + (r.results.length > 1 ? ` · ${tn(r.results.length, "{n} class", "{n} classes")}` : ""));
      onClose(); setUrl(""); setText(null); reset();
      if (r.results.length === 1) navigate(`/projects/${r.results[0].projectId}`);
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const ready = mode === "link" ? /^(https?|webcals?):\/\/\S+$/i.test(url.trim()) : !!text;
  const many = (preview?.length ?? 0) > 1;

  return (
    <Dialog open={open} onClose={onClose} title={tx("Import from school")} width="max-w-xl">
      <p className="text-[0.86rem] leading-relaxed text-mute-bright">{tx("Bring in assignments from Google Classroom, Canvas, Moodle, Schoology or Outlook. Each class becomes a project, and each assignment a task with its due date and a link back to it.")}</p>

      <div className="mt-4 flex gap-1.5" role="tablist">
        {(["link", "file"] as const).map((m) => (
          <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); reset(); }}
            className={cx("rounded-full border px-3 py-1 text-[0.8rem]", mode === m ? "border-white bg-white text-black" : "border-line text-mute-bright hover:text-white")}>
            {m === "link" ? tx("Calendar link") : tx("Calendar file")}
          </button>
        ))}
      </div>

      <div className="mt-3">
        {mode === "link" ? (
          <Input value={url} onChange={(e) => { setUrl(e.target.value); reset(); }} placeholder={tx("Paste the calendar's iCal / ICS link")} aria-label={tx("Calendar link")} spellCheck={false} />
        ) : (
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-line px-4 py-3 text-[0.84rem] text-mute-bright hover:border-line-strong">
            <span className="truncate">{fileName || tx("Choose a .ics file (or the .zip Google Calendar exports)")}</span>
            <span className="shrink-0 text-white underline decoration-white/30 underline-offset-2">{tx("Choose")}</span>
            <input type="file" accept=".ics,.ical,.zip,text/calendar" multiple hidden onChange={(e) => void readFiles(e.target.files)} />
          </label>
        )}
      </div>

      <button className="mt-2 flex items-center gap-1 text-[0.78rem] text-mute hover:text-white" onClick={() => setHelp((h) => !h)} aria-expanded={help}>
        <ChevronDown size={13} className={cx("transition-transform", help && "rotate-180")} />{tx("Where do I find it?")}
      </button>
      {help && (
        <div className="mt-2 space-y-3 rounded-lg border border-line bg-white/[0.02] p-3 text-[0.8rem] leading-relaxed">
          {HELP.map(([who, steps]) => (
            <div key={who}><div className="text-white">{tx(who)}</div><ol className="mt-0.5 list-decimal space-y-0.5 pl-5 text-mute-bright">{steps.map((s) => <li key={s}>{tx(s)}</li>)}</ol></div>
          ))}
        </div>
      )}

      {!preview ? (
        <div className="mt-5 flex justify-end"><Button variant="primary" loading={busy} disabled={!ready} onClick={check}>{tx("Check calendar")}</Button></div>
      ) : (
        <div className="mt-5 space-y-4">
          {preview.map((c, i) => (
            <div key={i} className="rounded-lg border border-line p-3">
              <div className="text-[0.92rem] text-white">{c.className}</div>
              <div className="text-[0.76rem] text-mute">
                {tn(c.upcoming, "{n} upcoming assignment", "{n} upcoming assignments")} · {tn(c.total, "{n} in total", "{n} in total")}
                {c.repeating > 0 && <> · {tn(c.repeating, "{n} repeating class time left out", "{n} repeating class times left out")}</>}
              </div>
              {c.sample.length > 0 && <ul className="mt-2 space-y-0.5 text-[0.8rem]">{c.sample.map((s, j) => <li key={j} className="flex gap-3"><span className="w-28 shrink-0 text-mute">{short(s.date)}</span><span className="truncate text-white/90">{s.title}</span></li>)}</ul>}
            </div>
          ))}
          <div className="grid gap-2 text-[0.84rem]">
            <label className="flex items-center gap-3"><span className="w-24 shrink-0 text-mute">{tx("Put it in")}</span>
              <Select label={tx("Project")} value={projectId} onChange={setProjectId} className="flex-1"
                options={[{ value: "", label: many ? tx("A new project for each class") : tx("A new project: {name}", { name: preview[0]?.className ?? "" }) }, ...(projects ?? []).filter((p) => p.status === "active").map((p) => ({ value: p.id, label: p.name }))]} />
            </label>
            <label className="flex items-center gap-2.5"><input type="checkbox" className="accent-white" checked={upcomingOnly} onChange={(e) => setUpcomingOnly(e.target.checked)} />{tx("Only assignments that aren't due yet")}</label>
            <label className="flex items-center gap-2.5"><input type="checkbox" className="accent-white" checked={remind} onChange={(e) => setRemind(e.target.checked)} />{tx("Remind me the evening before each one")}</label>
            {mode === "link" && <label className="flex items-center gap-2.5"><input type="checkbox" className="accent-white" checked={keepInSync} onChange={(e) => setKeepInSync(e.target.checked)} />{tx("Keep in sync (new and changed assignments every few hours)")}</label>}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={reset}>{tx("Back")}</Button>
            <Button variant="primary" loading={busy} onClick={run}>{tx("Import")}</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** On a project made from a calendar link: when it last synced, sync now, stop syncing. */
export function CalendarFeedStatus({ projectId, onChange }: { projectId: string; onChange: () => void }) {
  const { data: feeds, reload } = useResource<any[]>(`/school-calendar/feeds?projectId=${projectId}`);
  const [busy, setBusy] = useState(false);
  if (!feeds?.length) return null;
  return (
    <div className="mt-3 space-y-1">
      {feeds.map((f) => (
        <div key={f.id} className="flex flex-wrap items-center gap-2 text-[0.76rem] text-mute">
          <CalendarPlus size={12} />
          <span>{tx("Synced with {host}", { host: f.host })}{f.last_synced_at ? ` · ${timeAgo(f.last_synced_at)}` : ""}</span>
          {f.last_error && <span className="text-red-300">· {f.last_error}</span>}
          <button className="flex items-center gap-1 underline decoration-white/20 underline-offset-2 hover:text-white disabled:opacity-50" disabled={busy}
            onClick={async () => { setBusy(true); try { const r = await api.post(`/school-calendar/feeds/${f.id}/sync`); toast(tx("Synced: {a} new, {u} changed", { a: r.added, u: r.updated })); onChange(); } catch (e) { toastError(e); } finally { setBusy(false); reload(); } }}>
            <RefreshCw size={11} className={cx(busy && "animate-spin")} />{tx("Sync now")}
          </button>
          <button className="flex items-center gap-1 underline decoration-white/20 underline-offset-2 hover:text-white"
            onClick={async () => { await api.del(`/school-calendar/feeds/${f.id}`).catch(toastError); reload(); }}>
            <Unlink size={11} />{tx("Stop syncing")}
          </button>
        </div>
      ))}
    </div>
  );
}
