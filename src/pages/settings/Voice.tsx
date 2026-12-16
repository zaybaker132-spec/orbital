import { useEffect, useState } from "react";
import { Volume2 } from "lucide-react";
import { useApp } from "@/state/app";
import { availableVoices, canSpeak, speak } from "@/lib/voice";
import { Button, Select } from "@/components/ui";
import { tx } from "@/i18n";
import { Group, Row } from "./layout";

export function VoiceGroup({ save }: { save: (p: any) => void }) {
  const prefs = useApp((s) => s.prefs);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => availableVoices());
  useEffect(() => {
    if (!canSpeak()) return;
    const update = () => setVoices(availableVoices());
    window.speechSynthesis.addEventListener?.("voiceschanged", update);
    return () => window.speechSynthesis.removeEventListener?.("voiceschanged", update);
  }, []);
  const [rate, setRate] = useState(prefs.voiceRate ?? 1.03);
  return (
    <Group id="voice" title={tx("Voice")} description={tx("Talk to Orbital from the chat box. Spoken answers use your computer's own voices.")}>
      <Row label={tx("Speak answers")}>
        <Select label={tx("Speak answers aloud")} value={prefs.speakAnswers === false ? "off" : "on"} onChange={(v) => save({ speakAnswers: v === "on" })} className="w-56"
          options={[{ value: "on", label: "Read answers aloud" }, { value: "off", label: "Show answers as text only" }]} />
      </Row>
      {canSpeak() ? (
        <>
          <Row label={tx("Voice")}>
            <Select label={tx("Voice")} value={prefs.voiceName ?? ""} onChange={(v) => save({ voiceName: v })} className="w-72"
              options={[{ value: "", label: "Automatic (best available)" }, ...voices.map((v) => ({ value: v.name, label: `${v.name}${v.localService ? "" : " · online"}` }))]} />
          </Row>
          <Row label={tx("Speed")}>
            <div className="flex items-center gap-3">
              <input type="range" min={0.7} max={1.5} step={0.05} value={rate} onChange={(e) => setRate(Number(e.target.value))} onMouseUp={() => save({ voiceRate: rate })} onKeyUp={() => save({ voiceRate: rate })} onTouchEnd={() => save({ voiceRate: rate })} aria-label={tx("Speaking speed")} className="w-48 accent-white" />
              <span className="w-10 font-mono text-[0.8rem] text-mute">{rate.toFixed(2)}×</span>
              <Button size="sm" variant="ghost" icon={<Volume2 size={13} />} onClick={() => speak("This is how Orbital will sound when it reads your answers.", { rate, voiceName: prefs.voiceName })}>{tx("Test")}</Button>
            </div>
          </Row>
        </>
      ) : <Row label={tx("Voice")}><span className="text-mute">{tx("This browser can't speak, so answers appear as text.")}</span></Row>}
    </Group>
  );
}
