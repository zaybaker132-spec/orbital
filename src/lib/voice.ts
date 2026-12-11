import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { language, locale } from "@/i18n";
import { localSpeechSupported, prepareLocalSpeech, transcribeLocally, useModelStatus } from "./localSpeech";

/**
 * Voice in and out.
 *  - Speech to text: the browser's own recogniser when it has one (Chrome, Edge, Safari). Otherwise
 *    record with the microphone and transcribe the clip: with the server's transcription service if
 *    one is configured, or else on this computer with Whisper (localSpeech.ts) — the desktop app,
 *    Firefox. On-device needs a one-time model download and then works offline, for free.
 *  - Text to speech: the system voices through speechSynthesis.
 */

type Engine = "browser" | "server" | "local" | "none";
const SR: any = typeof window !== "undefined" ? (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition : null;
/** Electron exposes webkitSpeechRecognition but it can't reach a recognition service. */
const isElectron = typeof navigator !== "undefined" && /Electron\//.test(navigator.userAgent);
const browserRecognition = !!SR && !isElectron;

let serverConfig: Promise<boolean> | null = null;
const serverTranscription = () => (serverConfig ??= api.get("/voice/config").then((c) => !!c.serverTranscription).catch(() => false));

export function useSpeechInput(opts: { onFinal: (text: string) => void; onInterim?: (text: string) => void; continuous?: boolean }) {
  const [engine, setEngine] = useState<Engine>(browserRecognition ? "browser" : localSpeechSupported ? "local" : "none");
  const model = useModelStatus();
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const cb = useRef(opts);
  cb.current = opts;
  const stopRef = useRef<() => void>(() => {});

  useEffect(() => { if (!browserRecognition) serverTranscription().then((ok) => setEngine(ok ? "server" : localSpeechSupported ? "local" : "none")); }, []);

  const start = useCallback(async () => {
    setError(null);
    if (engine === "browser") {
      const rec = new SR();
      rec.lang = locale();
      rec.interimResults = true;
      rec.continuous = !!cb.current.continuous;
      let finalText = "";
      rec.onresult = (e: any) => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        cb.current.onInterim?.((finalText + interim).trim());
        if (!cb.current.continuous && finalText.trim()) { /* wait for onend */ }
      };
      rec.onerror = (e: any) => {
        if (e.error === "no-speech" || e.error === "aborted") return;
        setError(e.error === "not-allowed" || e.error === "service-not-allowed" ? "Microphone access was blocked. Allow it in your browser's site settings." : e.error === "network" ? "Speech recognition needs an internet connection in this browser." : "Couldn't hear that. Try again.");
      };
      rec.onend = () => {
        setListening(false);
        setLevel(0);
        const t = finalText.trim();
        if (t) cb.current.onFinal(t);
      };
      // The browser's recogniser doesn't say how loud you are: measure it alongside, for the orb.
      let meter = null as (() => void) | null, ended = false;
      navigator.mediaDevices?.getUserMedia({ audio: true }).then((s) => {
        if (ended) { s.getTracks().forEach((t) => t.stop()); return; } // already finished listening
        const ctx = new AudioContext(), an = ctx.createAnalyser();
        an.fftSize = 1024; ctx.createMediaStreamSource(s).connect(an);
        const buf = new Uint8Array(an.fftSize);
        const timer = setInterval(() => {
          an.getByteTimeDomainData(buf);
          let sum = 0; for (const v of buf) sum += (v - 128) ** 2;
          setLevel(Math.min(1, Math.sqrt(sum / buf.length) / 25));
        }, 80);
        meter = () => { clearInterval(timer); s.getTracks().forEach((t) => t.stop()); void ctx.close(); };
      }).catch(() => { /* level is optional */ });
      const prevEnd = rec.onend;
      rec.onend = (ev: any) => { ended = true; meter?.(); meter = null; prevEnd?.(ev); };
      stopRef.current = () => { try { rec.stop(); } catch { /* already stopped */ } };
      try { rec.start(); setListening(true); } catch { ended = true; meter?.(); setError("Couldn't start listening."); }
      return;
    }
    if (engine === "server" || engine === "local") {
      // On this computer: start getting the speech model ready while the person talks.
      if (engine === "local") void prepareLocalSpeech().catch(() => {});
      let stream: MediaStream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
      catch { setError("Microphone access was blocked. Allow it in your system or browser settings."); return; }
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
      const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      // End of speech: about 1.3 s of quiet after some speech (or a 60 s cap).
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      let spoke = false, quietSince = Date.now();
      const began = Date.now();
      const timer = setInterval(() => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += (v - 128) ** 2;
        const rms = Math.sqrt(sum / buf.length);
        setLevel(Math.min(1, rms / 25));
        if (rms > 6) { spoke = true; quietSince = Date.now(); }
        if ((spoke && Date.now() - quietSince > 1300) || Date.now() - began > 60_000 || (!spoke && Date.now() - began > 12_000)) stop();
      }, 100);
      const stop = () => { if (recorder.state !== "inactive") recorder.stop(); };
      recorder.onstop = async () => {
        clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        ctx.close();
        setListening(false);
        setLevel(0);
        if (!spoke || !chunks.length) return;
        setTranscribing(true);
        const clip = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        const lang = language();
        try {
          if (engine === "local") {
            const text = await transcribeLocally(clip, /^[a-z]{2}$/.test(lang) ? lang : undefined, 5 * 60);
            if (text) cb.current.onFinal(text);
          } else {
            const fd = new FormData();
            fd.append("audio", clip, "speech");
            if (/^[a-z]{2}$/.test(lang)) fd.append("language", lang);
            const r = await api.upload("/voice/transcribe", fd);
            if (r.text) cb.current.onFinal(r.text);
          }
        } catch (e: any) { setError(e?.message ?? "Couldn't transcribe that."); }
        finally { setTranscribing(false); }
      };
      stopRef.current = stop;
      recorder.start(250);
      setListening(true);
      return;
    }
    setError("Voice input needs a newer browser. Try Chrome, Edge or Safari.");
  }, [engine]);

  const stop = useCallback(() => stopRef.current(), []);
  useEffect(() => () => stopRef.current(), []);
  return { engine, listening, transcribing, level, error, start, stop, available: engine !== "none", model };
}

