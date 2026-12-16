import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { api, getWorkspaceId } from "@/lib/api";
import { toast, toastError } from "@/state/ui";
import { Button } from "@/components/ui";
import { tx } from "@/i18n";
import { Group } from "./layout";

/** Your data: export, import, delete the account. */
export function DataGroup({ onDelete }: { onDelete: () => void }) {
  return (
    <Group id="data" title={tx("Your data")} description={tx("Everything in Orbital belongs to you. Export it at any time, or delete it permanently.")}>
      <p className="text-[0.82rem] leading-relaxed text-mute">{tx("Import adds a copy of an export's notes, files' text, projects, tasks, memories and your conversations to this workspace. Nothing here is changed or removed.")}</p>
      <p className="text-[0.82rem] leading-relaxed text-mute">{tx("The export is a JSON file of this workspace: conversations, memories, notes and files' text, research with sources, hypotheses, extracted knowledge, projects, opportunities, the knowledge graph, and your own reminders, focus sessions and preferences.")}</p>
      <div className="flex flex-wrap gap-2">
        <a href={`/api/export${getWorkspaceId() ? `?workspace=${getWorkspaceId()}` : ""}`} download><Button icon={<Download size={14} />}>{tx("Export this workspace (JSON)")}</Button></a>
        <ImportButton />
        <Button variant="danger" onClick={onDelete}>{tx("Delete account")}</Button>
      </div>
    </Group>
  );
}

/** Restore an export into the current workspace (adds copies). */
export function ImportButton() {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await api.upload<{ added: Record<string, number>; documentsQueued: number }>("/import", form);
      const n = Object.values(r.added).reduce((a, b) => a + b, 0);
      toast(n === 1 ? tx("Restored 1 item") : tx("Restored {n} items", { n: String(n) }));
    } catch (e) { toastError(e); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  return (
    <>
      <input ref={input} type="file" accept="application/json,.json" className="hidden" onChange={(e) => pick(e.target.files?.[0])} aria-label={tx("Orbital export file")} />
      <Button icon={<Upload size={14} />} loading={busy} onClick={() => input.current?.click()}>{tx("Import an export…")}</Button>
    </>
  );
}
