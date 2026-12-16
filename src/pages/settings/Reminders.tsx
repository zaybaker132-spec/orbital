import { useState } from "react";
import { Link } from "react-router-dom";
import { BellRing } from "lucide-react";
import { useApp } from "@/state/app";
import { Badge, Button, Select } from "@/components/ui";
import { tx } from "@/i18n";
import { Group, Row } from "./layout";
import type { Save } from "./layout";

export function RemindersGroup({ save }: { save: Save }) {
  const prefs = useApp((s) => s.prefs);
  return (
    <Group id="reminders" title={tx("Reminders & focus")}>
      <NotificationsRow />
      <Row label={tx("Suggestions")}>
        <Select label={tx("Orbital noticed")} value={prefs.nudges === false ? "off" : "on"} onChange={(v) => save({ nudges: v === "on" })} className="w-72"
          options={[{ value: "on", label: "Show what Orbital notices slipping" }, { value: "off", label: "Only reminders I set" }]} />
        <p className="mt-1.5 text-[0.76rem] text-mute">{tx("Overdue tasks, approaching deadlines, stalled projects, unfinished ideas and out-of-date reports, on the Reminders page.")}</p>
      </Row>
      <Row label={tx("Focus session length")}>
        <Select label={tx("Default focus length")} value={String(prefs.focusMinutes ?? 50)} onChange={(v) => save({ focusMinutes: Number(v) })} className="w-56"
          options={[{ value: "25", label: "25 minutes" }, { value: "50", label: "50 minutes" }, { value: "90", label: "90 minutes" }]} />
      </Row>
      <Row label={tx("Knowledge health")}><Link to="/maintenance" className="text-white/85 underline decoration-white/20 hover:text-white">{tx("Review cleanup suggestions →")}</Link><p className="mt-1 text-[0.76rem] text-mute">{tx("Orbital checks daily for duplicates, conflicts, outdated and disconnected knowledge. Nothing changes until you choose.")}</p></Row>
    </Group>
  );
}

function NotificationsRow() {
  const [perm, setPerm] = useState(() => ("Notification" in window ? Notification.permission : "unsupported"));
  return (
    <Row label={tx("Notifications")}>
      {perm === "granted" ? <span className="flex items-center gap-2"><Badge tone="ok">{tx("on")}</Badge><span className="text-[0.8rem] text-mute">{tx("Reminders notify you when Orbital is in the background (held during focus sessions).")}</span></span>
        : perm === "denied" ? <span className="text-[0.84rem] text-mute">{tx("Blocked in your browser's site settings: reminders still appear inside Orbital.")}</span>
        : perm === "unsupported" ? <span className="text-[0.84rem] text-mute">{tx("Not supported here: reminders appear inside Orbital.")}</span>
        : <Button size="sm" icon={<BellRing size={13} />} onClick={() => Notification.requestPermission().then(setPerm)}>{tx("Turn on notifications")}</Button>}
    </Row>
  );
}
