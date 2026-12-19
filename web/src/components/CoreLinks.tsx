import { useRef, type RefObject } from 'react';
import { effectsLevel, setupCanvas, useFrame } from '../lib/anim';
import { store } from '../lib/store';
import { useUi } from '../lib/ui';
import { rgba, themeById } from '../lib/themes';

type Box = { x: number; y: number; w: number; h: number };
const TARGETS: [string, (s: typeof store.snapshot) => number | undefined, 'a1' | 'a2' | 'a3'][] = [
  ['cpu', s => s?.cpu?.load, 'a1'],
  ['gpu', s => s?.gpus[0]?.load, 'a3'],
  ['ram', s => s?.memory?.load, 'a2'],
  ['power', s => (s?.power?.estimatedTotalW !== undefined ? Math.min(100, s.power.estimatedTotalW / (s.thresholds?.powerWarnW ?? 550) * 100) : undefined), 'a2'],
];

/** Schnittpunkt der Strecke Mitte→Ziel mit dem Rand eines Rechtecks. */
function exitPoint(b: Box, cx: number, cy: number, tx: number, ty: number) {
  const dx = tx - cx, dy = ty - cy;
  const sx = dx === 0 ? Infinity : (dx > 0 ? b.x + b.w - cx : b.x - cx) / dx;
  const sy = dy === 0 ? Infinity : (dy > 0 ? b.y + b.h - cy : b.y - cy) / dy;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}
const inside = (b: Box, x: number, y: number) => x > b.x + 1 && x < b.x + b.w - 1 && y > b.y + 1 && y < b.y + b.h - 1;

/**
 * Energieleitungen vom System-Core zu CPU, GPU, RAM und Leistung. Impulse fließen zum Core; Tempo und Helligkeit
 * entsprechen der gemessenen Auslastung. Leitungen werden nur gezeichnet, wo sie kein anderes Instrument überdecken.
 */
export function CoreLinks({ grid }: { grid: RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = themeById(useUi().theme);
  const geo = useRef<{ at: number; core?: Box; cells: Map<string, Box>; all: Box[] }>({ at: 0, cells: new Map(), all: [] });
  const phase = useRef<Record<string, number>>({});

  useFrame((t, dt) => {
    const c = ref.current, g = grid.current; if (!c || !g) return;
    const { ctx, w, h } = setupCanvas(c, 1);
    ctx.clearRect(0, 0, w, h);
    if (t - geo.current.at > 0.5) {
      const gr = g.getBoundingClientRect();
      const cells = new Map<string, Box>(); const all: Box[] = []; let core: Box | undefined;
      g.querySelectorAll<HTMLElement>('.cell[data-widget]').forEach(el => {
        const r = el.getBoundingClientRect(); const b = { x: r.left - gr.left, y: r.top - gr.top, w: r.width, h: r.height };
        all.push(b);
        const type = el.dataset.widget!;
        if (type === 'core') core = b; else if (!cells.has(type)) cells.set(type, b);
      });
      geo.current = { at: t, core, cells, all };
    }
    const { core, cells, all } = geo.current;
    if (!core) return;
    const s = store.snapshot;
    const cx = core.x + core.w / 2, cy = core.y + core.h / 2;
    const r0 = Math.min(core.w, core.h) * 0.47;
    const lvl = effectsLevel();
    for (const [type, val, acc] of TARGETS) {
      const b = cells.get(type); if (!b) continue;
      const v = val(s); const load = v === undefined ? 0 : Math.max(0, Math.min(1, v / 100));
      const tx = b.x + b.w / 2, ty = b.y + b.h / 2;
      const e = exitPoint(core, cx, cy, tx, ty);
      const f = exitPoint(b, tx, ty, cx, cy);
      // Führt die Strecke durch ein drittes Instrument, endet die Leitung am Core-Rand (Anschluss-Markierung).
      let end = f; const steps = 12;
      for (let i = 1; i < steps; i++) {
        const px = e.x + (f.x - e.x) * (i / steps), py = e.y + (f.y - e.y) * (i / steps);
        if (all.some(o => o !== b && o !== core && inside(o, px, py))) { end = e; break; }
      }
      const len = Math.hypot(end.x - cx, end.y - cy); if (len < r0 + 8) continue;
      const ux = (end.x - cx) / len, uy = (end.y - cy) / len;
      const sx = cx + ux * r0, sy = cy + uy * r0;
      const col = theme.c[acc];
      ctx.strokeStyle = rgba(col, 0.16 + load * 0.25); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(end.x, end.y); ctx.stroke();
      // Anschlusspunkte
      ctx.fillStyle = rgba(col, 0.7); ctx.fillRect(end.x - 2, end.y - 2, 4, 4); ctx.fillRect(sx - 1.5, sy - 1.5, 3, 3);
      if (v === undefined || lvl === 0) continue;
      // Impulse Richtung Core: Abstand fest, Tempo ∝ Auslastung
      const seg = len - r0, speed = 30 + load * 220;
      phase.current[type] = ((phase.current[type] ?? 0) + dt * speed) % 60;
      ctx.fillStyle = rgba(col, 0.35 + load * 0.6);
      for (let d = phase.current[type]; d < seg; d += 60) {
        const px = end.x - ux * d, py = end.y - uy * d;
        ctx.fillRect(px - 1.5 - Math.abs(ux) * 3, py - 1.5 - Math.abs(uy) * 3, 3 + Math.abs(ux) * 6, 3 + Math.abs(uy) * 6);
      }
    }
  });
  return <canvas ref={ref} className="core-links" aria-hidden="true" />;
}
