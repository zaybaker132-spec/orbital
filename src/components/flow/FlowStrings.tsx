import { useEffect, useRef, useState } from "react";
import { tx } from "@/i18n";

// Adapted from the Flux handoff (components/FlowStrings.tsx): the same string field, in Orbital's theme.

export const FLOW_STAGES = [
  { key: "input", label: "Received" },
  { key: "extraction", label: "Read" },
  { key: "processing", label: "Processed" },
  { key: "classification", label: "Sorted" },
  { key: "relationships", label: "Connected" },
  { key: "storage", label: "Stored" },
  { key: "retrieval", label: "Findable" },
] as const;

export const STATUS_WORD: Record<string, string> = { queued: "Waiting", processing: "In progress", completed: "Done", failed: "Stopped" };

export interface FlowJob {
  id: string; label: string; status: string; current_stage: string | null; finished_at: string | null;
  stages: { stage: string; status: string }[];
}

// Vertical half-width of the string bundle at each control column, as a
// fraction of canvas height: an entry fan, the seven stage waists, an exit fan.
const SPREAD = [0.62, 0.3, 0.15, 0.08, 0.13, 0.06, 0.11, 0.19, 0.46];
const STRINGS = 440;

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * The data-flow "string field". Strings are ambient structure: they sway but
 * carry no meaning on their own. Every bright point is a real processing job:
 * queued at the start, a comet inside its current stage while processing,
 * a white tip at the end once stored, a pulsing marker where it stopped if it
 * failed or needs attention.
 */
