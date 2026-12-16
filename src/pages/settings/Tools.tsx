import { useEffect, useState } from "react";
import { Monitor, FolderOpen } from "lucide-react";
import { useApp } from "@/state/app";
import { ClipBookmarklet } from "../Clip";
import { toastError } from "@/state/ui";
import { Button } from "@/components/ui";
import { tx } from "@/i18n";
import { Group, Row } from "./layout";

/** Desktop app and web clipper. */
export function ToolsGroup() {
  return (
    <section id="tools" className="scroll-mt-6 space-y-12">
      <DesktopGroup />
      <Group title={tx("Web clipper")} description={tx("Save any web page, or the part you select, into Knowledge.")}>
        <Row label={tx("Bookmarklet")}><ClipBookmarklet /><p className="mt-1.5 text-[0.76rem] text-mute">{tx("Drag it to your browser's bookmarks bar, then click it on any page. You can also use Knowledge → Clip a page.")}</p></Row>
      </Group>
    </section>
  );
}

function DesktopGroup() {
  const bridge = window.orbitalDesktop;
  const downloadUrl = useApp((s) => s.downloadUrl);
  const [status, setStatus] = useState<Awaited<ReturnType<NonNullable<typeof bridge>["status"]>> | null>(null);
  useEffect(() => { bridge?.status().then(setStatus).catch(() => {}); }, [bridge]);
  if (!bridge) {
    return (
      <Group title={tx("Desktop app")} description={tx("Orbital runs as a native app on macOS, Windows and Linux, with its own private database on your computer.")}>
        {downloadUrl ? <a href={downloadUrl} target="_blank" rel="noreferrer noopener"><Button icon={<Monitor size={14} />}>{tx("Download Orbital for desktop")}</Button></a>
          : <p className="text-[0.84rem] text-mute">{tx("Installers are built from this codebase (see docs/DESKTOP.md). Set")} <code className="font-mono">{tx("ORBITAL_DOWNLOAD_URL")}</code> {tx("on the server to show a download button here.")}</p>}
        <p className="text-[0.8rem] text-mute">{tx("You can also install this web app from your browser's address bar (Chrome, Edge) for a dock or taskbar icon.")}</p>
      </Group>
    );
  }
  return (
    <Group title={tx("Desktop")} description={tx("Orbital {v0} · your data lives only on this computer.", { v0: status?.version ?? "" })}>
      <BackgroundRows />
      <Row label={tx("Data")}><Button size="sm" icon={<FolderOpen size={13} />} onClick={() => bridge.openDataFolder()}>{tx("Open data folder")}</Button></Row>
    </Group>
  );
}

/** Keep running in the menu bar / tray so reminders arrive with the window closed; open at login. */

function BackgroundRows() {
  const bridge = window.orbitalDesktop;
  const [st, setSt] = useState<OrbitalDesktopSettings | null>(null);
  useEffect(() => { bridge?.getSettings?.().then(setSt).catch(() => {}); }, [bridge]);
  if (!bridge?.setSettings || !st) return null;
  const set = async (patch: Partial<OrbitalDesktopSettings>) => { try { setSt(await bridge.setSettings!(patch)); } catch (e) { toastError(e); } };
  const mac = navigator.platform.toLowerCase().includes("mac");
  return (
    <>
      <Row label={tx("In the background")}>
        <label className="flex items-start gap-2.5">
          <input type="checkbox" className="mt-1 accent-white" checked={st.background} onChange={(e) => set({ background: e.target.checked })} />
          <span>{tx("Keep Orbital running when the window is closed")}<span className="block text-[0.76rem] text-mute">{mac ? tx("Orbital stays in the menu bar so reminders still reach you. Quit from its menu-bar icon.") : tx("Orbital stays in the system tray so reminders still reach you. Quit from its tray icon.")}</span></span>
        </label>
      </Row>
      {st.loginSupported && (
        <Row label={tx("At login")}>
          <label className="flex items-start gap-2.5">
            <input type="checkbox" className="mt-1 accent-white" checked={st.openAtLogin} onChange={(e) => set({ openAtLogin: e.target.checked })} />
            <span>{tx("Open Orbital when you log in to your computer")}<span className="block text-[0.76rem] text-mute">{tx("It starts quietly in the background, so reminders work from the moment your computer is on.")}</span></span>
          </label>
        </Row>
      )}
    </>
  );
}

/** Server admins (ORBITAL_ADMIN_EMAILS) see who has joined the public waitlist. */
