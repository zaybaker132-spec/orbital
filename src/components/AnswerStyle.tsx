import { useState, type ReactNode } from "react";
import { Pencil, Trash2, Plus } from "lucide-react";
import { useResource } from "@/lib/resource";
import { api } from "@/lib/api";
import { toast, toastError } from "@/state/ui";
import { Badge, Button, Input, Select } from "@/components/ui";
import { tn, tx } from "@/i18n";

type GroupT = (p: { id?: string; title: string; description?: string; children: ReactNode }) => JSX.Element;
type RowT = (p: { label: string; children: ReactNode }) => JSX.Element;

interface Pref { id: string; rule: string; topic: string; example: string; origin: "learned" | "stated" | "added"; timesSeen: number; active: boolean }
interface Data { learning: boolean; max: number; preferences: Pref[] }

const ORIGIN: Record<Pref["origin"], string> = { learned: "Learned", stated: "You said", added: "You wrote" };

/** Settings → How Orbital answers you: what it learned from the follow-ups you had to ask, and rules you add yourself. */
export function AnswerStyleGroup({ Group, Row }: { Group: GroupT; Row: RowT }) {
  const { data, reload } = useResource<Data>("/answer-preferences");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); reload(); } catch (e) { toastError(e); } };
  const add = async () => {
    if (draft.trim().length < 3) return;
    setBusy(true);
    await run(async () => { await api.post("/answer-preferences", { rule: draft.trim() }); setDraft(""); });
    setBusy(false);
  };
  const clearAll = () => {
    if (!window.confirm(tx("Delete everything Orbital has learned about how you like answers?"))) return;
    run(async () => { await api.del("/answer-preferences"); toast(tx("Answer preferences deleted")); });
  };
  const prefs = data?.preferences ?? [];
  return (
    <Group id="answers" title={tx("How Orbital answers you")}
      description={tx("When you have to ask for something an answer should already have included, like how to cite a quote, Orbital notes it and includes it next time. Nothing is retrained: these are plain notes you can change or delete.")}>
      <Row label={tx("Learn from how I ask")}>
        <Select label={tx("Learn from how I ask")} value={data?.learning === false ? "off" : "on"} className="w-72"
          onChange={(v) => run(() => api.put("/preferences", { learnAnswerStyle: v === "on" }))}
          options={[{ value: "on", label: "On: notice what I have to ask for" }, { value: "off", label: "Off: only rules I write" }]} />
      </Row>
      <div className="space-y-2">
        {prefs.length === 0 && (
          <p className="rounded-lg border border-dashed border-line px-4 py-3 text-[0.84rem] text-mute">
            {tx("Nothing yet. Keep chatting: when you ask a follow-up like \"how do I cite that?\", Orbital will remember to include it.")}
          </p>
        )}
        {prefs.map((p) => <PrefRow key={p.id} p={p} run={run} />)}
      </div>
      <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <Input aria-label={tx("New answer preference")} value={draft} maxLength={240} onChange={(e) => setDraft(e.target.value)}
          placeholder={tx("e.g. Cite quotes in APA with the page number")} className="min-w-0 flex-1" />
        <Button type="submit" size="sm" loading={busy} disabled={draft.trim().length < 3}><Plus size={14} />{tx("Add")}</Button>
      </form>
      {prefs.length > 0 && (
        <div className="mt-3 flex items-center justify-between text-[0.76rem] text-mute">
          <span>{tx("{n} of {t}", { n: String(prefs.length), t: String(data?.max ?? 60) })}</span>
          <button type="button" className="hover:text-white" onClick={clearAll}>{tx("Delete all")}</button>
        </div>
      )}
    </Group>
  );
}

function PrefRow({ p, run }: { p: Pref; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(p.rule);
  const save = async () => { await run(() => api.patch(`/answer-preferences/${p.id}`, { rule: text.trim() })); setEditing(false); };
  return (
    <div className={`rounded-lg border border-line px-4 py-3 ${p.active ? "" : "opacity-55"}`}>
      {editing ? (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 3) save(); }}>
          <Input aria-label={tx("Edit answer preference")} value={text} maxLength={240} onChange={(e) => setText(e.target.value)} className="min-w-0 flex-1" autoFocus />
          <Button type="submit" size="sm">{tx("Save")}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setText(p.rule); setEditing(false); }}>{tx("Cancel")}</Button>
        </form>
      ) : (
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[0.88rem] leading-snug">{p.rule}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[0.74rem] text-mute">
              {p.topic && <Badge>{p.topic}</Badge>}
              <span>{tx(ORIGIN[p.origin])}</span>
              {p.timesSeen > 1 && <span>· {tn(p.timesSeen, "noticed {n} time", "noticed {n} times")}</span>}
              {p.example && p.origin !== "added" && <span className="truncate">· {tx("from")} “{p.example}”</span>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => run(() => api.patch(`/answer-preferences/${p.id}`, { active: !p.active }))}>{p.active ? tx("Turn off") : tx("Turn on")}</Button>
            <Button size="sm" variant="ghost" aria-label={tx("Edit")} onClick={() => setEditing(true)}><Pencil size={13} /></Button>
            <Button size="sm" variant="ghost" aria-label={tx("Delete")} onClick={() => run(() => api.del(`/answer-preferences/${p.id}`))}><Trash2 size={13} /></Button>
          </div>
        </div>
      )}
    </div>
  );
}
