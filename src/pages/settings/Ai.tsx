import { useEffect, useState } from "react";
import { useApp } from "@/state/app";
import { useResource } from "@/lib/resource";
import { toast, toastError } from "@/state/ui";
import { Badge, Button, Input, Select, cx } from "@/components/ui";
import { MODES } from "../Chat";
import { locale, tx } from "@/i18n";
import { localSpeechSupported } from "@/lib/localSpeech";
import { Group, Row } from "./layout";
import type { Save } from "./layout";

/** AI & research: provider, memory extraction, default mode, feature switches and usage. */
export function AiGroup({ save }: { save: Save }) {
  const { ai, prefs } = useApp();
  return (
    <Group id="ai" title={tx("AI & research")} description={window.orbitalDesktop ? tx("AI is optional. Notes, projects, reminders, search and meetings all work without it.") : tx("Orbital's AI runs on your server. API keys live in server environment variables (or the desktop app's keychain) and are never sent to the browser.")}>
      {window.orbitalDesktop && <DesktopApiKey />}
      <Row label={tx("Provider")}>{ai?.provider === "none" ? <Badge tone="warn">{tx("Not configured")}</Badge> : <span>{ai?.provider} · <span className="font-mono text-[0.82rem]">{ai?.model}</span></span>}</Row>
      <Row label={tx("Web search")}>{ai?.webSearch ? <Badge tone="ok">{tx("enabled")}</Badge> : <span className="text-mute">{tx("Not available: research uses Wikipedia and OpenAlex")}</span>}</Row>
      <Row label={tx("Embeddings")}>{ai?.embeddings}</Row>
      {ai?.provider === "none" && !window.orbitalDesktop && (
        <div className="rounded-lg border border-line bg-white/[0.02] p-4 text-[0.84rem] leading-relaxed text-mute-bright">
          {tx("To turn on AI, set this on the server and restart:")}
          <pre className="mt-2 rounded-md bg-black px-3 py-2 font-mono text-[0.8rem] text-white">{tx("ANTHROPIC_API_KEY=…")}</pre>
          {tx("Or point Orbital at any OpenAI-compatible endpoint with")} <code className="font-mono">{tx("AI_PROVIDER=openai")}</code>, <code className="font-mono">{tx("OPENAI_BASE_URL")}</code> {tx("and")} <code className="font-mono">{tx("OPENAI_MODEL")}</code>. {tx("See README.")}
        </div>
      )}
      <Row label={tx("Learn from conversations")}>
        <Select label={tx("Automatic memory extraction")} value={prefs.autoExtractMemories === false ? "off" : "on"} onChange={(v) => save({ autoExtractMemories: v === "on" })} className="w-56"
          options={[{ value: "on", label: "On: propose memories" }, { value: "off", label: "Off: only when I ask" }]} />
      </Row>
      <Row label={tx("Default chat mode")}>
        <Select label={tx("Default mode")} value={prefs.defaultMode ?? "standard"} onChange={(v) => save({ defaultMode: v })} className="w-56" options={MODES.map((m) => ({ value: m.id, label: m.label }))} />
      </Row>
      <AiFeatures />
      <AiUsage />
    </Group>
  );
}