/** Markdown answer → something pleasant to hear: no code, URLs, citation markers or symbols. */
export function speakable(md: string) {
  return md
    .replace(/```[\s\S]*?```/g, " (code shown on screen) ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[(?:[MSDN]?\d+(?:\s*,\s*[MSDN]?\d+)*)\]/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/^\|.*\|$/gm, "")
    .replace(/(^|\W)_([^_\n]+)_(?=\W|$)/g, "$1$2")
    .replace(/[*~>#|]/g, "")
    .replace(/\n{2,}/g, ". ")
    .replace(/([^\s.!?:;,])[ \t]*\n/g, "$1. ") // a line break (list items) is a pause too
    .replace(/\s+/g, " ")
    .replace(/(\.\s*){2,}/g, ". ")
    .replace(/([:;,?!])\s*\./g, "$1")
    .trim();
}

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window;

/** Speak in sentence-sized pieces (long single utterances get cut off in some browsers). */
export function speak(text: string, opts: { onEnd?: () => void; onWord?: () => void; rate?: number; voiceName?: string } = {}) {
  if (!canSpeak()) { opts.onEnd?.(); return () => {}; }
  const synth = window.speechSynthesis;
  synth.cancel();
  const parts = (text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? [text]).map((s) => s.trim()).filter(Boolean);
  const chunks: string[] = [];
  for (const p of parts) {
    if (chunks.length && (chunks[chunks.length - 1] + " " + p).length < 220) chunks[chunks.length - 1] += " " + p;
    else chunks.push(p);
  }
  let cancelled = false;
  const voice = pickVoice(opts.voiceName);
  chunks.forEach((c, i) => {
    const u = new SpeechSynthesisUtterance(c);
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? locale();
    u.rate = opts.rate ?? 1.03;
    // Each word as it's spoken (the orb pulses with it). Not every system voice reports words.
    u.onboundary = (e) => { if (e.name === "word") opts.onWord?.(); };
    if (i === chunks.length - 1) u.onend = () => { if (!cancelled) opts.onEnd?.(); };
    u.onerror = () => { if (i === chunks.length - 1 && !cancelled) opts.onEnd?.(); };
    synth.speak(u);
  });
  if (!chunks.length) opts.onEnd?.();
  return () => { cancelled = true; synth.cancel(); };
}

/** The system voices for the person's language, best-sounding first (for Settings). */
export function availableVoices(): SpeechSynthesisVoice[] {
  if (!canSpeak()) return [];
  const lang = language();
  const all = window.speechSynthesis.getVoices();
  const same = all.filter((v) => v.lang.toLowerCase().startsWith(lang));
  return (same.length ? same : all).sort((a, b) => Number(/natural|neural|premium|enhanced|google/i.test(b.name)) - Number(/natural|neural|premium|enhanced|google/i.test(a.name)));
}

function pickVoice(preferred?: string): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  const lang = locale().toLowerCase();
  // A saved voice is used only while it speaks the interface language (switching language picks a new one).
  if (preferred) { const v = voices.find((x) => x.name === preferred); if (v && v.lang.toLowerCase().startsWith(lang.slice(0, 2))) return v; }
  const same = voices.filter((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2)));
  // Prefer natural-sounding voices where the system has them.
  return same.find((v) => /natural|neural|premium|enhanced|google/i.test(v.name)) ?? same.find((v) => v.lang.toLowerCase() === lang) ?? same[0] ?? null;
}
