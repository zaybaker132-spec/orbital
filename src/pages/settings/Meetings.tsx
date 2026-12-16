import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "@/state/app";
import { Badge } from "@/components/ui";
import { tx } from "@/i18n";
import { Group, Row } from "./layout";

export function MeetingsGroup() {
  const server = useApp((s) => s.server);
  const [perm, setPerm] = useState<{ camera?: string; microphone?: string }>({});
  useEffect(() => {
    const q = (name: string) => (navigator.permissions?.query({ name: name as PermissionName }).then((r) => r.state).catch(() => undefined) ?? Promise.resolve(undefined));
    Promise.all([q("camera"), q("microphone")]).then(([camera, microphone]) => setPerm({ camera, microphone }));
  }, []);
  const label = (s?: string) => (s === "granted" ? tx("allowed") : s === "denied" ? tx("blocked") : tx("asked when you join"));
  return (
    <Group id="meetings" title={tx("Meetings")} description={tx("Video rooms joined by code. Audio and video go directly between participants.")}>
      <Row label={tx("Camera & microphone")}><span className="text-[0.84rem]">{tx("Camera: {camera} · Microphone: {microphone}", { camera: label(perm.camera), microphone: label(perm.microphone) })}</span></Row>
      <Row label={tx("Room size")}>{tx("Up to {n} people", { n: server?.maxParticipants ?? 8 })}</Row>
      <Row label={tx("Strict networks")}>{server?.turn ? <Badge tone="ok">{tx("relay configured")}</Badge> : <span className="text-[0.84rem] text-mute">{tx("No relay server: people on some office or mobile networks may not connect. See docs/MEETINGS.md (TURN).")}</span>}</Row>
      <Row label={tx("Start or join")}><Link to="/meetings" className="text-white/85 underline decoration-white/20 hover:text-white">{tx("Meetings →")}</Link></Row>
    </Group>
  );
}
