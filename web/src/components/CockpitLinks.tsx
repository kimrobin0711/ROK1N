import { useRef, type RefObject } from 'react';
import { effectsLevel, setupCanvas, useFrame } from '../lib/anim';
import { store } from '../lib/store';
import { useUi } from '../lib/ui';
import { mix, rgba, themeById } from '../lib/themes';
import { DEFAULT_THRESHOLDS } from '../lib/metrics';
import { has } from '../lib/format';

type Box = { x: number; y: number; w: number; h: number };

/**
 * Datenleitungen im Cockpit: je drei Bahnen von CPU (links) und GPU (rechts) in den System-Core.
 *  • Bahn 1 – Auslastung: Tempo der Impulse ∝ gemessene Last
 *  • Bahn 2 – Leistung: Dichte der Impulse ∝ gemessene Leistungsaufnahme (relativ zum Limit bzw. 150 W)
 *  • Bahn 3 – Temperatur: Farbe der Leitung zwischen Akzent und Warnfarbe nach Temperatur relativ zur Warnschwelle
 * Fehlt ein Messwert, bleibt die Bahn eine ruhige Linie ohne Impulse.
 */
export function CockpitLinks({ root }: { root: RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = themeById(useUi().theme);
  const geo = useRef<{ at: number; core?: Box; cpu?: Box; gpu?: Box; r: number }>({ at: -1, r: 0 });
  const ph = useRef<number[]>([0, 0, 0, 0, 0, 0]);

  useFrame((t, dt) => {
    const c = ref.current, el = root.current; if (!c || !el) return;
    const { ctx, w, h } = setupCanvas(c, 1);
    ctx.clearRect(0, 0, w, h);
    if (t - geo.current.at > 0.5) {
      const rr = el.getBoundingClientRect();
      const box = (sel: string): Box | undefined => {
        const e = el.querySelector<HTMLElement>(sel); if (!e) return undefined;
        const b = e.getBoundingClientRect(); return b.width ? { x: b.left - rr.left, y: b.top - rr.top, w: b.width, h: b.height } : undefined;
      };
      const core = box('[data-link="core"]');
      geo.current = { at: t, core, cpu: box('[data-link="cpu"]'), gpu: box('[data-link="gpu"]'), r: core ? Math.min(core.w, core.h) * 0.36 : 0 };
    }
    const { core, cpu, gpu, r } = geo.current;
    if (!core) return;
    const s = store.snapshot;
    const th = s?.thresholds ?? DEFAULT_THRESHOLDS;
    const lvl = effectsLevel();
    const cx = core.x + core.w / 2, cy = core.y + core.h / 2;
    const sides: [Box | undefined, number, string, number | undefined, number | undefined, number | undefined, number, number][] = [
      [cpu, -1, theme.c.a1, s?.cpu?.load, s?.cpu?.power, s?.cpu?.packageTemp, th.cpuTempWarn, 150],
      [gpu, 1, theme.c.a3, s?.gpus[0]?.load, s?.gpus[0]?.power, s?.gpus[0]?.temp, th.gpuTempWarn, s?.gpus[0]?.powerLimit ?? 300],
    ];
    sides.forEach(([b, dir, acc, load, pwr, temp, warn, pmax], si) => {
      if (!b) return;
      // Start: innere Kante der Bay auf halber Höhe; Ende: Rand des Core-Rings
      const sx = dir < 0 ? b.x + b.w : b.x, sy = b.y + b.h * 0.5;
      const ex = cx + dir * r * 1.02, ey = cy;
      if ((dir < 0 && sx >= ex) || (dir > 0 && sx <= ex)) return; // überlappt (schmale Layouts)
      const heat = has(temp) ? Math.max(0, Math.min(1, (temp - (warn - 30)) / 30)) : 0;
      const lanes = [-14, 0, 14];
      lanes.forEach((off, li) => {
        const y0 = sy + off, y1 = ey + off * 0.45;
        const mx = (sx + ex) / 2;
        const path = (u: number) => { // kubische Bézierkurve
          const p0 = [sx, y0], p1 = [mx, y0], p2 = [mx, y1], p3 = [ex, y1];
          const a = (1 - u) ** 3, bb = 3 * (1 - u) ** 2 * u, cc = 3 * (1 - u) * u * u, d = u ** 3;
          return [a * p0[0] + bb * p1[0] + cc * p2[0] + d * p3[0], a * p0[1] + bb * p1[1] + cc * p2[1] + d * p3[1]];
        };
        const lc = li === 2 ? mix(acc, theme.c.hot, heat) : acc;
        const measured = li === 0 ? has(load) : li === 1 ? has(pwr) : has(temp);
        ctx.strokeStyle = rgba(lc, measured ? 0.22 + (li === 2 ? heat * 0.4 : 0) : 0.08); ctx.lineWidth = li === 1 ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(sx, y0); ctx.bezierCurveTo(mx, y0, mx, y1, ex, y1); ctx.stroke();
        // Anschluss an der Bay
        ctx.fillStyle = rgba(lc, measured ? 0.8 : 0.25); ctx.fillRect(sx - 2, y0 - 2, 4, 4);
        if (!measured || lvl === 0) return;
        const L = has(load) ? Math.max(0, Math.min(1, load / 100)) : 0;
        const P = has(pwr) ? Math.max(0, Math.min(1, pwr / pmax)) : 0;
        const speed = li === 0 ? 0.08 + L * 0.9 : li === 1 ? 0.12 + P * 0.5 : 0.1;
        const count = li === 1 ? 1 + Math.round(P * 7) : li === 0 ? 2 + Math.round(L * 3) : 2;
        const k = si * 3 + li;
        ph.current[k] = (ph.current[k] + dt * speed) % 1;
        for (let j = 0; j < count; j++) {
          const u = (ph.current[k] + j / count) % 1;
          const [px, py] = path(u);
          const a = Math.sin(u * Math.PI);
          const g = ctx.createRadialGradient(px, py, 0, px, py, 7);
          g.addColorStop(0, rgba(mix(lc, '#ffffff', 0.45), 0.85 * a)); g.addColorStop(1, rgba(lc, 0));
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2); ctx.fill();
        }
      });
    });
  });
  return <canvas ref={ref} className="ck-links" aria-hidden="true" />;
}
