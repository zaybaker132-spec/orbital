import { useEffect, useRef } from "react";
import { tx } from "@/i18n";

// Adapted from the Flux handoff (components/GraphCanvas.tsx): the orbital network with its core orb and
// data strings, using Orbital's item kinds and colours.
import {
  forceCollide, forceLink, forceManyBody, forceRadial, forceSimulation, forceX, forceY,
  type Simulation, type SimulationLinkDatum, type SimulationNodeDatum,
} from "d3-force";

export interface GNode extends SimulationNodeDatum {
  id: string; kind: string; ref_id: string | null; label: string; degree: number; is_demo?: boolean; summary?: string | null;
}
export interface GEdge extends SimulationLinkDatum<GNode> {
  id: string; kind: string; weight: number; reason: string; provenance: Record<string, unknown>; status: string;
  source: string | GNode; target: string | GNode;
}

/** Orbital's palette for the canvas (it can't read Tailwind classes), in the current theme. */
const PALETTE = {
  dark: { text: "#f2f1ed", text2: "#c9c9c4", muted: "#8e8e98", faint: "#5c5c66", line: "#1f1f24", lineStrong: "#2e2e35", green: "#5ad19a", emerald: "#2fb889", amber: "#e0a650", rose: "#de4a86", ink: "#000000" },
  light: { text: "#16161a", text2: "#3a3a42", muted: "#62626b", faint: "#8c8c95", line: "#e4e4e8", lineStrong: "#cfcfd6", green: "#1f9d63", emerald: "#13805c", amber: "#b9781f", rose: "#c0336f", ink: "#ffffff" },
};

// Each kind of item settles on its own orbit: ideas at the centre, sources at the edge.
const RING: Record<string, number> = { concept: 0.32, project: 0.45, memory: 0.55, note: 0.62, finding: 0.72, research: 0.82, document: 0.9, opportunity: 0.98 };

/**
 * Canvas renderer for the knowledge network. Layout is an "orbital" force model:
 * each node kind is drawn toward its own ring, while link forces pull related
 * items together across rings. Rendering is pure 2D canvas for density/perf.
 */
