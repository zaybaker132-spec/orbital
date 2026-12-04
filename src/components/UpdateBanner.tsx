import { useEffect, useState } from "react";
import { Download, RefreshCw, X } from "lucide-react";
import { Button, cx } from "./ui";
import { tx } from "@/i18n";

/**
 * Desktop app: a newer Orbital is out. Windows/Linux have already downloaded it ("Update now"
 * restarts into it); a Mac without an Apple-signed build gets a link to the download page instead.
 *
 * UpdatePrompt: a card in the corner asking "Update now" or "Later". Later hides it for a day
 * (the update still installs by itself the next time Orbital quits). UpdateBanner: the quiet line
 * in the sidebar that stays until the update is done.
 */
type Update = { state: "available" | "ready"; version: string };
const LATER_KEY = "orbital.update.later";
const LATER_MS = 24 * 60 * 60_000;

function useUpdate() {
  const bridge = window.orbitalDesktop;
  const [u, setU] = useState<Update | null>(null);
  useEffect(() => {
    if (!bridge?.getUpdate) return;
    void bridge.getUpdate().then((x) => x && setU(x)).catch(() => {});
    return bridge.onUpdate?.((x) => setU(x));
  }, [bridge]);
  const install = () => void bridge?.installUpdate?.();
  return { u, install };
}

function snoozed(u: Update) {
  try {
    const v = JSON.parse(localStorage.getItem(LATER_KEY) || "null");
    return v?.version === u.version && v?.state === u.state && Date.now() < v.until;
  } catch { return false; }
}
function snooze(u: Update) {
  try { localStorage.setItem(LATER_KEY, JSON.stringify({ version: u.version, state: u.state, until: Date.now() + LATER_MS })); } catch { /* storage off: it asks again next launch */ }
}

export function UpdatePrompt() {
  const { u, install } = useUpdate();
  const [later, setLater] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setLater(false), [u?.version, u?.state]);
  if (!u || later || snoozed(u)) return null;
  const ready = u.state === "ready";
  const dismiss = () => { snooze(u); setLater(true); };
  return (
    <div role="dialog" aria-labelledby="update-title" aria-describedby="update-body"
      onKeyDown={(e) => { if (e.key === "Escape") dismiss(); }}
      className="fixed bottom-5 right-5 z-[60] w-[min(22rem,calc(100vw-2.5rem))] rounded-xl border border-line-strong bg-ink-1 p-4 shadow-[0_12px_40px_rgba(0,0,0,0.55)]">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/25">
          {ready ? <RefreshCw size={13} /> : <Download size={13} />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="update-title" className="text-[0.92rem] text-white">{tx("Update available")}</h2>
          <p id="update-body" className="mt-1 text-[0.8rem] leading-relaxed text-mute-bright">
            {ready
              ? tx("Orbital {v} is ready to install. Updating takes a few seconds and reopens Orbital; your work is saved.", { v: u.version })
              : tx("Orbital {v} is out. Download it from the website and replace this copy; your work stays where it is.", { v: u.version })}
          </p>
          {ready && <p className="mt-1 text-[0.74rem] text-mute">{tx("If you choose Later, it installs by itself the next time you quit Orbital.")}</p>}
        </div>
        <button aria-label={tx("Later")} className="shrink-0 text-mute hover:text-white" onClick={dismiss}><X size={14} /></button>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={dismiss}>{tx("Later")}</Button>
        <Button size="sm" variant="primary" loading={busy} autoFocus onClick={() => { setBusy(true); install(); if (!ready) { setBusy(false); dismiss(); } }}>
          {ready ? tx("Update now") : tx("Download")}
        </Button>
      </div>
    </div>
  );
}

export function UpdateBanner({ collapsed }: { collapsed: boolean }) {
  const { u, install } = useUpdate();
  if (!u) return null;
  const ready = u.state === "ready";
  if (collapsed) {
    return (
      <button title={ready ? tx("Update now") : tx("Download")} aria-label={ready ? tx("Update now") : tx("Download")} onClick={install}
        className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-lg border border-white/30 text-white hover:bg-white/[0.06]">
        {ready ? <RefreshCw size={13} /> : <Download size={13} />}
      </button>
    );
  }
  return (
    <div className={cx("mx-2.5 mb-2 flex items-center gap-2 rounded-lg border border-white/30 px-3 py-2 text-[0.78rem] text-white")} role="status">
      {ready ? <RefreshCw size={13} className="shrink-0" /> : <Download size={13} className="shrink-0" />}
      <button className="min-w-0 flex-1 text-left leading-snug hover:underline" onClick={install}>
        {ready ? tx("Orbital {v} is ready · Update now", { v: u.version }) : tx("Orbital {v} is available · Download", { v: u.version })}
      </button>
    </div>
  );
}
