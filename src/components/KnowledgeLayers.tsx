import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link2, Pause, Play } from "lucide-react";
import { invalidate, useResource } from "@/lib/resource";
import { useLightTheme } from "@/lib/theme";
import { LinkUp } from "@/components/LinkUp";
import { tn, tx, locale } from "@/i18n";

/**
 * What this workspace holds, stacked by where it came from: one slab per source, its thickness the
 * source's share of everything saved. The particles drift inside each slab and specks fall from the
 * grey "not linked yet" layer on top into the layers below, the way saved material becomes connected.
 *
 * Two things to do with it: click the grey layer to link those items up (each link you make sends
 * specks down into the layers when you're done), and "Watch it grow" replays how every layer filled
 * up, month by month, from the dates things were saved. All numbers are the workspace's own, from /graph/layers.
 */

type Layers = { layers: { id: string; count: number }[]; unlinked: number; nodes: number; history?: { src: string; m: string; n: number }[] };
type Row = { id: string; name: string; count: number; share: number; raw: boolean; dark: string; light: string };

// Same hue family as the Core's other charts; light mode uses deeper steps of each hue.
const COLOURS: Record<string, [string, string]> = {
  raw: ["#8b93a1", "#9aa1ad"],
  notes: ["#1fd0ff", "#0891b2"],
  files: ["#2f7dff", "#2563eb"],
  clips: ["#a6ff2e", "#4f8a00"],
  chats: ["#ff2bd6", "#c81f95"],
  memories: ["#b02bff", "#8b2fe0"],
  sources: ["#ff9a1a", "#d9600a"],
  media: ["#ffd23a", "#b07800"],
};

function layerName(id: string): string {
  switch (id) {
    case "notes": return tx("Notes");
    case "files": return tx("Files & PDFs");
    case "clips": return tx("Web clips");
    case "chats": return tx("AI conversations");
    case "memories": return tx("Memories");
    case "sources": return tx("Research sources");
    case "media": return tx("Recordings & voice");
    default: return tx("Not linked yet");
  }
}

type Geo = { w: number; h: number; W: number; D: number; cx: number; thick: number[]; ys: number[] };
type Speck = { x: number; z: number; y1: number; to: number; t0: number; dur: number; burst: boolean };

/** Months from the first saved item to this month, and each source's running total at each month. */
function buildHistory(rows: Row[], history: Layers["history"]) {
  if (!history?.length) return null;
  const first = history[0].m;
  const now = new Date();
  const months: string[] = [];
  let [y, m] = first.split("-").map(Number);
  while (y < now.getFullYear() || (y === now.getFullYear() && m <= now.getMonth() + 1)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m++; if (m > 12) { m = 1; y++; }
    if (months.length > 120) break;
  }
  if (months.length < 2) return null;
  const cum = rows.map((r) => {
    let run = 0;
    return months.map((mm) => { run += history.filter((h) => h.src === r.id && h.m === mm).reduce((a, h) => a + h.n, 0); return Math.min(run, r.count); });
  });
  return { months, cum };
}