export function FlowStrings({
  jobs, selectedId, onSelect, height = 440,
}: { jobs: FlowJob[]; selectedId: string | null; onSelect: (id: string) => void; height?: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ jobs, selectedId, onSelect });
  live.current = { jobs, selectedId, onSelect };
  const [hover, setHover] = useState<{ x: number; y: number; job: FlowJob } | null>(null);
  const hoverId = useRef<string | null>(null);

  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d")!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 800, H = height, raf = 0;
    const t0 = performance.now();
    let dots: { x: number; y: number; job: FlowJob }[] = [];

    // Deterministic string lanes + per-column jitter.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) / 2;
    const strings = Array.from({ length: STRINGS }, () => ({
      lane: gauss(),
      jitter: SPREAD.map(() => gauss() * 0.55),
      phase: rnd() * Math.PI * 2,
      alpha: 0.16 + rnd() * 0.34,
      width: 0.45 + rnd() * 0.55,
    }));

    const colX = () => {
      const pad = Math.max(70, W * 0.07);
      const xs = FLOW_STAGES.map((_, i) => pad + (i * (W - pad * 2)) / (FLOW_STAGES.length - 1));
      return [-W * 0.04, ...xs, W * 1.04];
    };

    const pointsFor = (si: number, time: number) => {
      const st = strings[si];
      const xs = colX();
      return xs.map((x, c) => {
        const half = SPREAD[c] * H;
        const sway = reduced ? 0 : Math.sin(time * 0.33 + st.phase + c * 0.85) * (2 + half * 0.03);
        return [x, H / 2 + (st.lane + st.jitter[c] * 0.6) * half + sway] as [number, number];
      });
    };

    // Catmull-Rom → cubic Bézier through the column points.
    const segment = (p: [number, number][], i: number) => {
      const p0 = p[Math.max(0, i - 1)], p1 = p[i], p2 = p[i + 1], p3 = p[Math.min(p.length - 1, i + 2)];
      return [p1, [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6], p2] as [number, number][];
    };
    const evalSeg = (s: [number, number][], t: number) => {
      const u = 1 - t;
      return [
        u * u * u * s[0][0] + 3 * u * u * t * s[1][0] + 3 * u * t * t * s[2][0] + t * t * t * s[3][0],
        u * u * u * s[0][1] + 3 * u * u * t * s[1][1] + 3 * u * t * t * s[2][1] + t * t * t * s[3][1],
      ];
    };
    const tracePath = (p: [number, number][]) => {
      ctx.beginPath();
      ctx.moveTo(p[0][0], p[0][1]);
      for (let i = 0; i < p.length - 1; i++) {
        const s = segment(p, i);
        ctx.bezierCurveTo(s[1][0], s[1][1], s[2][0], s[2][1], s[3][0], s[3][1]);
      }
    };

    const resize = () => {
      const r = wrap.current!.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = r.width;
      H = height;
      el.width = W * dpr;
      el.height = H * dpr;
      el.style.width = `${W}px`;
      el.style.height = `${H}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap.current!);

    const draw = () => {
      const time = (performance.now() - t0) / 1000;
      const light = document.documentElement.classList.contains("light");
      const { jobs, selectedId } = live.current;
      ctx.clearRect(0, 0, W, H);

      // Cinematic reveal: the field draws in from the left on first load.
      const reveal = reduced ? 1 : Math.min(1, time / 1.8);
      const ease = 1 - Math.pow(1 - reveal, 3);
      ctx.save();
      const fadeEdge = W * 0.12;
      const revealX = ease * (W + fadeEdge);
      ctx.beginPath();
      ctx.rect(0, 0, revealX, H);
      ctx.clip();

      const g = ctx.createLinearGradient(0, 0, W, 0);
      const stops = light
        ? ["#2c78b0", "#2f8f94", "#b98a35", "#c0603a", "#b0336a"]
        : ["#3f93d6", "#47b3bd", "#e0a650", "#e8744f", "#de4a86"];
      stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
      ctx.strokeStyle = g;
      ctx.globalCompositeOperation = light ? "source-over" : "lighter";
      ctx.lineCap = "round";

      // Selected job's string index, so it can be highlighted.
      const sel = selectedId ? hash(selectedId) % STRINGS : -1;
      const dimAll = sel >= 0 ? 0.55 : 1;
      for (let i = 0; i < STRINGS; i++) {
        if (i === sel) continue;
        const st = strings[i];
        ctx.globalAlpha = st.alpha * dimAll * (light ? 0.8 : 1);
        ctx.lineWidth = st.width;
        tracePath(pointsFor(i, time));
        ctx.stroke();
      }
      ctx.restore();

      // Soft bloom at each stage waist.
      const xs = colX();
      if (!light) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        FLOW_STAGES.forEach((_, i) => {
          const x = xs[i + 1];
          if (x > revealX) return;
          const r = SPREAD[i + 1] * H * 1.6;
          const rg = ctx.createRadialGradient(x, H / 2, 0, x, H / 2, r);
          const active = jobs.some((j) => j.status === "processing" && j.current_stage === FLOW_STAGES[i].key);
          rg.addColorStop(0, `rgba(255,240,230,${active ? 0.16 + 0.06 * Math.sin(time * 4) : 0.05})`);
          rg.addColorStop(1, "rgba(255,240,230,0)");
          ctx.fillStyle = rg;
          ctx.fillRect(x - r, H / 2 - r, r * 2, r * 2);
        });
        ctx.restore();
      }

      // Highlighted string for the selected job.
      if (sel >= 0) {
        ctx.save();
        ctx.globalCompositeOperation = light ? "source-over" : "lighter";
        ctx.strokeStyle = g;
        for (const [w, a] of [[6, 0.12], [2.2, 0.35], [1.1, 1]] as const) {
          ctx.globalAlpha = a;
          ctx.lineWidth = w;
          tracePath(pointsFor(sel, time));
          ctx.stroke();
        }
        ctx.restore();
      }

      // Real items.
      dots = [];
      const white = light ? "#16161a" : "#ffffff";
      const stageIndex = (k: string | null) => FLOW_STAGES.findIndex((s) => s.key === k);
      for (const job of jobs) {
        const si = hash(job.id) % STRINGS;
        const p = pointsFor(si, time);
        let x: number, y: number, color = white, r = 1.6, comet = false;
        if (job.status === "completed") {
          // Resting tip at the end of the string, just past retrieval.
          const s = segment(p, p.length - 2);
          [x, y] = evalSeg(s, 0.22 + (hash(job.id) % 100) / 1000);
          const recent = job.finished_at ? Date.now() - new Date(job.finished_at).getTime() < 60_000 : false;
          r = recent ? 2.6 + Math.sin(time * 6) * 0.6 : 1.5;
        } else if (job.status === "queued") {
          [x, y] = evalSeg(segment(p, 0), 0.85);
          color = light ? "#555" : "#c9c9c4";
          r = 1.8;
        } else if (job.status === "processing") {
          // Comet looping through the segment that leads into its current stage.
          const idx = Math.max(0, stageIndex(job.current_stage)); // stage i sits at column i+1
          const t = reduced ? 0.6 : (time * 0.9 + (hash(job.id) % 100) / 100) % 1;
          [x, y] = evalSeg(segment(p, idx), t);
          r = 2.4;
          comet = true;
          if (!reduced) {
            ctx.save();
            ctx.globalCompositeOperation = light ? "source-over" : "lighter";
            for (let k = 1; k <= 14; k++) {
              const [tx, ty] = evalSeg(segment(p, idx), Math.max(0, t - k * 0.018));
              ctx.globalAlpha = (1 - k / 15) * 0.55;
              ctx.fillStyle = k < 5 ? "#ffe6c8" : "#e0a650";
              ctx.beginPath();
              ctx.arc(tx, ty, r * (1 - k / 18), 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
        } else {
          // Stopped: held at the stage that failed or needs attention.
          const stopped = job.stages.findIndex((s) => s.status === "failed" || s.status === "needs_attention");
          [x, y] = p[Math.max(0, stopped) + 1];
          color = job.status === "failed" ? "#de4a86" : "#e0a650";
          r = 2.4 + (reduced ? 0 : Math.sin(time * 3 + si) * 0.6);
        }
        if (x > revealX) continue;
        const isSel = job.id === selectedId || job.id === hoverId.current;
        ctx.save();
        if (!light && (comet || isSel || color !== white)) {
          const halo = ctx.createRadialGradient(x, y, 0, x, y, r * 6);
          halo.addColorStop(0, color === white ? "rgba(255,255,255,0.45)" : `${color}88`);
          halo.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = halo;
          ctx.fillRect(x - r * 6, y - r * 6, r * 12, r * 12);
        }
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, isSel ? r + 1.5 : r, 0, Math.PI * 2);
        ctx.fill();
        if (isSel) {
          ctx.strokeStyle = color;
          ctx.globalAlpha = 0.6;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.arc(x, y, r + 6, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
        dots.push({ x, y, job });
      }

      // Stage columns: hairline ticks.
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = light ? "rgba(20,20,24,0.18)" : "rgba(242,241,237,0.12)";
      ctx.setLineDash([1, 4]);
      for (let i = 1; i <= FLOW_STAGES.length; i++) {
        ctx.beginPath();
        ctx.moveTo(xs[i], 34);
        ctx.lineTo(xs[i], H / 2 - SPREAD[i] * H - 10);
        ctx.moveTo(xs[i], H / 2 + SPREAD[i] * H + 10);
        ctx.lineTo(xs[i], H - 30);
        ctx.stroke();
      }
      ctx.restore();
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    const pick = (e: PointerEvent | MouseEvent) => {
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      let best: (typeof dots)[number] | null = null, bd = 12;
      for (const d of dots) {
        const dist = Math.hypot(d.x - px, d.y - py);
        if (dist < bd) { bd = dist; best = d; }
      }
      return best;
    };
    const onMove = (e: PointerEvent) => {
      const d = pick(e);
      el.style.cursor = d ? "pointer" : "default";
      if ((d?.job.id ?? null) !== hoverId.current) {
        hoverId.current = d?.job.id ?? null;
        setHover(d ? { x: d.x, y: d.y, job: d.job } : null);
      }
    };
    const onClick = (e: MouseEvent) => {
      const d = pick(e);
      if (d) live.current.onSelect(d.job.id);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("click", onClick);
    el.addEventListener("pointerleave", () => { hoverId.current = null; setHover(null); });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("click", onClick);
    };
  }, [height]);

  return (
    <div ref={wrap} className="relative w-full select-none" style={{ height }}>
      <canvas ref={canvas} className="block" role="img" aria-label={tx("Data flow: {n} items across seven stages", { n: jobs.length })} />
      {/* Stage labels, positioned on the same columns as the canvas waists. */}
      <StageLabels />
      {hover && (
        <div className="pointer-events-none absolute z-10 w-max max-w-64 -translate-x-1/2 -translate-y-full rounded-lg border border-line-strong bg-ink-2/95 px-3 py-2 text-[12px] backdrop-blur"
          style={{ left: hover.x, top: hover.y - 12, boxShadow: "var(--shadow)" }} role="tooltip">
          <div className="truncate text-white">{hover.job.label}</div>
          <div className="font-mono text-[10px] uppercase tracking-wider text-mute">
            {tx(STATUS_WORD[hover.job.status] ?? hover.job.status)}{hover.job.current_stage ? ` · ${tx(FLOW_STAGES.find((s) => s.key === hover.job.current_stage)?.label ?? hover.job.current_stage)}` : ""}
          </div>
        </div>
      )}
    </div>
  );
}

function StageLabels() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const pad = Math.max(70, w * 0.07);
  return (
    <div ref={ref} className="pointer-events-none absolute inset-0">
      {w > 0 && FLOW_STAGES.map((s, i) => {
        const x = pad + (i * (w - pad * 2)) / (FLOW_STAGES.length - 1);
        return (
          <div key={s.key} className="absolute top-2 -translate-x-1/2 text-center" style={{ left: x }}>
            <div className="font-mono text-[9.5px] text-mute-soft">{String(i + 1).padStart(2, "0")}</div>
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-mute-bright">{tx(s.label)}</div>
          </div>
        );
      })}
    </div>
  );
}