function AiFeatures() {
  const ai = useApp((s) => s.ai);
  const server = useApp((s) => s.server);
  const on = ai?.provider !== "none";
  const browserSpeech = !!((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition) && !/Electron\//.test(navigator.userAgent);
  const rows: [string, boolean | string][] = [
    ["Answers, research synthesis, Learning mode", on],
    ["Memory extraction, opportunity discovery, operations agent", on],
    ["Contradiction lab, hypothesis verdicts, refreshing reports", on],
    ["Reading images and scanned PDFs", on],
    ["Knowledge extraction", on ? true : "basic (dates, figures, key terms)"],
    ["Source credibility", on ? true : "from address, dates and keywords"],
    ["Live web research", ai?.webSearch ?? false],
    ["Voice input", browserSpeech ? "this browser's speech recognition" : server?.transcription ? "server transcription" : localSpeechSupported ? "on this computer (private, works offline)" : false],
  ];
  return (
    <div className="rounded-lg border border-line px-4 py-3">
      <div className="label mb-2">{tx("What's available")}</div>
      <ul className="grid gap-x-6 gap-y-1.5 text-[0.82rem] sm:grid-cols-2">
        {rows.map(([label, v]) => (
          <li key={label} className="flex items-start gap-2">
            <span className={cx("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", v === true ? "bg-emerald-300" : v ? "bg-amber-200" : "bg-white/20")} />
            <span className={v ? "text-white/85" : "text-mute"}>{label}{typeof v === "string" && <span className="text-mute">: {v}</span>}{v === false && <span className="text-mute">: {label === "Voice input" ? tx("needs a newer browser") : label === "Live web research" ? tx("needs the Anthropic provider") : tx("needs an AI provider")}</span>}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AiUsage() {
  const role = useApp((s) => s.workspace?.role);
  const serverAdmin = useApp((s) => s.serverAdmin);
  const canSee = role === "owner" || role === "admin";
  const { data } = useResource<any>(canSee ? "/workspace/ai-usage" : null);
  const { data: all } = useResource<any>(serverAdmin ? "/admin/ai-usage" : null);
  if (!canSee || !data) return null;
  const n = (v: number) => v.toLocaleString(locale());
  const usd = (v: number) => v.toLocaleString(locale(), { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 3 : 2 });
  const tokens = data.tokens.input + data.tokens.output + data.tokens.cacheWrite;
  return (
    <div className="rounded-lg border border-line px-4 py-3">
      <div className="label mb-2">{tx("AI usage this month")}</div>
      <div className="flex flex-wrap gap-x-8 gap-y-1 text-[0.84rem]">
        <span><b className="font-normal text-white">{n(data.requests)}</b> <span className="text-mute">{tx("requests")}</span></span>
        <span><b className="font-normal text-white">{n(tokens)}</b> <span className="text-mute">{tx("tokens")}</span>{data.cap ? <span className="text-mute"> {tx("of {cap} allowed", { cap: n(data.cap) })}</span> : null}</span>
        <span><b className="font-normal text-white">{usd(data.costUsd)}</b> <span className="text-mute">{tx("estimated at list price")}</span></span>
        {data.failed > 0 && <span className="text-amber-200/80">{tx("{n} failed", { n: data.failed })}</span>}
      </div>
      {data.byFeature.length > 0 && <p className="mt-2 text-[0.74rem] text-mute">{data.byFeature.slice(0, 4).map((f: any) => `${f.feature.replace(/^(api|job|v1):/, "")} ${usd(f.costUsd)}`).join(" · ")}</p>}
      {serverAdmin && all && all.byWorkspace.length > 0 && (
        <p className="mt-2 text-[0.74rem] text-mute">{tx("All workspaces")}: {usd(all.costUsd)} · {all.byWorkspace.slice(0, 5).map((w: any) => `${w.name} ${usd(w.costUsd)}`).join(" · ")}</p>
      )}
    </div>
  );
}

/** For server admins: database, background jobs, email and AI at a glance, with failed jobs to retry. */

function DesktopApiKey() {
  const bridge = window.orbitalDesktop!;
  const [status, setStatus] = useState<Awaited<ReturnType<typeof bridge.status>> | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { bridge.status().then(setStatus).catch(() => {}); }, [bridge]);
  const save = async (value: string | null) => {
    setBusy(true);
    try { await bridge.setApiKey(value); toast(value ? tx("Key saved — Orbital restarted with AI enabled") : tx("Key removed")); } catch (e) { toastError(e); setBusy(false); }
  };
  return (
    <>
      <Row label={tx("Your API key")}>
        {status?.hasApiKey ? (
          <div className="flex items-center gap-3"><Badge tone="ok">{tx("saved securely")}</Badge><Button size="sm" variant="ghost" disabled={busy} onClick={() => save(null)}>{tx("Remove")}</Button></div>
        ) : (
          <div className="flex gap-2">
            <Input type="password" placeholder={tx("sk-ant-…")} value={key} onChange={(e) => setKey(e.target.value)} aria-label={tx("Anthropic API key")} autoComplete="off" />
            <Button variant="primary" loading={busy} disabled={key.trim().length < 20 || status?.secureStorage === false} onClick={() => save(key)}>{tx("Save")}</Button>
          </div>
        )}
        <p className="mt-1.5 text-[0.76rem] text-mute">{status?.secureStorage === false ? tx("Secure storage isn't available on this system, so the key can't be saved.") : tx("Encrypted with your operating system's keychain and given only to the local Orbital server.")}</p>
      </Row>
      {status && !status.hasApiKey && (
        <div className="rounded-lg border border-line bg-white/[0.02] p-4 text-[0.84rem] leading-relaxed text-mute-bright">
          <p className="text-white">{tx("Turn on AI chat, research and writing help with your own key:")}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>{tx("Go to")} <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer noopener" className="underline decoration-white/30 underline-offset-2 hover:text-white">console.anthropic.com</a> {tx("and create a free account.")}</li>
            <li>{tx("Add a little credit under Billing (you pay Anthropic only for what you use).")}</li>
            <li>{tx("Under API Keys, click Create Key, copy it, and paste it above.")}</li>
          </ol>
        </div>
      )}
    </>
  );
}

/** Desktop app: API key in the OS keychain-backed store. Web: link to download the desktop app. */
