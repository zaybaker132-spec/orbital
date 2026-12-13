import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, Link2, Network, Pause, Play, Search, X } from "lucide-react";
import { invalidate, useResource } from "@/lib/resource";
import { useLightTheme } from "@/lib/theme";
import { LinkUp, relationName } from "@/components/LinkUp";
import { timeAgo } from "@/lib/format";
import { cx } from "@/components/ui";
import { tn, tx, locale } from "@/i18n";

/**
 * What this workspace holds, stacked by where it came from: one slab per source, its thickness the
 * source's share of everything saved. The particles drift inside each slab and specks fall from the
 * grey "not linked yet" layer on top into the layers below, the way saved material becomes connected.
 *
 * Three things to do with it: click a layer to open it (the other layers slide away, the slab grows
 * into a box and the items inside appear as nodes, joined by the links between them; pick one to see
 * what it is and what it's connected to), click the grey layer to link those items up (each link you
 * make sends specks down into the layers when you're done), and "Watch it grow" replays how every
 * layer filled up, month by month. All numbers are the workspace's own, from /graph/layers.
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
type Item = { id: string; title: string; preview: string; kind: string; created_at: string; href: string; nodeId: string | null; links: number; suggested: number };
type LayerItems = { layer: string; total: number; items: Item[]; edges: [string, string][] };
type NodePt = { item: Item; x: number; z: number; y: number; r: number; delay: number };

const OPEN_MS = 750;
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

/** A stable spot in the box for each item, then a few rounds of pulling linked items together. */
function placeNodes(items: Item[], edges: [string, string][]): NodePt[] {
  const hash = (s: string, salt: number) => { let h = 2166136261 ^ salt; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; };
  const pts = items.map((item, j) => ({ item, x: 0.08 + hash(item.id, 1) * 0.84, z: 0.08 + hash(item.id, 2) * 0.84, y: 0.12 + hash(item.id, 3) * 0.76,
    r: 2.6 + Math.min(5.5, Math.sqrt(item.links) * 1.7), delay: Math.min(900, j * (900 / Math.max(1, items.length))) }));
  const at = new Map(pts.map((p, i) => [p.item.id, i]));
  const pairs = edges.map(([a, b]) => [at.get(a), at.get(b)]).filter((e): e is [number, number] => e[0] !== undefined && e[1] !== undefined);
  for (let it = 0; it < 40; it++) {
    for (const [a, b] of pairs) {
      const A = pts[a], B = pts[b], dx = B.x - A.x, dz = B.z - A.z, d = Math.hypot(dx, dz) || 0.001, f = (d - 0.1) * 0.06 / d;
      A.x += dx * f; A.z += dz * f; B.x -= dx * f; B.z -= dz * f;
    }
    if (pts.length <= 400) for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const A = pts[i], B = pts[j], dx = B.x - A.x, dz = B.z - A.z, d2 = dx * dx + dz * dz;
      if (d2 < 0.0025 && d2 > 0) { const d = Math.sqrt(d2), f = (0.05 - d) * 0.25 / d; A.x -= dx * f; A.z -= dz * f; B.x += dx * f; B.z += dz * f; }
    }
    for (const p of pts) { p.x = Math.min(0.95, Math.max(0.05, p.x)); p.z = Math.min(0.95, Math.max(0.05, p.z)); }
  }
  return pts;
}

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

  // An open layer: which one, and the opening (dir 1) or closing (dir -1) transition's start.
  const [openId, setOpenId] = useState<string | null>(null);
  const openRef = useRef<{ id: string; t0: number; dir: 1 | -1 } | null>(null);
  const [q, setQ] = useState("");
  const [qq, setQq] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [hoverNode, setHoverNode] = useState(-1);
  const [listAll, setListAll] = useState(false);
  const nodesRef = useRef<{ pts: NodePt[]; edges: [number, number][]; t0: number }>({ pts: [], edges: [], t0: 0 });
  const hitRef = useRef<{ x: number; y: number; r: number }[]>([]);
  const selRef = useRef(sel);
  selRef.current = sel;
  const hoverNodeRef = useRef(hoverNode);
  hoverNodeRef.current = hoverNode;
  useEffect(() => { const t = setTimeout(() => setQq(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const { data: layerItems } = useResource<LayerItems>(openId ? `/graph/layers/${openId}/items?limit=300${qq ? `&q=${encodeURIComponent(qq)}` : ""}` : null);
  useEffect(() => {
    if (!layerItems || layerItems.layer !== openId) return;
    const pts = placeNodes(layerItems.items, layerItems.edges);
    const at = new Map(pts.map((p, i) => [p.item.id, i]));
    const edges = layerItems.edges.map(([a, b]) => [at.get(a), at.get(b)]).filter((e): e is [number, number] => e[0] !== undefined && e[1] !== undefined);
    // Keep the pop-in for the first load of a layer (or a new search), not for a quiet refresh.
    const same = nodesRef.current.pts.length === pts.length && pts.every((p, i) => nodesRef.current.pts[i]?.item.id === p.item.id);
    nodesRef.current = { pts, edges, t0: same ? nodesRef.current.t0 : performance.now() };
    drawRef.current();
  }, [layerItems, openId]);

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
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = geo.w * dpr; canvas.height = geo.h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const col = rows.map((r) => (light ? r.light : r.dark));
    const ink = light ? "#111111" : "#ffffff";
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const totalShare = rows.reduce((a, r) => a + r.share, 0);
    const firstReal = rows[0]?.raw ? 1 : 0;
    const pickLayer = () => { let r = rnd() * totalShare; for (let i = firstReal; i < rows.length; i++) { r -= rows[i].share; if (r <= 0) return i; } return firstReal; };
    const { W, D, cx, thick, ys } = geo;
    const flying = flyingRef.current;
    let prog = reduced || introDone.current ? 1 : 0, start = -1, last = performance.now(), now = performance.now(), raf = 0, visible = false;

    type G = { cx: number; W: number; D: number; y: number; t: number };
    // Where the open layer ends up: a big box, shifted left when there's room for the detail panel beside it.
    const target = (): G => {
      const pw = geo.w >= 760 ? 316 : 0, TW = Math.max(160, Math.min(geo.w - pw - 50, 640)), TD = TW * 0.36, top = 60;
      return { cx: (geo.w - pw) / 2, W: TW, D: TD, y: top, t: Math.max(70, geo.h - top - TD - 20) };
    };
    const openState = () => {
      const o = openRef.current;
      if (!o) return { oi: -1, e: 0 };
      const oi = rows.findIndex((r) => r.id === o.id);
      const k = reduced ? 1 : Math.min(1, Math.max(0, (now - o.t0) / OPEN_MS));
      if (o.dir < 0 && k >= 1) { openRef.current = null; return { oi: -1, e: 0 }; }
      return { oi, e: o.dir > 0 ? ease(k) : 1 - ease(k) };
    };
    const geom = (i: number, oi: number, e: number): G => {
      if (i !== oi || e <= 0) return { cx, W, D, y: ys[i] + (oi >= 0 ? (i < oi ? -1 : 1) * e * 110 : 0), t: thick[i] };
      const T = target(), l = (a: number, b: number) => a + (b - a) * e;
      return { cx: l(cx, T.cx), W: l(W, T.W), D: l(D, T.D), y: l(ys[i], T.y), t: l(thick[i], T.t) };
    };
    const P = (g: G, x: number, z: number, yy: number): [number, number] => [g.cx + (x - z) * g.W / 2, g.y + (x + z) * g.D / 2 + yy * g.t];

    const draw = () => {
      ctx.clearRect(0, 0, geo.w, geo.h);
      const h = hotRef.current, tw = now * 0.0015;
      const { oi, e } = openState();
      const N = nodesRef.current;
      const nodeFade = oi >= 0 && N.pts.length ? Math.max(0, Math.min(1, (e - 0.5) / 0.5)) : 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        const k = Math.min(1, Math.max(0, prog * 1.8 - (rows.length - 1 - i) * 0.1)), ei = 1 - Math.pow(1 - k, 3);
        if (k <= 0) continue;
        let alpha = ei * (oi >= 0 || h === -1 || h === i ? 1 : 0.3);
        if (oi >= 0 && i !== oi) alpha *= 1 - e;
        if (i === oi) alpha *= 1 - 0.72 * nodeFade;
        if (alpha <= 0.01) continue;
        const g = geom(i, oi, e), drop = (1 - ei) * -140, raw = rows[i].raw, y0 = g.y + drop;
        const count = Math.round(pts[i].length * Math.max(0, Math.min(1, fracRef.current(i))));
        ctx.fillStyle = col[i];
        for (let j = 0; j < count; j++) {
          const p = pts[i][j], q = p[3], size = raw ? 1.5 + q * 1.5 : 1.3 + q * 1.7;
          ctx.globalAlpha = alpha * (raw ? 0.25 + q * 0.6 : 0.35 + q * 0.65) * (reduced ? 1 : 0.78 + 0.22 * Math.sin(tw + q * 40));
          ctx.fillRect(g.cx + (p[0] - p[1]) * g.W / 2, y0 + (p[0] + p[1]) * g.D / 2 + (reduced ? p[2] : 0.1 + p[2] * 0.8 + 0.1 * Math.sin(tw * 1.3 + q * 50)) * g.t, size, size);
        }
      }
      if (oi >= 0 && e > 0) {
        // The opened slab becomes a box: its outline, then the items inside as nodes.
        const g = geom(oi, oi, e);
        ctx.globalAlpha = 0.3 * e; ctx.strokeStyle = col[oi]; ctx.lineWidth = 1;
        const c = (x: number, z: number, y: number) => P(g, x, z, y);
        ctx.beginPath();
        for (const [a, b] of [[c(0, 0, 0), c(1, 0, 0)], [c(1, 0, 0), c(1, 1, 0)], [c(1, 1, 0), c(0, 1, 0)], [c(0, 1, 0), c(0, 0, 0)],
          [c(0, 1, 0), c(0, 1, 1)], [c(1, 1, 0), c(1, 1, 1)], [c(1, 0, 0), c(1, 0, 1)], [c(0, 1, 1), c(1, 1, 1)], [c(1, 1, 1), c(1, 0, 1)]]) { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
        ctx.stroke();
        const hits: { x: number; y: number; r: number }[] = [];
        if (nodeFade > 0) {
          const s = selRef.current, hv = hoverNodeRef.current;
          const pos = N.pts.map((p) => P(g, p.x, p.z, p.y));
          const app = N.pts.map((p) => (reduced ? 1 : Math.max(0, Math.min(1, (now - N.t0 - p.delay) / 420))));
          const selIdx = s ? N.pts.findIndex((p) => p.item.id === s) : -1;
          ctx.lineWidth = 1;
          for (const [a, b] of N.edges) {
            const touch = a === selIdx || b === selIdx || a === hv || b === hv;
            ctx.globalAlpha = nodeFade * Math.min(app[a], app[b]) * (touch ? 0.9 : selIdx >= 0 ? 0.1 : 0.28);
            ctx.strokeStyle = touch ? ink : col[oi];
            ctx.beginPath(); ctx.moveTo(pos[a][0], pos[a][1]); ctx.lineTo(pos[b][0], pos[b][1]); ctx.stroke();
          }
          // Back to front, so nearer nodes sit on top.
          const order = N.pts.map((_, i) => i).sort((a, b) => (N.pts[a].x + N.pts[a].z) - (N.pts[b].x + N.pts[b].z));
          for (const i of order) {
            const p = N.pts[i], a = app[i];
            if (a <= 0) { hits[i] = { x: -99, y: -99, r: 0 }; continue; }
            const pop = a < 1 ? 1 + 0.35 * Math.sin(Math.PI * a) : 1;
            const r = p.r * a * pop * (i === hv ? 1.35 : 1), [x, y] = pos[i];
            const dim = selIdx >= 0 && i !== selIdx && !N.edges.some(([u, v]) => (u === selIdx && v === i) || (v === selIdx && u === i)) ? 0.45 : 1;
            const base = nodeFade * a * dim;
            if (p.item.links > 0) {
              ctx.globalAlpha = base * 0.16; ctx.fillStyle = col[oi];
              ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, Math.PI * 2); ctx.fill();
              ctx.globalAlpha = base; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
            } else {
              ctx.globalAlpha = base * 0.22; ctx.fillStyle = col[oi];
              ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
              ctx.globalAlpha = base * 0.9; ctx.strokeStyle = col[oi]; ctx.lineWidth = 1.2; ctx.stroke();
            }
            if (i === selIdx || i === hv) {
              ctx.globalAlpha = nodeFade; ctx.strokeStyle = ink; ctx.lineWidth = 1.5;
              ctx.beginPath(); ctx.arc(x, y, r + 3.5, 0, Math.PI * 2); ctx.stroke();
              if (i === selIdx && !reduced) {
                const ph = (now % 1600) / 1600;
                ctx.globalAlpha = nodeFade * (1 - ph) * 0.6;
                ctx.beginPath(); ctx.arc(x, y, r + 3.5 + ph * 14, 0, Math.PI * 2); ctx.stroke();
              }
            }
            hits[i] = { x, y, r: Math.max(r, 3) };
          }
        }
        hitRef.current = hits;
      } else hitRef.current = [];
      if (oi < 0) for (const f of flying) {
        const k = Math.min(1, Math.max(0, (now - f.t0) / f.dur)), e2 = k * k * (3 - 2 * k);
        if (now < f.t0 || f.to >= rows.length) continue;
        // Specks start in the grey layer, or just above the stack once nothing is left unlinked.
        const g0 = geom(0, -1, 0), g1 = geom(f.to, -1, 0);
        const [x0, y0] = firstReal ? P(g0, f.x, f.z, 0.5) : [P(g0, f.x, f.z, 0)[0], ys[0] - 60];
        const [x1, y1] = P(g1, f.x, f.z, f.y1);
        const x = x0 + (x1 - x0) * e2, y = y0 + (y1 - y0) * e2;
        ctx.globalAlpha = (k < 0.15 ? k / 0.15 : k > 0.85 ? (1 - k) / 0.15 : 1) * 0.95;
        ctx.fillStyle = k < 0.35 ? (f.burst ? ink : col[0]) : col[f.to];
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
      const closed = !openRef.current;
      // The links you just made fall into the layers as a shower of bright specks.
      if (burstRef.current > 0 && prog >= 1 && closed) {
        const n = Math.min(80, burstRef.current * 10);
        for (let i = 0; i < n; i++) flying.push({ x: rnd(), z: rnd(), y1: rnd(), to: pickLayer(), t0: t + 250 + i * 28, dur: 1100 + rnd() * 700, burst: true });
        burstRef.current = 0;
      }
      if (closed && firstReal === 1 && prog >= 1 && replayRef.current === null && flying.length < 30 && Math.random() < dt * 8)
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
  // With reduced motion there's no animation loop, so redraw when what's shown changes.
  useEffect(() => { drawRef.current(); }, [sel, hoverNode, openId]);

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

  const openLayer = useCallback((id: string) => {
    if (replayRef.current !== null) return;
    nodesRef.current = { pts: [], edges: [], t0: 0 };
    openRef.current = { id, t0: performance.now(), dir: 1 };
    setOpenId(id); setSel(null); setQ(""); setQq(""); setHot(-1); setTip(null); setHoverNode(-1); setListAll(false);
    drawRef.current();
  }, []);
  const closeLayer = useCallback(() => {
    if (openRef.current) openRef.current = { id: openRef.current.id, t0: performance.now(), dir: -1 };
    setOpenId(null); setSel(null); setHoverNode(-1); setTip(null);
    drawRef.current();
  }, []);
  useEffect(() => {
    if (!openId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target instanceof HTMLElement && ["INPUT", "TEXTAREA"].includes(e.target.tagName) && (e.target as HTMLInputElement).value)) return;
      if (selRef.current) setSel(null); else closeLayer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, closeLayer]);

  if (!show) return null;

  const replaying = replayMonth !== null && hist;
  const countAt = (i: number) => (replaying ? hist.cum[i]?.[replayMonth] ?? 0 : rows[i].count);
  const totalAt = replaying ? rows.reduce((a, r, i) => a + (r.raw ? 0 : countAt(i)), 0) : total;
  const shareAt = (i: number) => (totalAt ? (countAt(i) / totalAt) * 100 : 0);
  const monthLabel = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString(locale(), { month: "short", year: "numeric" });
  const unlinked = rows[0]?.raw ? rows[0].count : 0;
  const openRow = openId ? rows.find((r) => r.id === openId) ?? null : null;
  const openColour = openRow ? (light ? openRow.light : openRow.dark) : "";
  const items = layerItems?.layer === openId ? layerItems?.items ?? [] : [];
  const selItem = sel ? items.find((i) => i.id === sel) ?? null : null;
  const wide = (geo?.w ?? 0) >= 760;

  const pick = (y: number) => {
    if (!geo) return -1;
    for (let i = 0; i < rows.length; i++) { const a = geo.ys[i], b = a + geo.thick[i] + geo.D; if (y >= a && y <= b) return i; }
    return -1;
  };
  const nearestNode = (x: number, y: number) => {
    let best = -1, bd = Infinity;
    hitRef.current.forEach((h, i) => { const d = Math.hypot(h.x - x, h.y - y); if (d <= h.r + 7 && d < bd) { bd = d; best = i; } });
    return best;
  };
  const onMove = (e: React.PointerEvent) => {
    const r = figRef.current!.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (openId) {
      const n = nearestNode(x, y);
      setHoverNode(n);
      setTip(n < 0 ? null : { x, y });
      return;
    }
    const i = pick(y);
    setHot(i);
    setTip(i < 0 ? null : { x, y });
  };
  const onClick = () => {
    if (replaying) return;
    if (openId) {
      const n = hoverNodeRef.current;
      setSel(n >= 0 ? nodesRef.current.pts[n]?.item.id ?? null : null);
      return;
    }
    if (hotRow?.raw) setLinkOpen(true);
    else if (hotRow) openLayer(hotRow.id);
  };
  const pct = (n: number) => (n < 1 ? "<1%" : `${Math.round(n)}%`);
  const hotRow = hot >= 0 ? rows[hot] : null;
  const hoverItem = openId && hoverNode >= 0 ? nodesRef.current.pts[hoverNode]?.item ?? null : null;
  const connected = items.filter((i) => i.links > 0).length;
  const shown = listAll ? items : items.slice(0, 40);

  return (
    <section className="mt-10">
      <h2 className="label">{tx("Where your knowledge comes from")}</h2>
      <p className="mt-1.5 max-w-2xl text-[0.8rem] leading-relaxed text-mute">
        {tx("Everything in this workspace, stacked by source. Each layer's thickness is its share of what you've saved. Click a layer to open it and see what's inside. The grey layer on top is what isn't connected to anything yet: click it to link those items up.")}
      </p>
      <div ref={figRef} className={cx("relative mt-5 h-[520px] select-none", (hotRow && !replaying && !openId) || hoverItem ? "cursor-pointer" : "")} onPointerMove={onMove}
        onPointerLeave={() => { setHot(-1); setTip(null); setHoverNode(-1); }} onClick={onClick}>
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" role="img"
          aria-label={openRow ? tx("{name} opened: {n} items shown as nodes, joined by their links.", { name: openRow.name, n: items.length }) : tx("Stacked layers showing {n} items by source.", { n: total })} />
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
            <div key={r.id} aria-hidden="true" className={cx("transition-opacity duration-300", openId ? "pointer-events-none opacity-0" : "opacity-100")}>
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

        {openRow && (
          <div className="absolute left-0 top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 [animation:fadeIn_.4s_ease]" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={closeLayer} className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[0.78rem] text-mute-bright transition-colors hover:border-line-strong hover:text-white">
              <ArrowLeft size={13} />{tx("All layers")}
            </button>
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: openColour }} />
            <span className="text-[0.98rem] text-white">{openRow.name}</span>
            <span className="text-[0.78rem] tabular-nums text-mute">
              {layerItems ? <>{tn(layerItems.total, "{n} item", "{n} items")} · {tx("{n} connected", { n: connected })}</> : tx("Opening…")}
            </span>
          </div>
        )}
        {openRow && layerItems && items.length === 0 && (
          <p className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-[0.86rem] text-mute">{qq ? tx("Nothing in this layer matches “{q}”.", { q: qq }) : tx("This layer is empty.")}</p>
        )}
        {openRow && items.length > 0 && (
          <div className="pointer-events-none absolute bottom-1 left-0 flex flex-wrap gap-x-4 gap-y-1 text-[0.72rem] text-mute [animation:fadeIn_.6s_ease]">
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full" style={{ background: openColour }} />{tx("Connected")}</span>
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full border" style={{ borderColor: openColour }} />{tx("Not linked yet")}</span>
            <span>{tx("Bigger = more links")}</span>
          </div>
        )}
        {openRow && wide && (
          <div className="absolute bottom-2 right-0 top-14 w-[300px] overflow-y-auto rounded-xl border border-line bg-black/80 p-4 backdrop-blur-sm [animation:fadeIn_.5s_ease]"
            onClick={(e) => e.stopPropagation()}>
            <ItemPanel item={selItem} items={items} colour={openColour} onSelect={setSel} />
          </div>
        )}

        {hotRow && tip && !replaying && !openId && (
          <div className="pointer-events-none absolute z-10 w-60 rounded-lg border border-line bg-black px-3 py-2 text-[0.75rem] leading-snug shadow-lg"
            style={{ left: Math.max(0, Math.min(tip.x + 16, (geo?.w ?? 0) - 244)), top: tip.y + 16 }}>
            <b className="block text-white">{hotRow.name}</b>
            <span className="text-mute">
              {hotRow.raw
                ? tn(hotRow.count, "{n} item in your graph with no confirmed links yet", "{n} items in your graph with no confirmed links yet")
                : `${tn(hotRow.count, "{n} item", "{n} items")} · ${tx("{p} of what you've saved", { p: pct(hotRow.share) })}`}
            </span>
            <span className="mt-1 block text-white">{hotRow.raw ? tx("Click to link them up →") : tx("Click to open it →")}</span>
          </div>
        )}
        {hoverItem && tip && (
          <div className="pointer-events-none absolute z-20 w-64 rounded-lg border border-line bg-black px-3 py-2 text-[0.75rem] leading-snug shadow-lg"
            style={{ left: Math.max(0, Math.min(tip.x + 14, (geo?.w ?? 0) - 264)), top: tip.y + 14 }}>
            <b className="line-clamp-2 block font-medium text-white">{hoverItem.title}</b>
            <span className="text-mute">{hoverItem.links ? tn(hoverItem.links, "{n} link", "{n} links") : tx("Not linked yet")} · {timeAgo(hoverItem.created_at)}</span>
          </div>
        )}
      </div>

      {openRow && !wide && (
        <div className="mt-3 rounded-xl border border-line p-4 [animation:fadeIn_.4s_ease]">
          <ItemPanel item={selItem} items={items} colour={openColour} onSelect={setSel} />
        </div>
      )}

      {openRow ? (
        <div className="mt-4 [animation:fadeIn_.5s_ease]">
          <label className="flex max-w-md items-center gap-2 rounded-lg border border-line px-3 py-1.5 focus-within:border-line-strong">
            <Search size={13} className="text-mute" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx("Search inside {name}", { name: openRow.name })} aria-label={tx("Search inside {name}", { name: openRow.name })}
              className="min-w-0 flex-1 bg-transparent text-[0.82rem] outline-none placeholder:text-mute-soft" />
            {q && <button type="button" onClick={() => setQ("")} aria-label={tx("Clear")} className="text-mute hover:text-white"><X size={13} /></button>}
          </label>
          <ul className="mt-2 divide-y divide-line">
            {shown.map((it) => (
              <li key={it.id}>
                <button type="button" onClick={() => { setSel(it.id); figRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }} aria-pressed={sel === it.id}
                  className={cx("flex w-full items-center gap-2.5 px-1 py-2 text-left text-[0.82rem] transition-colors", sel === it.id ? "text-white" : "text-mute-bright hover:text-white")}>
                  <i className={cx("h-2 w-2 shrink-0 rounded-full", it.links ? "" : "border")} style={it.links ? { background: openColour } : { borderColor: openColour }} />
                  <span className="min-w-0 flex-1 truncate">{it.title}</span>
                  <span className="shrink-0 text-[0.72rem] tabular-nums text-mute">{it.links ? tn(it.links, "{n} link", "{n} links") : ""}</span>
                  <span className="w-20 shrink-0 text-right text-[0.72rem] text-mute-soft">{timeAgo(it.created_at)}</span>
                </button>
              </li>
            ))}
          </ul>
          {items.length > shown.length && <button type="button" className="mt-2 text-[0.78rem] text-mute hover:text-white" onClick={() => setListAll(true)}>{tn(items.length, "Show all {n}", "Show all {n}")}</button>}
          {layerItems && layerItems.total > items.length && <p className="mt-2 text-[0.74rem] text-mute-soft">{tx("Showing the newest {n}. Search to find the rest.", { n: items.length })}</p>}
        </div>
      ) : (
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
                <tr key={r.id} className="border-t border-line">
                  <td className="py-1 pr-6 text-white">{r.raw ? r.name : <button type="button" className="underline-offset-2 hover:underline" onClick={() => openLayer(r.id)}>{r.name}</button>}</td>
                  <td className="py-1 pr-6 tabular-nums">{r.count.toLocaleString()}</td><td className="py-1 tabular-nums">{r.raw ? "–" : pct(r.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
      )}
      <LinkUp open={linkOpen} onClose={closeLinkUp} />
    </section>
  );
}

function kindLabel(kind: string): string {
  switch (kind) {
    case "note": return tx("Note");
    case "doc": return tx("Paper");
    case "web_clip": return tx("Web clip");
    case "pdf": return "PDF";
    case "docx": return "Word";
    case "xlsx": return "Excel";
    case "pptx": return "PowerPoint";
    case "image": return tx("Image");
    case "text": return tx("Text file");
    case "voice": return tx("Voice");
    case "screenshot": return tx("Screenshot");
    case "screen_recording": return tx("Screen recording");
    case "recording": return tx("Recording");
    case "meeting": return tx("Meeting");
    case "web": return tx("Web page");
    case "paper": return tx("Paper");
    default: return kind ? kind.charAt(0).toUpperCase() + kind.slice(1).replace(/_/g, " ") : "";
  }
}

/** What one item is and what it's connected to; with nothing picked, the layer's most connected items. */
function ItemPanel({ item, items, colour, onSelect }: { item: Item | null; items: Item[]; colour: string; onSelect: (id: string | null) => void }) {
  const { data: node } = useResource<any>(item?.nodeId ? `/nodes/${item.nodeId}` : null);
  if (!item) {
    const top = [...items].filter((i) => i.links > 0).sort((a, b) => b.links - a.links).slice(0, 6);
    return (
      <div>
        <p className="text-[0.82rem] leading-relaxed text-mute">{tx("Pick a node to see what's inside it and what it links to.")}</p>
        {top.length > 0 && <>
          <h4 className="mt-4 text-[0.7rem] uppercase tracking-[0.12em] text-mute-soft">{tx("Most connected")}</h4>
          <ul className="mt-1.5 space-y-0.5">
            {top.map((i) => (
              <li key={i.id}><button type="button" onClick={() => onSelect(i.id)} className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[0.8rem] text-mute-bright hover:bg-white/[0.05] hover:text-white">
                <i className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: colour }} /><span className="min-w-0 flex-1 truncate">{i.title}</span><span className="shrink-0 text-[0.7rem] tabular-nums text-mute">{i.links}</span>
              </button></li>
            ))}
          </ul>
        </>}
      </div>
    );
  }
  const edges: any[] = node?.node && node.node.id === item.nodeId ? node.edges : [];
  const confirmed = edges.filter((e) => e.status === "confirmed"), suggested = edges.filter((e) => e.status === "suggested");
  const inLayer = (otherNode: string) => items.find((i) => i.nodeId === otherNode);
  return (
    <div className="[animation:fadeIn_.3s_ease]" key={item.id}>
      <div className="flex items-center gap-2 text-[0.7rem] uppercase tracking-[0.1em] text-mute">
        <i className="h-2 w-2 rounded-full" style={{ background: colour }} />{kindLabel(item.kind)}<span className="normal-case tracking-normal">· {timeAgo(item.created_at)}</span>
        <button type="button" className="ml-auto text-mute hover:text-white" aria-label={tx("Close")} onClick={() => onSelect(null)}><X size={13} /></button>
      </div>
      <h3 className="mt-2 text-[0.98rem] leading-snug text-white">{item.title.replace(/\[\[|\]\]/g, "")}</h3>
      {item.preview && item.preview !== item.title && <p className="mt-2 line-clamp-6 text-[0.8rem] leading-relaxed text-mute-bright">{item.preview.replace(/\[\[|\]\]/g, "")}</p>}
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Link to={item.href} className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-[0.74rem] font-medium text-black hover:opacity-90"><ArrowUpRight size={12} />{tx("Open")}</Link>
        {item.nodeId && <Link to={`/connections?node=${item.nodeId}`} className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1 text-[0.74rem] text-mute-bright hover:border-line-strong hover:text-white"><Network size={12} />{tx("In Connections")}</Link>}
      </div>
      <h4 className="mt-5 text-[0.7rem] uppercase tracking-[0.12em] text-mute-soft">{confirmed.length ? tn(confirmed.length, "Linked to {n} item", "Linked to {n} items") : tx("Not linked to anything yet")}</h4>
      {item.nodeId && !node && <p className="mt-1.5 text-[0.76rem] text-mute">…</p>}
      <ul className="mt-1.5 space-y-0.5">
        {confirmed.slice(0, 12).map((e) => {
          const here = inLayer(e.other_id);
          const body = <><span className="shrink-0 text-[0.7rem] text-mute">{relationName(e.relation)}</span><span className="min-w-0 flex-1 truncate">{String(e.other_title).replace(/\[\[|\]\]/g, "")}</span></>;
          const cls = "flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[0.8rem] text-mute-bright hover:bg-white/[0.05] hover:text-white";
          return <li key={e.id}>{here ? <button type="button" className={cls} onClick={() => onSelect(here.id)}>{body}</button> : <Link className={cls} to={`/connections?node=${e.other_id}`}>{body}<ArrowUpRight size={11} className="shrink-0 text-mute" /></Link>}</li>;
        })}
      </ul>
      {suggested.length > 0 && <p className="mt-2 text-[0.74rem] text-mute">{tn(suggested.length, "{n} suggested link waiting in Connections", "{n} suggested links waiting in Connections")}</p>}
      {!item.nodeId && <p className="mt-1.5 text-[0.76rem] leading-relaxed text-mute">{tx("This kind of item isn't in your knowledge graph, so it can't be linked.")}</p>}
    </div>
  );
}