export function KnowledgeLayers() {
  const { data } = useResource<Layers>("/graph/layers");
  const light = useLightTheme();
  const figRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [hot, setHot] = useState(-1);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [replayMonth, setReplayMonth] = useState<number | null>(null);
  const replayRef = useRef<number | null>(null);   // fractional month while replaying
  const burstRef = useRef(0);                       // specks to send down on the next frame
  const introDone = useRef(false);
  const drawRef = useRef<() => void>(() => {});
  const flyingRef = useRef<Speck[]>([]);           // survives redraws, so a burst outlives the data refresh

  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    const kept = data.layers.filter((l) => l.count > 0);
    const total = kept.reduce((a, l) => a + l.count, 0);
    const out: Row[] = kept
      .map((l) => ({ id: l.id, name: layerName(l.id), count: l.count, share: total ? (l.count / total) * 100 : 0, raw: false, dark: COLOURS[l.id]?.[0] ?? "#9ca3af", light: COLOURS[l.id]?.[1] ?? "#6b7280" }))
      .sort((a, b) => b.count - a.count);
    if (data.unlinked > 0) out.unshift({ id: "raw", name: layerName("raw"), count: data.unlinked, share: 0, raw: true, dark: COLOURS.raw[0], light: COLOURS.raw[1] });
    return out;
  }, [data]);
  const total = rows.reduce((a, r) => a + (r.raw ? 0 : r.count), 0);
  const show = total >= 3 && rows.filter((r) => !r.raw).length >= 2;
  const hist = useMemo(() => buildHistory(rows, data?.history), [rows, data]);
  const histRef = useRef(hist);
  histRef.current = hist;

  // Share of each layer's particles to draw: all of them, or during the replay, as many as had arrived by then.
  const fracOf = useCallback((i: number) => {
    const p = replayRef.current, h = histRef.current;
    if (p === null || !h) return 1;
    if (rows[i]?.raw) return 0;
    const m = Math.floor(p), f = p - m, c = h.cum[i];
    const a = c[Math.min(m, c.length - 1)], b = c[Math.min(m + 1, c.length - 1)];
    return rows[i].count ? (a + (b - a) * f) / rows[i].count : 1;
  }, [rows]);
  const fracRef = useRef(fracOf);
  fracRef.current = fracOf;

  // Particles live in a unit slab: x, z across the footprint, y through the thickness, q for size and twinkle, then velocity.
  const pts = useMemo(() => {
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    return rows.map((r) => {
      const n = r.raw ? Math.min(5000, 1200 + r.count * 30) : Math.round(500 + r.share * 30);
      const p: number[][] = [];
      for (let i = 0; i < n; i++) { const a = rnd() * Math.PI * 2, sp = (r.raw ? 0.012 : 0.02) + rnd() * 0.035; p.push([rnd(), rnd(), rnd(), rnd(), Math.cos(a) * sp, Math.sin(a) * sp]); }
      return p;
    });
  }, [rows]);

  // Lay the slabs out to fit the figure; thickness follows each source's share, with a floor so small ones stay visible.
  useEffect(() => {
    const fig = figRef.current;
    if (!fig || !show) return;
    const layout = () => {
      const w = fig.clientWidth, narrow = w < 640;
      const h = narrow ? 400 : 520;
      fig.style.height = h + "px";
      const side = narrow ? 86 : 190;
      const W = Math.max(120, Math.min(w - side * 2, 560)), D = W * (narrow ? 0.32 : 0.2);
      const cx = w / 2, top = 28, bottom = h - 16, gap = narrow ? 12 : 22;
      const avail = bottom - top - D - gap * (rows.length - 1);
      const hasRaw = rows[0]?.raw;
      const rawT = hasRaw ? avail * 0.3 : 0, rest = avail - rawT;
      const thick = rows.map((r) => (r.raw ? rawT : Math.max(narrow ? 6 : 9, rest * (r.share / 100) * 0.92)));
      const sum = thick.reduce((a, t, i) => a + (rows[i].raw ? 0 : t), 0);
      const scale = Math.min(1, rest / sum);
      for (let i = 0; i < thick.length; i++) if (!rows[i].raw) thick[i] *= scale;
      let y = top;
      const ys = thick.map((t) => { const y0 = y; y += t + gap; return y0; });
      setGeo({ w, h, W, D, cx, thick, ys });
    };
    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(fig);
    return () => ro.disconnect();
  }, [rows, show]);

  // Draw and animate. Pauses when scrolled away; one still frame when motion is reduced.
  const hotRef = useRef(hot);
  hotRef.current = hot;
  useEffect(() => {
    const canvas = canvasRef.current, fig = figRef.current;
    if (!canvas || !fig || !geo) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = geo.w * dpr; canvas.height = geo.h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const col = rows.map((r) => (light ? r.light : r.dark));
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const totalShare = rows.reduce((a, r) => a + r.share, 0);
    const firstReal = rows[0]?.raw ? 1 : 0;
    const pickLayer = () => { let r = rnd() * totalShare; for (let i = firstReal; i < rows.length; i++) { r -= rows[i].share; if (r <= 0) return i; } return firstReal; };
    const { W, D, cx, thick, ys } = geo;
    const proj = (x: number, z: number, yy: number, i: number): [number, number] => [cx + (x - z) * W / 2, ys[i] + (x + z) * D / 2 + yy * thick[i]];
    const flying = flyingRef.current;
    let prog = reduced || introDone.current ? 1 : 0, start = -1, last = performance.now(), now = performance.now(), raf = 0, visible = false;

    const draw = () => {
      ctx.clearRect(0, 0, geo.w, geo.h);
      const h = hotRef.current, tw = now * 0.0015;
      for (let i = rows.length - 1; i >= 0; i--) {
        const k = Math.min(1, Math.max(0, prog * 1.8 - (rows.length - 1 - i) * 0.1)), e = 1 - Math.pow(1 - k, 3);
        if (k <= 0) continue;
        const drop = (1 - e) * -140, alpha = e * (h === -1 || h === i ? 1 : 0.3), raw = rows[i].raw, t = thick[i], y0 = ys[i] + drop;
        const count = Math.round(pts[i].length * Math.max(0, Math.min(1, fracRef.current(i))));
        ctx.fillStyle = col[i];
        for (let j = 0; j < count; j++) {
          const p = pts[i][j], q = p[3], size = raw ? 1.5 + q * 1.5 : 1.3 + q * 1.7;
          ctx.globalAlpha = alpha * (raw ? 0.25 + q * 0.6 : 0.35 + q * 0.65) * (reduced ? 1 : 0.78 + 0.22 * Math.sin(tw + q * 40));
          ctx.fillRect(cx + (p[0] - p[1]) * W / 2, y0 + (p[0] + p[1]) * D / 2 + (reduced ? p[2] : 0.1 + p[2] * 0.8 + 0.1 * Math.sin(tw * 1.3 + q * 50)) * t, size, size);
        }
      }
      for (const f of flying) {
        const k = Math.min(1, Math.max(0, (now - f.t0) / f.dur)), e = k * k * (3 - 2 * k);
        if (now < f.t0 || f.to >= rows.length) continue;
        // Specks start in the grey layer, or just above the stack once nothing is left unlinked.
        const [x0, y0] = firstReal ? proj(f.x, f.z, 0.5, 0) : [proj(f.x, f.z, 0, 0)[0], ys[0] - 60];
        const [x1, y1] = proj(f.x, f.z, f.y1, f.to);
        const x = x0 + (x1 - x0) * e, y = y0 + (y1 - y0) * e;
        ctx.globalAlpha = (k < 0.15 ? k / 0.15 : k > 0.85 ? (1 - k) / 0.15 : 1) * 0.95;
        ctx.fillStyle = k < 0.35 ? (f.burst ? (light ? "#111111" : "#ffffff") : col[0]) : col[f.to];
        const s = f.burst ? 3.2 : 2.6;
        ctx.fillRect(x - s / 2, y - s / 2, s, s);
        if (f.burst) { ctx.globalAlpha *= 0.35; ctx.fillRect(x - 0.7, y - 12, 1.4, 10); }
      }
      ctx.globalAlpha = 1;
    };
    drawRef.current = () => { now = performance.now(); draw(); };
    const tick = (t: number) => {
      if (start < 0) start = t;
      prog = introDone.current ? 1 : Math.min(1, (t - start) / 2000);
      if (prog >= 1) introDone.current = true;
      const dt = Math.min(0.05, (t - last) / 1000); last = t; now = t;
      // Drift every particle across its slab, bouncing off the edges so each layer keeps its shape.
      for (const layer of pts) for (const p of layer) {
        p[0] += p[4] * dt; p[1] += p[5] * dt;
        if (p[0] < 0) { p[0] = -p[0]; p[4] = -p[4]; } else if (p[0] > 1) { p[0] = 2 - p[0]; p[4] = -p[4]; }
        if (p[1] < 0) { p[1] = -p[1]; p[5] = -p[5]; } else if (p[1] > 1) { p[1] = 2 - p[1]; p[5] = -p[5]; }
      }
      // The links you just made fall into the layers as a shower of bright specks.
      if (burstRef.current > 0 && prog >= 1) {
        const n = Math.min(80, burstRef.current * 10);
        for (let i = 0; i < n; i++) flying.push({ x: rnd(), z: rnd(), y1: rnd(), to: pickLayer(), t0: t + 250 + i * 28, dur: 1100 + rnd() * 700, burst: true });
        burstRef.current = 0;
      }
      if (firstReal === 1 && prog >= 1 && replayRef.current === null && flying.length < 30 && Math.random() < dt * 8)
        flying.push({ x: rnd(), z: rnd(), y1: rnd(), to: pickLayer(), t0: t, dur: 1400 + rnd() * 1100, burst: false });
      for (let i = flying.length - 1; i >= 0; i--) if (t - flying[i].t0 > flying[i].dur) flying.splice(i, 1);
      draw();
      if (visible) raf = requestAnimationFrame(tick);
    };
    draw();
    if (reduced) return;
    const io = new IntersectionObserver((es) => {
      const on = es[0].isIntersecting;
      if (on && !visible) { visible = true; last = performance.now(); raf = requestAnimationFrame(tick); }
      else if (!on) { visible = false; cancelAnimationFrame(raf); }
    }, { rootMargin: "80px 0px" });
    io.observe(fig);
    return () => { io.disconnect(); visible = false; cancelAnimationFrame(raf); };
  }, [geo, rows, pts, light]);

  // Watch it grow: run the months forward, filling each layer as its items arrived.
  const replayRaf = useRef(0);
  const stopReplay = useCallback(() => {
    cancelAnimationFrame(replayRaf.current);
    replayRef.current = null;
    setReplayMonth(null);
    drawRef.current();
  }, []);
  const startReplay = useCallback(() => {
    const h = histRef.current;
    if (!h) return;
    const steps = h.months.length - 1;
    const dur = Math.max(4000, Math.min(11000, steps * 550));
    const t0 = performance.now();
    figRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    const step = (t: number) => {
      // rAF timestamps can be a little earlier than t0 on the first frame, so clamp to the start.
      const k = Math.max(0, Math.min(1, (t - t0) / dur));
      const p = ((1 - Math.cos(Math.PI * k)) / 2) * steps;   // eases in and out; each month gets its moment
      replayRef.current = p;
      setReplayMonth(Math.floor(p));
      drawRef.current();
      if (k < 1) replayRaf.current = requestAnimationFrame(step);
      else replayRaf.current = window.setTimeout(stopReplay, 1400) as unknown as number;
    };
    cancelAnimationFrame(replayRaf.current);
    replayRaf.current = requestAnimationFrame(step);
  }, [stopReplay]);
  useEffect(() => () => { cancelAnimationFrame(replayRaf.current); clearTimeout(replayRaf.current); }, []);

  const closeLinkUp = useCallback((linked: number) => {
    setLinkOpen(false);
    if (linked > 0) { burstRef.current = linked; invalidate("/graph", "/growth"); }
  }, []);

  if (!show) return null;

  const replaying = replayMonth !== null && hist;
  const countAt = (i: number) => (replaying ? hist.cum[i]?.[replayMonth] ?? 0 : rows[i].count);
  const totalAt = replaying ? rows.reduce((a, r, i) => a + (r.raw ? 0 : countAt(i)), 0) : total;
  const shareAt = (i: number) => (totalAt ? (countAt(i) / totalAt) * 100 : 0);
  const monthLabel = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString(locale(), { month: "short", year: "numeric" });
  const unlinked = rows[0]?.raw ? rows[0].count : 0;

  const pick = (y: number) => {
    if (!geo) return -1;
    for (let i = 0; i < rows.length; i++) { const a = geo.ys[i], b = a + geo.thick[i] + geo.D; if (y >= a && y <= b) return i; }
    return -1;
  };
  const onMove = (e: React.PointerEvent) => {
    const r = figRef.current!.getBoundingClientRect();
    const i = pick(e.clientY - r.top);
    setHot(i);
    setTip(i < 0 ? null : { x: e.clientX - r.left, y: e.clientY - r.top });
  };
  const pct = (n: number) => (n < 1 ? "<1%" : `${Math.round(n)}%`);
  const hotRow = hot >= 0 ? rows[hot] : null;

  return (
    <section className="mt-10">
      <h2 className="label">{tx("Where your knowledge comes from")}</h2>
      <p className="mt-1.5 max-w-2xl text-[0.8rem] leading-relaxed text-mute">
        {tx("Everything in this workspace, stacked by source. Each layer's thickness is its share of what you've saved. The grey layer on top is what isn't connected to anything yet: click it to link those items up.")}
      </p>
      <div ref={figRef} className={`relative mt-5 h-[520px] select-none ${hotRow?.raw ? "cursor-pointer" : ""}`} onPointerMove={onMove}
        onPointerLeave={() => { setHot(-1); setTip(null); }} onClick={() => { if (hotRow?.raw && !replaying) setLinkOpen(true); }}>
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" role="img"
          aria-label={tx("Stacked layers showing {n} items by source.", { n: total })} />
        {replaying && (
          <div className="pointer-events-none absolute left-0 top-0" aria-live="polite">
            <div className="text-[1.6rem] font-light tabular-nums text-white">{monthLabel(hist.months[Math.max(0, Math.min(replayMonth, hist.months.length - 1))])}</div>
            <div className="text-[0.78rem] tabular-nums text-mute">{tn(totalAt, "{n} item saved", "{n} items saved")}</div>
          </div>
        )}
        {geo && rows.map((r, i) => {
          const top = geo.ys[i] + geo.thick[i] / 2 + geo.D / 2;
          const dim = (hot !== -1 && hot !== i) || (replaying && r.raw);
          return (
            <div key={r.id} aria-hidden="true">
              <div className={`absolute -translate-y-1/2 text-right leading-tight transition-opacity ${r.raw ? "text-mute" : "text-white"} ${dim ? "opacity-30" : ""}`}
                style={{ top, right: geo.cx + geo.W / 2 + 14, maxWidth: geo.w < 640 ? 78 : undefined, fontSize: geo.w < 640 ? "0.72rem" : "0.8rem" }}>{r.name}</div>
              <div className={`absolute flex -translate-y-1/2 items-center gap-1.5 tabular-nums transition-opacity ${dim ? "opacity-30" : ""}`}
                style={{ top, left: geo.cx + geo.W / 2 + 14, fontSize: geo.w < 640 ? "0.72rem" : "0.8rem" }}>
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: light ? r.light : r.dark }} />
                <b className="font-semibold text-white">{(r.raw ? r.count : countAt(i)).toLocaleString()}</b>
                {!r.raw && <span className="text-mute">{pct(shareAt(i))}</span>}
              </div>
            </div>
          );
        })}
        {hotRow && tip && !replaying && (
          <div className="pointer-events-none absolute z-10 w-60 rounded-lg border border-line bg-black px-3 py-2 text-[0.75rem] leading-snug shadow-lg"
            style={{ left: Math.max(0, Math.min(tip.x + 16, (geo?.w ?? 0) - 244)), top: tip.y + 16 }}>
            <b className="block text-white">{hotRow.name}</b>
            <span className="text-mute">
              {hotRow.raw
                ? tn(hotRow.count, "{n} item in your graph with no confirmed links yet", "{n} items in your graph with no confirmed links yet")
                : `${tn(hotRow.count, "{n} item", "{n} items")} · ${tx("{p} of what you've saved", { p: pct(hotRow.share) })}`}
            </span>
            {hotRow.raw && <span className="mt-1 block text-white">{tx("Click to link them up →")}</span>}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {unlinked > 0 && (
          <button type="button" onClick={() => setLinkOpen(true)}
            className="flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[0.78rem] font-medium text-black transition-opacity hover:opacity-90">
            <Link2 size={13} /> {tn(unlinked, "Link up {n} item", "Link up {n} items")}
          </button>
        )}
        {hist && (
          <button type="button" onClick={replaying ? stopReplay : startReplay}
            className="flex items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-[0.78rem] text-mute-bright transition-colors hover:border-line-strong hover:text-white">
            {replaying ? <><Pause size={12} /> {tx("Stop")}</> : <><Play size={12} /> {tx("Watch it grow")}</>}
          </button>
        )}
        <details className="ml-1 text-[0.78rem] text-mute">
          <summary className="cursor-pointer py-1.5">{tx("Show as a table")}</summary>
          <table className="mt-2 w-full max-w-md text-left">
            <thead><tr className="text-mute-soft"><th className="py-1 font-medium">{tx("Source")}</th><th className="py-1 font-medium">{tx("Items")}</th><th className="py-1 font-medium">{tx("Share")}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line"><td className="py-1 pr-6 text-white">{r.name}</td><td className="py-1 pr-6 tabular-nums">{r.count.toLocaleString()}</td><td className="py-1 tabular-nums">{r.raw ? "–" : pct(r.share)}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
      <LinkUp open={linkOpen} onClose={closeLinkUp} />
    </section>
  );
}
