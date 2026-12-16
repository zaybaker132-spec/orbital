import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "@/state/app";
import { tx } from "@/i18n";
import { Group, Row } from "./layout";

export function AboutGroup() {
  const server = useApp((s) => s.server);
  const [desktopVersion, setDesktopVersion] = useState<string | null>(null);
  useEffect(() => { window.orbitalDesktop?.status().then((s) => setDesktopVersion(s.version)).catch(() => {}); }, []);
  return (
    <Group id="about" title={tx("About")}>
      <Row label={tx("Version")}>{tx("Orbital")} {desktopVersion ?? server?.version ?? ""}{desktopVersion ? tx(" (desktop)") : ""}</Row>
      <Row label={tx("Database")}>{server?.database === "postgres" ? tx("PostgreSQL") : tx("Built-in (stored on this server)")}</Row>
      <Row label={tx("Pages")}><span className="text-[0.84rem]"><Link to="/maintenance" className="underline decoration-white/20 hover:text-white">{tx("Knowledge health")}</Link> · <Link to="/search" className="underline decoration-white/20 hover:text-white">{tx("Search")}</Link> · <Link to="/hypotheses" className="underline decoration-white/20 hover:text-white">{tx("Hypotheses")}</Link> · <Link to="/reminders" className="underline decoration-white/20 hover:text-white">{tx("Reminders")}</Link></span></Row>
    </Group>
  );
}
