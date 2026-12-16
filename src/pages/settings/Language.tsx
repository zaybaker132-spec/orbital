import { useApp } from "@/state/app";
import { toastError } from "@/state/ui";
import { Select } from "@/components/ui";
import { LANGUAGES, language, resolveLanguage, setLanguage, tx } from "@/i18n";
import { Group, Row } from "./layout";

export function LanguageGroup() {
  const { prefs, setPrefs } = useApp();
  return (
    <Group id="language" title={tx("Language")} description={tx("The whole interface, Orbital's answers, research reports, voice and dates use this language.")}>
      <Row label={tx("Language")}>
        <Select label={tx("Language")} value={prefs.language ?? "auto"} className="w-72"
          onChange={async (v) => { try { await setPrefs({ language: v as any }); setLanguage(v); location.reload(); } catch (e) { toastError(e); } }}
          options={[{ value: "auto", label: tx("Match this device ({name})", { name: LANGUAGES.find((l) => l.code === resolveLanguage("auto"))!.native }) }, ...LANGUAGES.map((l) => ({ value: l.code, label: l.code === language() ? l.native : `${l.native} · ${tx(l.name)}` }))]} />
      </Row>
      <p className="text-[0.76rem] text-mute">{tx("Things you write and documents you import stay in their own language. Changing this reloads Orbital.")}</p>
    </Group>
  );
}