export function NetworkCanvas({
  nodes, edges, selectedId, highlightIds, orbital, onSelect, onOpen, focusRequest, streams = true, kindColors,
}: {
  /** The page's own colour for each kind of item (so dots match its legend). */
  kindColors?: Record<string, string>;
  nodes: GNode[]; edges: GEdge[]; selectedId: string | null; highlightIds: Set<string> | null; orbital: boolean; streams?: boolean;
  onSelect: (id: string | null) => void; onOpen: (n: GNode) => void; focusRequest: { id: string; t: number } | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const state = useRef({
    view: { x: 0, y: 0, k: 1 },
    hover: null as GNode | null,
    sim: null as Simulation<GNode, GEdge> | null,
    size: { w: 800, h: 600 },
    drag: null as null | { node?: GNode; sx: number; sy: number; vx: number; vy: number; moved: boolean },
    t0: performance.now(),
    reduced: false,
    colors: {} as Record<string, string>,
    seeds: null as null | { a: number; r0: number; swirl: number; speed: number; phase: number; c: number; w: number }[],
  });
  const props = useRef({ selectedId, highlightIds, onSelect, onOpen, nodes, edges, streams, kindColors });
  props.current = { selectedId, highlightIds, onSelect, onOpen, nodes, edges, streams, kindColors };

  // Build / rebuild simulation when data or layout mode change.
  useEffect(() => {
    const s = state.current;
    s.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const box = wrapRef.current?.getBoundingClientRect();
    if (box) s.size = { w: box.width, h: box.height };
    const R = Math.min(s.size.w, s.size.h) * 0.46;
    // Seed unplaced nodes evenly around their orbit so the layout fills the rings.
    const byKind = new Map<string, GNode[]>();
    for (const n of nodes) if (n.x == null) byKind.set(n.kind, [...(byKind.get(n.kind) ?? []), n]);
    for (const [kind, list] of byKind) {
      const r = (orbital ? RING[kind] ?? 0.7 : 0.5) * R;
      list.forEach((n, i) => {
        const a = (i / list.length) * Math.PI * 2 + (kind.length % 5) * 0.4;
        n.x = Math.cos(a) * r;
        n.y = Math.sin(a) * r;
      });
    }
    const sim = forceSimulation<GNode, GEdge>(nodes)
      .force("link", forceLink<GNode, GEdge>(edges).id((d) => d.id).distance((e) => (e.kind === "mentions" ? 50 : 70)).strength((e) => (e.kind === "mentions" ? 0.06 : 0.3)))
      .force("charge", forceManyBody<GNode>().strength((d) => -40 - d.degree * 6).distanceMax(400))
      .force("collide", forceCollide<GNode>((d) => radius(d) + 3));
    if (orbital) {
      sim.force("radial", forceRadial<GNode>((d) => (RING[d.kind] ?? 0.7) * R, 0, 0).strength(0.55));
    } else {
      sim.force("x", forceX(0).strength(0.04)).force("y", forceY(0).strength(0.04));
    }
    sim.alpha(1).alphaDecay(0.03);
    if (s.reduced) {
      sim.stop();
      for (let i = 0; i < 260; i++) sim.tick();
    }
    s.sim = sim;
    return () => {
      sim.stop();
    };
  }, [nodes, edges, orbital]);

  // Center on a node when requested (search / deep link).
  useEffect(() => {
    if (!focusRequest) return;
    const s = state.current;
    const t = setTimeout(() => {
      const n = props.current.nodes.find((x) => x.id === focusRequest.id);
      if (!n || n.x == null) return;
      s.view.k = Math.max(s.view.k, 1.6);
      s.view.x = -n.x * s.view.k;
      s.view.y = -n.y! * s.view.k;
    }, 350);
    return () => clearTimeout(t);
  }, [focusRequest]);

  // Render loop + interactions.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const ctx = canvas.getContext("2d")!;
    const s = state.current;
    let raf = 0;
    const readColors = () => {
      const light = document.documentElement.classList.contains("light");
      s.colors = {
        ...(light ? PALETTE.light : PALETTE.dark),
        sans: getComputedStyle(document.body).fontFamily, mono: "\"JetBrains Mono\", ui-monospace, monospace",
      };
    };
    readColors();
    const mo = new MutationObserver(readColors);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    const resize = () => {
      const r = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      s.size = { w: r.width, h: r.height };
      canvas.width = r.width * dpr;
      canvas.height = r.height * dpr;
      canvas.style.width = `${r.width}px`;
      canvas.style.height = `${r.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const toWorld = (px: number, py: number) => ({ x: (px - s.size.w / 2 - s.view.x) / s.view.k, y: (py - s.size.h / 2 - s.view.y) / s.view.k });
    const pick = (px: number, py: number) => {
      const w = toWorld(px, py);
      let best: GNode | null = null;
      let bd = Infinity;
      for (const n of props.current.nodes) {
        if (n.x == null) continue;
        const d = Math.hypot(n.x - w.x, n.y! - w.y);
        const r = radius(n) + 5 / s.view.k;
        if (d < r && d < bd) { best = n; bd = d; }
      }
      return best;
    };

    const kindColor = (k: string) => props.current.kindColors?.[k] ?? ({ note: s.colors.text, research: s.colors.amber, document: s.colors.emerald, memory: s.colors.green, finding: s.colors.amber, concept: s.colors.muted, project: s.colors.text2, opportunity: s.colors.rose }[k] ?? s.colors.muted);

    // ── Core orb + data strings ────────────────────────────────────────────
    // Hundreds of hair-thin strings braided into sweeping bundles. Each string
    // passes through the core and ends just beyond it in a white particle tip;
    // colour shifts cool → warm → magenta along its length. One live string per
    // graph node is drawn on top. The static field is cached off-screen and only
    // re-rendered when the view, size or theme changes.
    const rgba = (c: string, a: number) => {
      const m = c.match(/^#([0-9a-f]{6})$/i);
      if (!m) return c;
      const n = parseInt(m[1], 16);
      return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
    };
    type Str = { x0: number; y0: number; c1x: number; c1y: number; c2x: number; c2y: number; x3: number; y3: number; speed: number; phase: number; live: boolean; tint: number };
    const cubic = (st: Str, t: number) => {
      const u = 1 - t;
      return [
        u * u * u * st.x0 + 3 * u * u * t * st.c1x + 3 * u * t * t * st.c2x + t * t * t * st.x3,
        u * u * u * st.y0 + 3 * u * u * t * st.c1y + 3 * u * t * t * st.c2y + t * t * t * st.y3,
      ];
    };
    let stringsR = -1;
    let strings: Str[] = [];
    const buildStrings = (R: number) => {
      let seed = 20261201;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
      const out: Str[] = [];
      const BUNDLES = 7, PER = 95;
      for (let b = 0; b < BUNDLES; b++) {
        const base = (b / BUNDLES) * Math.PI * 2 + rnd() * 0.5;
        const swirl = (b % 2 ? 1 : -1) * (0.35 + rnd() * 0.35);
        for (let i = 0; i < PER; i++) {
          const a = base + gauss() * 0.42;
          const r0 = R * (1.05 + rnd() * 0.85);
          const x0 = Math.cos(a) * r0, y0 = Math.sin(a) * r0;
          const sw = swirl + gauss() * 0.18;
          // first control: pulled sideways to sweep the string into the bundle
          const c1x = x0 * 0.5 - y0 * sw * 0.55, c1y = y0 * 0.5 + x0 * sw * 0.55;
          // strings cross the core and fan out a little beyond it
          const ea = a + Math.PI + gauss() * 0.9;
          const er = R * (0.04 + Math.abs(gauss()) * 0.2);
          const x3 = Math.cos(ea) * er, y3 = Math.sin(ea) * er;
          const c2x = -x3 * 0.6 + gauss() * R * 0.04, c2y = -y3 * 0.6 + gauss() * R * 0.04;
          out.push({ x0, y0, c1x, c1y, c2x, c2y, x3, y3, speed: 0.05 + rnd() * 0.12, phase: rnd(), live: rnd() < 0.4, tint: rnd() });
        }
      }
      return out;
    };
    const off = document.createElement("canvas");
    let offKey = "";

    const drawStreams = (R: number, time: number, nodes: GNode[], dim: boolean) => {
      const k = s.view.k;
      const light = document.documentElement.dataset.theme === "light";
      const COOL = light ? "#2f7fb5" : "#3f93cf", WARM = light ? "#c0832f" : "#dc9c4e", HOT = light ? "#b8346a" : "#d6457f";
      const fade = (dim ? 0.28 : 1) * (light ? 0.75 : 1);
      if (stringsR !== R) {
        strings = buildStrings(R);
        stringsR = R;
        offKey = "";
      }
      const stroke = (c: CanvasRenderingContext2D, st: Str, start: string, width: number, alpha: number) => {
        const g = c.createLinearGradient(st.x0, st.y0, st.x3, st.y3);
        g.addColorStop(0, rgba(start, 0));
        g.addColorStop(0.3, rgba(start, 0.55 * alpha));
        g.addColorStop(0.62, rgba(WARM, 0.7 * alpha));
        g.addColorStop(0.9, rgba(HOT, 0.85 * alpha));
        g.addColorStop(1, rgba(HOT, 0.9 * alpha));
        c.strokeStyle = g;
        c.lineWidth = width / k;
        c.beginPath();
        c.moveTo(st.x0, st.y0);
        c.bezierCurveTo(st.c1x, st.c1y, st.c2x, st.c2y, st.x3, st.y3);
        c.stroke();
      };

      // 1 · Static string field (cached).
      const key = `${canvas.width}x${canvas.height}|${s.view.x.toFixed(1)},${s.view.y.toFixed(1)},${k.toFixed(4)}|${light}|${dim}|${R}`;
      if (key !== offKey) {
        off.width = canvas.width;
        off.height = canvas.height;
        const o = off.getContext("2d")!;
        o.setTransform(ctx.getTransform());
        o.globalCompositeOperation = light ? "source-over" : "lighter";
        o.lineCap = "round";
        for (const st of strings) {
          const start = st.tint < 0.75 ? COOL : WARM;
          stroke(o, st, start, 0.55, (light ? 0.5 : 0.42) * fade);
        }
        o.globalCompositeOperation = "source-over";
        o.fillStyle = light ? "rgba(30,30,36,0.8)" : "rgba(255,255,255,0.85)";
        for (const st of strings) {
          o.globalAlpha = (0.5 + st.tint * 0.5) * fade;
          o.beginPath();
          o.arc(st.x3, st.y3, 1.05 / k, 0, Math.PI * 2);
          o.fill();
        }
        offKey = key;
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(off, 0, 0);
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = light ? "source-over" : "lighter";
      ctx.lineCap = "round";

      // 2 · One live string per node, starting in the node's own colour.
      for (const n of nodes) {
        if (n.x == null) continue;
        const h = [...n.id].reduce((a, ch) => (a * 33 + ch.charCodeAt(0)) >>> 0, 5);
        const ang = Math.atan2(n.y!, n.x) + Math.PI + (((h % 100) / 100) - 0.5) * 1.4;
        const er = R * (0.03 + (h % 13) / 100);
        const sw = ((h % 61) / 61 - 0.5) * 0.9;
        const st: Str = {
          x0: n.x, y0: n.y!, c1x: n.x * 0.5 - n.y! * sw * 0.5, c1y: n.y! * 0.5 + n.x * sw * 0.5,
          c2x: -Math.cos(ang) * er * 0.6, c2y: -Math.sin(ang) * er * 0.6, x3: Math.cos(ang) * er, y3: Math.sin(ang) * er,
          speed: 0.1 + (h % 7) * 0.02, phase: (h % 97) / 97, live: true, tint: 1,
        };
        stroke(ctx, st, kindColor(n.kind).startsWith("#") ? kindColor(n.kind) : COOL, 0.9, 0.9 * fade);
        strings.push(st); // temporarily, so it gets particles below
      }

      // 3 · Particles travelling along the strings toward (and through) the core.
      ctx.globalCompositeOperation = "source-over";
      for (const st of strings) {
        if (!st.live) continue;
        for (let j = 0; j < 2; j++) {
          const raw = (time * st.speed + st.phase + j * 0.5) % 1;
          const t = raw ** 1.35;
          const [px, py] = cubic(st, t);
          const [tx, ty] = cubic(st, Math.max(0, t - 0.035));
          const col = raw < 0.45 ? COOL : raw < 0.8 ? WARM : HOT;
          ctx.globalAlpha = (0.35 + 0.65 * raw) * fade;
          ctx.strokeStyle = rgba(col, 0.9);
          ctx.lineWidth = 1 / k;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.fillStyle = light ? "#1a1a1f" : "#ffffff";
          ctx.beginPath();
          ctx.arc(px, py, (0.7 + raw) / k, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      strings.length = strings.length - nodes.filter((n) => n.x != null).length;

      // 4 · The core: magenta → amber halo with a white centre and thin accretion rings.
      ctx.globalCompositeOperation = light ? "source-over" : "lighter";
      const pulse = 1 + 0.06 * Math.sin(time * 2.1) + 0.025 * Math.sin(time * 5.1);
      const layers: [number, string, number][] = [[0.36 * R, HOT, 0.14], [0.2 * R, WARM, 0.2], [0.1 * R, HOT, 0.45], [0.045 * R, "#ffffff", 0.95]];
      for (const [r, c, a] of layers) {
        const rr = r * pulse;
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rr);
        g.addColorStop(0, rgba(c, a * fade));
        g.addColorStop(0.45, rgba(c, a * 0.4 * fade));
        g.addColorStop(1, rgba(c, 0));
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rr, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.rotate(time * (i % 2 ? -0.35 : 0.25) * (1 + i * 0.2) + i * 0.8);
        ctx.globalAlpha = 0.45 * fade;
        ctx.strokeStyle = rgba(i % 2 ? WARM : COOL, 0.8);
        ctx.lineWidth = 0.6 / k;
        ctx.beginPath();
        ctx.ellipse(0, 0, (0.08 + i * 0.03) * R * pulse, (0.03 + i * 0.008) * R, 0, 0, Math.PI * 1.5);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    };

    const draw = () => {
      const { w, h } = s.size;
      const { selectedId, highlightIds, nodes, edges } = props.current;
      const time = (performance.now() - s.t0) / 1000;
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2 + s.view.x, h / 2 + s.view.y);
      ctx.scale(s.view.k, s.view.k);
      const R = Math.min(w, h) * 0.46;

      // Orbital guide rings (decorative, very faint).
      if (orbital) {
        ctx.lineWidth = 1 / s.view.k;
        for (const [i, f] of [0.32, 0.62, 0.82, 0.98].entries()) {
          ctx.beginPath();
          ctx.setLineDash(i % 2 ? [1.5 / s.view.k, 4 / s.view.k] : []);
          ctx.strokeStyle = i % 2 ? s.colors.lineStrong : s.colors.line;
          ctx.arc(0, 0, f * R, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        // Ring annotations in the scientific-chart idiom.
        ctx.fillStyle = s.colors.faint;
        ctx.font = `${9 / s.view.k}px ${s.colors.mono}`;
        [[tx("Concepts"), 0.32], [tx("Notes"), 0.62], [tx("Documents"), 0.9]].map(([l, f]) => [String(l).toUpperCase(), f]).forEach(([l, f]) => {
          const a = 0.38; // annotate rings at lower-right, clear of the overlays
          ctx.fillText(String(l), Math.cos(a) * (f as number) * R + 6 / s.view.k, Math.sin(a) * (f as number) * R - 4 / s.view.k);
        });
      }

      if (props.current.streams) drawStreams(R, s.reduced ? 0 : time, nodes, !!selectedId);

      const neighbour = new Set<string>();
      if (selectedId) {
        for (const e of edges) {
          const a = (e.source as GNode).id, b = (e.target as GNode).id;
          if (a === selectedId) neighbour.add(b);
          if (b === selectedId) neighbour.add(a);
        }
      }
      const dimmed = (id: string) => (selectedId ? id !== selectedId && !neighbour.has(id) : highlightIds ? !highlightIds.has(id) : false);

      // Edges.
      for (const e of edges) {
        const a = e.source as GNode, b = e.target as GNode;
        if (a.x == null || b.x == null) continue;
        const active = selectedId && (a.id === selectedId || b.id === selectedId);
        const faded = (selectedId && !active) || (highlightIds && !(highlightIds.has(a.id) && highlightIds.has(b.id)));
        ctx.beginPath();
        ctx.moveTo(a.x, a.y!);
        // Slight curvature gives the orbital, hand-drawn chart feel.
        const mx = (a.x + b.x) / 2, my = (a.y! + b.y!) / 2;
        const dx = b.x - a.x, dy = b.y! - a.y!;
        ctx.quadraticCurveTo(mx - dy * 0.08, my + dx * 0.08, b.x, b.y!);
        const contra = e.kind === "contradicts";
        ctx.strokeStyle = contra ? s.colors.rose : active ? s.colors.text2 : s.colors.lineStrong;
        ctx.globalAlpha = faded ? 0.12 : active ? 0.9 : e.kind === "mentions" ? 0.55 : 0.9;
        ctx.lineWidth = (active ? 1.1 : e.kind === "mentions" ? 0.5 : 0.8) / s.view.k;
        if (contra || e.status === "suggested") ctx.setLineDash([3 / s.view.k, 3 / s.view.k]);
        ctx.stroke();
        ctx.setLineDash([]);
        // Particle travelling along active edges.
        if (active && !s.reduced) {
          const t = (time * 0.35 + (e.id.charCodeAt(0) % 10) / 10) % 1;
          const cx = mx - dy * 0.08, cy = my + dx * 0.08;
          const px = (1 - t) ** 2 * a.x + 2 * (1 - t) * t * cx + t ** 2 * b.x;
          const py = (1 - t) ** 2 * a.y! + 2 * (1 - t) * t * cy + t ** 2 * b.y!;
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = contra ? s.colors.rose : s.colors.green;
          ctx.beginPath();
          ctx.arc(px, py, 1.6 / s.view.k, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      // Nodes.
      for (const n of nodes) {
        if (n.x == null) continue;
        const r = radius(n);
        const dim = dimmed(n.id);
        ctx.globalAlpha = dim ? 0.18 : 1;
        const col = kindColor(n.kind);
        ctx.beginPath();
        ctx.arc(n.x, n.y!, r, 0, Math.PI * 2);
        if (n.kind === "concept") {
          ctx.fillStyle = s.colors.ink;
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 0.9 / s.view.k;
          ctx.stroke();
        } else if (n.kind === "collection") {
          ctx.strokeStyle = col;
          ctx.lineWidth = 1 / s.view.k;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(n.x, n.y!, r * 0.45, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
        } else {
          ctx.fillStyle = col;
          ctx.fill();
        }
        if (n.id === selectedId || n === s.hover) {
          ctx.beginPath();
          ctx.arc(n.x, n.y!, r + 4 / s.view.k, 0, Math.PI * 2);
          ctx.strokeStyle = s.colors.text;
          ctx.globalAlpha = 0.7;
          ctx.lineWidth = 0.8 / s.view.k;
          ctx.stroke();
        }
      }

      // Labels: selected, hovered, neighbours, hubs, or everything when zoomed in.
      ctx.textBaseline = "middle";
      const placed: [number, number, number, number][] = [];
      const ordered = [...nodes].sort((a, b) => Number(b.id === selectedId || b === s.hover) - Number(a.id === selectedId || a === s.hover) || b.degree - a.degree);
      for (const n of ordered) {
        if (n.x == null) continue;
        const show = n.id === selectedId || n === s.hover || neighbour.has(n.id) || (highlightIds?.has(n.id) ?? false) || s.view.k > 1.7 || n.degree >= 6;
        if (!show || (dimmed(n.id) && n !== s.hover)) continue;
        const r = radius(n);
        const strong = n.id === selectedId || n === s.hover;
        ctx.globalAlpha = strong ? 1 : 0.75;
        ctx.font = `${(strong ? 11.5 : n.kind === "concept" ? 10 : 10.5) / s.view.k}px ${n.kind === "concept" ? s.colors.mono : s.colors.sans}`;
        ctx.fillStyle = strong ? s.colors.text : n.kind === "concept" ? s.colors.muted : s.colors.text2;
        const raw = n.label.length > 42 ? n.label.slice(0, 40) + "…" : n.label;
        const text = n.kind === "concept" ? raw.toUpperCase() : raw;
        const lx = n.x + r + 5 / s.view.k, lw = ctx.measureText(text).width, lh = 12 / s.view.k;
        const box: [number, number, number, number] = [lx, n.y! - lh / 2, lx + lw, n.y! + lh / 2];
        if (!strong && placed.some((p) => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1])) continue;
        placed.push(box);
        ctx.fillText(text, lx, n.y!);
      }
      ctx.restore();
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    // ── Interaction ──
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left - s.size.w / 2, py = e.clientY - rect.top - s.size.h / 2;
      const k2 = Math.min(6, Math.max(0.25, s.view.k * Math.exp(-e.deltaY * 0.0015)));
      s.view.x = px - ((px - s.view.x) * k2) / s.view.k;
      s.view.y = py - ((py - s.view.y) * k2) / s.view.k;
      s.view.k = k2;
    };
    const onDown = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const n = pick(e.clientX - rect.left, e.clientY - rect.top);
      s.drag = { node: n ?? undefined, sx: e.clientX, sy: e.clientY, vx: s.view.x, vy: s.view.y, moved: false };
      canvas.setPointerCapture(e.pointerId);
      if (n && s.sim && !s.reduced) {
        s.sim.alphaTarget(0.15).restart();
        n.fx = n.x;
        n.fy = n.y;
      }
    };
    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      if (s.drag) {
        const dx = e.clientX - s.drag.sx, dy = e.clientY - s.drag.sy;
        if (Math.hypot(dx, dy) > 3) s.drag.moved = true;
        if (s.drag.node) {
          const w = toWorld(px, py);
          s.drag.node.fx = w.x;
          s.drag.node.fy = w.y;
          if (s.reduced) { s.drag.node.x = w.x; s.drag.node.y = w.y; }
        } else {
          s.view.x = s.drag.vx + dx;
          s.view.y = s.drag.vy + dy;
        }
        return;
      }
      const n = pick(px, py);
      s.hover = n;
      canvas.style.cursor = n ? "pointer" : "grab";
      canvas.title = n ? `${n.label} — ${n.kind}` : "";
    };
    const onUp = () => {
      const d = s.drag;
      s.drag = null;
      if (d?.node) {
        d.node.fx = null;
        d.node.fy = null;
        s.sim?.alphaTarget(0);
      }
      if (d && !d.moved) props.current.onSelect(d.node?.id ?? null);
    };
    const onDbl = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const n = pick(e.clientX - rect.left, e.clientY - rect.top);
      if (n) props.current.onOpen(n);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointerleave", () => (s.hover = null));
    canvas.addEventListener("dblclick", onDbl);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("dblclick", onDbl);
    };
  }, [orbital]);

  return (
    <div ref={wrapRef} className="absolute inset-0">
      <canvas ref={canvasRef} className="block touch-none" role="img" aria-label={tx("Knowledge graph with {length} nodes and {length1} connections. Use list view for keyboard navigation.", { length: nodes.length, length1: edges.length })} />
      <ZoomControls state={state} />
    </div>
  );
}

function radius(n: GNode) {
  const base = n.kind === "concept" ? 2.6 : n.kind === "project" ? 5 : 3.6;
  return base + Math.min(7, Math.sqrt(n.degree) * 1.1);
}

function ZoomControls({ state }: { state: React.RefObject<{ view: { x: number; y: number; k: number } }> }) {
  const z = (f: number) => {
    const v = state.current!.view;
    v.k = Math.min(6, Math.max(0.25, v.k * f));
    v.x *= f;
    v.y *= f;
  };
  return (
    <div className="absolute bottom-4 right-4 flex flex-col overflow-hidden rounded-lg border border-line bg-ink-1/90 backdrop-blur">
      <button aria-label={tx("Zoom in")} onClick={() => z(1.3)} className="h-8 w-8 text-mute hover:text-white">+</button>
      <button aria-label={tx("Zoom out")} onClick={() => z(1 / 1.3)} className="h-8 w-8 border-t border-line text-mute hover:text-white">−</button>
      <button aria-label={tx("Reset view")} onClick={() => Object.assign(state.current!.view, { x: 0, y: 0, k: 1 })} className="h-8 w-8 border-t border-line font-mono text-[10px] text-mute hover:text-white">1:1</button>
    </div>
  );
}
