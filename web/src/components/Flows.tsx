import { useRef } from 'react';
import { setupCanvas, useFrame, effectsLevel } from '../lib/anim';
import { store } from '../lib/store';
import { num } from '../lib/format';
import { useUi } from '../lib/ui';
import { mix, rgba, themeById } from '../lib/themes';

/**
 * Netzwerkaktivität als gespiegelter Datenstrom: oben Download, unten Upload (letzte 120 s, echte Messwerte).
 * Kleine Pakete wandern mit einer Geschwindigkeit proportional zum aktuellen Durchsatz.
 */
export function NetworkFlow() {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = themeById(useUi().theme);
  const k = useRef({ off: 0, ver: -1, last: 0 });
  useFrame((t, dt) => {
    const c = ref.current; if (!c || !c.clientWidth) return;
    const lvl = effectsLevel();
    const down = store.ring('net.down'), up = store.ring('net.up');
    const ld = down.last()?.v ?? 0, lu = up.last()?.v ?? 0;
    k.current.off += dt * (12 + Math.min(160, Math.log10(1 + ld + lu) * 22));
    const animate = lvl === 2;
    if (!animate && store.version === k.current.ver) return;
    if (animate && store.version === k.current.ver && t - k.current.last < 1 / 30) return; // Pakete mit max. 30 fps
    k.current.ver = store.version; k.current.last = t;
    const { ctx, w, h } = setupCanvas(c);
    ctx.clearRect(0, 0, w, h);
    const mid = h / 2, win = 120_000, now = Date.now();
    let mx = 1e4; for (const r of [down, up]) for (let i = 0; i < r.size; i++) { const p = r.at(i); if (now - p.t < win) mx = Math.max(mx, p.v); }
    const scale = (v: number) => (Math.log10(1 + v) / Math.log10(1 + mx)) * (mid - 4);
    const draw = (r: typeof down, dir: 1 | -1, col: string) => {
      ctx.beginPath(); ctx.moveTo(w, mid);
      let x = w;
      for (let i = r.size - 1; i >= 0; i--) { const p = r.at(i); x = w - ((now - p.t) / win) * w; if (x < 0) break; ctx.lineTo(x, mid - dir * scale(p.v)); }
      ctx.lineTo(Math.max(0, x), mid); ctx.closePath();
      const g = ctx.createLinearGradient(0, mid - dir * mid, 0, mid);
      g.addColorStop(0, rgba(col, 0.55)); g.addColorStop(1, rgba(col, 0.04));
      ctx.fillStyle = g; ctx.fill();
    };
    draw(down, 1, theme.c.a1); draw(up, -1, theme.c.a3);
    ctx.strokeStyle = rgba(theme.c.dim, 0.5); ctx.beginPath(); ctx.moveTo(0, mid + 0.5); ctx.lineTo(w, mid + 0.5); ctx.stroke();
    if (animate) {
      const sp = 26;
      for (let x = (k.current.off % sp) - sp; x < w; x += sp) {
        ctx.fillStyle = rgba(mix(theme.c.a1, '#ffffff', 0.3), ld > 2e4 ? 0.9 : 0.25); ctx.fillRect(w - x, mid - 3, 4, 2);
        ctx.fillStyle = rgba(theme.c.a3, lu > 2e4 ? 0.9 : 0.25); ctx.fillRect(x, mid + 1, 4, 2);
      }
    }
  });
  return <canvas ref={ref} className="fill-canvas" aria-hidden="true" />;
}

/** Frametime-Verlauf als Balken: hohe Balken = Ruckler. Grenzlinien für 60/144/240 Hz. */
export function FrameTimeGraph({ refLines = [16.67, 6.94, 4.17] }: { refLines?: number[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = themeById(useUi().theme);
  const last = useRef(-1);
  useFrame(() => {
    const c = ref.current; if (!c || !c.clientWidth) return;
    if (store.version === last.current) return; last.current = store.version;
    const { ctx, w, h } = setupCanvas(c);
    ctx.clearRect(0, 0, w, h);
    const r = store.frameTimes; if (r.size === 0) return;
    const n = Math.min(r.size, Math.floor(w / 2.5));
    let mx = 8; for (let i = r.size - n; i < r.size; i++) mx = Math.max(mx, r.at(i).v);
    mx = Math.min(100, mx * 1.15);
    const bw = w / n;
    let sum = 0; for (let i = r.size - n; i < r.size; i++) sum += r.at(i).v;
    const avg = sum / n;
    for (let i = 0; i < n; i++) {
      const v = r.at(r.size - n + i).v; const bh = (v / mx) * (h - 2);
      const spike = v > avg * 1.8;
      ctx.fillStyle = spike ? theme.c.hot : rgba(theme.c.a1, 0.75);
      ctx.fillRect(i * bw, h - bh, Math.max(1, bw - 0.6), bh);
    }
    // Referenzlinien (Bildwiederholraten); Beschriftungen nur, wenn sie sich nicht überlappen
    ctx.font = '10px var(--f-num), sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    let lastLabelY = Infinity; // y wächst nach unten; Linien von oben (60 Hz) nach unten
    for (const l of [...refLines].sort((a, b) => b - a)) {
      if (l > mx) continue; const y = h - (l / mx) * (h - 2);
      ctx.strokeStyle = rgba(theme.c.dim, 0.5); ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); ctx.setLineDash([]);
      if (lastLabelY !== Infinity && y - lastLabelY < 13) continue;
      if (y < 12) continue;
      ctx.fillStyle = theme.c.dim; ctx.fillText(`${Math.round(1000 / l)} Hz · ${num(l, 1)} ms`, w - 2, y - 1);
      lastLabelY = y;
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = theme.c.dim;
    ctx.fillText(`${num(mx, 0)} ms`, 2, 1);
  });
  return <canvas ref={ref} className="fill-canvas" aria-hidden="true" />;
}
