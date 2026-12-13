import { useEffect, useMemo, useRef, useState } from "react";
import { useResource } from "@/lib/resource";
import { useLightTheme } from "@/lib/theme";
import { tn, tx } from "@/i18n";

/**
 * What this workspace holds, stacked by where it came from: one slab per source, its thickness the
 * source's share of everything saved. The particles drift inside each slab and specks fall from the
 * grey "not linked yet" layer on top into the layers below, the way saved material becomes connected.
 * All numbers are the workspace's own counts from /graph/layers.
 */

type Layers = { layers: { id: string; count: number }[]; unlinked: number; nodes: number };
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

export function KnowledgeLayers() {
  const { data } = useResource<Layers>("/graph/layers");
  const light = useLightTheme();
  const figRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [hot, setHot] = useState(-1);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);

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
    const flying: { x: number; z: number; y0: number; y1: number; to: number; t0: number; dur: number }[] = [];
    let prog = reduced ? 1 : 0, start = -1, last = performance.now(), now = 0, raf = 0, visible = false;

    const draw = () => {
      ctx.clearRect(0, 0, geo.w, geo.h);
      const h = hotRef.current, tw = now * 0.0015;
      for (let i = rows.length - 1; i >= 0; i--) {
        const k = Math.min(1, Math.max(0, prog * 1.8 - (rows.length - 1 - i) * 0.1)), e = 1 - Math.pow(1 - k, 3);
        if (k <= 0) continue;
        const drop = (1 - e) * -140, alpha = e * (h === -1 || h === i ? 1 : 0.3), raw = rows[i].raw, t = thick[i], y0 = ys[i] + drop;
        ctx.fillStyle = col[i];
        for (const p of pts[i]) {
          const q = p[3], size = raw ? 1.5 + q * 1.5 : 1.3 + q * 1.7;
          ctx.globalAlpha = alpha * (raw ? 0.25 + q * 0.6 : 0.35 + q * 0.65) * (reduced ? 1 : 0.78 + 0.22 * Math.sin(tw + q * 40));
          ctx.fillRect(cx + (p[0] - p[1]) * W / 2, y0 + (p[0] + p[1]) * D / 2 + (reduced ? p[2] : 0.1 + p[2] * 0.8 + 0.1 * Math.sin(tw * 1.3 + q * 50)) * t, size, size);
        }
      }
      if (firstReal === 1) for (const f of flying) {
        const k = Math.min(1, (now - f.t0) / f.dur), e = k * k * (3 - 2 * k);
        const [x0, y0] = proj(f.x, f.z, f.y0, 0), [x1, y1] = proj(f.x, f.z, f.y1, f.to);
        ctx.globalAlpha = (k < 0.15 ? k / 0.15 : k > 0.85 ? (1 - k) / 0.15 : 1) * 0.95;
        ctx.fillStyle = k < 0.35 ? col[0] : col[f.to];
        ctx.fillRect(x0 + (x1 - x0) * e - 1, y0 + (y1 - y0) * e - 1, 2.6, 2.6);
      }
      ctx.globalAlpha = 1;
    };
    const tick = (t: number) => {
      if (start < 0) start = t;
      prog = Math.min(1, (t - start) / 2000);
      const dt = Math.min(0.05, (t - last) / 1000); last = t; now = t;
      // Drift every particle across its slab, bouncing off the edges so each layer keeps its shape.
      for (const layer of pts) for (const p of layer) {
        p[0] += p[4] * dt; p[1] += p[5] * dt;
        if (p[0] < 0) { p[0] = -p[0]; p[4] = -p[4]; } else if (p[0] > 1) { p[0] = 2 - p[0]; p[4] = -p[4]; }
        if (p[1] < 0) { p[1] = -p[1]; p[5] = -p[5]; } else if (p[1] > 1) { p[1] = 2 - p[1]; p[5] = -p[5]; }
      }
      if (firstReal === 1 && prog >= 1 && flying.length < 30 && Math.random() < dt * 8)
        flying.push({ x: rnd(), z: rnd(), y0: 0.3 + rnd() * 0.7, y1: rnd(), to: pickLayer(), t0: t, dur: 1400 + rnd() * 1100 });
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

  if (!show) return null;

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
        {tx("Everything in this workspace, stacked by source. Each layer's thickness is its share of what you've saved. The grey layer on top is what Orbital hasn't linked to anything yet.")}
      </p>
      <div ref={figRef} className="relative mt-5 h-[520px] select-none" onPointerMove={onMove} onPointerLeave={() => { setHot(-1); setTip(null); }}>
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" role="img"
          aria-label={tx("Stacked layers showing {n} items by source.", { n: total })} />
        {geo && rows.map((r, i) => {
          const top = geo.ys[i] + geo.thick[i] / 2 + geo.D / 2;
          const dim = hot !== -1 && hot !== i;
          return (
            <div key={r.id} aria-hidden="true">
              <div className={`absolute -translate-y-1/2 text-right leading-tight transition-opacity ${r.raw ? "text-mute" : "text-white"} ${dim ? "opacity-40" : ""}`}
                style={{ top, right: geo.cx + geo.W / 2 + 14, maxWidth: geo.w < 640 ? 78 : undefined, fontSize: geo.w < 640 ? "0.72rem" : "0.8rem" }}>{r.name}</div>
              <div className={`absolute flex -translate-y-1/2 items-center gap-1.5 tabular-nums transition-opacity ${dim ? "opacity-40" : ""}`}
                style={{ top, left: geo.cx + geo.W / 2 + 14, fontSize: geo.w < 640 ? "0.72rem" : "0.8rem" }}>
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: light ? r.light : r.dark }} />
                <b className="font-semibold text-white">{r.count.toLocaleString()}</b>
                {!r.raw && <span className="text-mute">{pct(r.share)}</span>}
              </div>
            </div>
          );
        })}
        {hotRow && tip && (
          <div className="pointer-events-none absolute z-10 w-56 rounded-lg border border-line bg-black px-3 py-2 text-[0.75rem] leading-snug shadow-lg"
            style={{ left: Math.min(tip.x + 16, (geo?.w ?? 0) - 236), top: tip.y + 16 }}>
            <b className="block text-white">{hotRow.name}</b>
            <span className="text-mute">
              {hotRow.raw
                ? tn(hotRow.count, "{n} item in your graph with no links yet", "{n} items in your graph with no links yet")
                : `${tn(hotRow.count, "{n} item", "{n} items")} · ${tx("{p} of what you've saved", { p: pct(hotRow.share) })}`}
            </span>
          </div>
        )}
      </div>
      <details className="mt-3 text-[0.78rem] text-mute">
        <summary className="cursor-pointer">{tx("Show as a table")}</summary>
        <table className="mt-2 w-full max-w-md text-left">
          <thead><tr className="text-mute-soft"><th className="py-1 font-medium">{tx("Source")}</th><th className="py-1 font-medium">{tx("Items")}</th><th className="py-1 font-medium">{tx("Share")}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line"><td className="py-1 text-white">{r.name}</td><td className="py-1 tabular-nums">{r.count.toLocaleString()}</td><td className="py-1 tabular-nums">{r.raw ? "–" : pct(r.share)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
