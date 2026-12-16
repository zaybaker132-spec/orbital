import { useApp } from "@/state/app";
import { toast } from "@/state/ui";
import { Button, Select } from "@/components/ui";
import { tx } from "@/i18n";
import { setThemePref, useThemePref, type ThemePref } from "@/lib/theme";
import { Group, Row } from "./layout";
import type { Save } from "./layout";

export function AppearanceGroup({ save }: { save: Save }) {
  const prefs = useApp((s) => s.prefs);
  return (
    <Group id="appearance" title={tx("Appearance")} description={tx("Choose dark or light, or match your computer's setting.")}>
      <Row label={tx("Theme")}>
        <ThemeSelect />
      </Row>
      <Row label={tx("Reduced motion")}>
        <Select label={tx("Reduced motion")} value={prefs.reducedMotion ?? "system"} onChange={(v) => save({ reducedMotion: v })} className="w-56"
          options={[{ value: "system", label: "Follow system" }, { value: "on", label: "Reduce motion" }, { value: "off", label: "Full motion" }]} />
      </Row>
      <Row label={tx("Particle density")}>
        <Select label={tx("Particle density")} value={prefs.particleDensity ?? "auto"} onChange={(v) => save({ particleDensity: v })} className="w-72"
          options={[{ value: "auto", label: "Automatic (adapts to frame rate)" }, { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }]} />
      </Row>
      <Row label={tx("Intro animation")}><Button size="sm" variant="ghost" onClick={() => { try { sessionStorage.removeItem("orbital.intro"); } catch { /* ignore */ } toast(tx("The formation will play next time the Core opens")); }}>{tx("Replay it next time")}</Button></Row>
    </Group>
  );
}

function ThemeSelect() {
  const pref = useThemePref();
  return (
    <Select label={tx("Theme")} value={pref} onChange={(v) => setThemePref(v as ThemePref)} className="w-56"
      options={[{ value: "system", label: "Match my computer" }, { value: "dark", label: "Dark" }, { value: "light", label: "Light" }]} />
  );
}
