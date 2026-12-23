import { useEffect, useRef, useState } from 'react';
import { setupCanvas, useFrame } from '../lib/anim';
import { store, type Ring } from '../lib/store';
import { useUi } from '../lib/ui';
import { rgba, themeById } from '../lib/themes';
import { METRICS } from '../lib/metrics';
import { bytesRate, num } from '../lib/format';

export interface ChartSeries { key: string; color: string; label?: string; ring?: Ring; fill?: boolean }

export function fmtMetric(key: string, v: number) {
  const m = METRICS[key];
  if (m?.kind === 'rate') { const r = bytesRate(v); return `${r.v} ${r.u}`; }
  const d = m?.kind === 'ms' ? 1 : m?.kind === 'temp' ? 1 : 0;
  return `${num(v, d)} ${m?.unit ?? ''}`;
}

/**
 * Flüssiges Echtzeitdiagramm (Canvas). Neu gezeichnet wird nur, wenn neue Daten vorliegen oder
 * der Mauszeiger sich bewegt – im Leerlauf kostet es keine Renderzeit.
 * Fehlen Messpunkte (Lücke > 3 × Messintervall, mind. 12 s), wird die Linie unterbrochen – es wird nichts
 * über die Lücke hinweg verbunden oder interpoliert. Die Glättung (horizontale Tangenten) überschreitet nie die Messwerte.
 */
export function LiveChart({ series, windowSec = 300, min, max, threshold, height, grid = true, smooth = true, axes = true, emptyText }: {
  series: ChartSeries[]; windowSec?: number; min?: number; max?: number | 'auto'; threshold?: number; height?: number | string; grid?: boolean; smooth?: boolean; axes?: boolean;
  /** Hinweis, wenn im Zeitfenster keine Messpunkte liegen (statt einer leeren Fläche). */
  emptyText?: string;
}) {
  const [empty, setEmpty] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = themeById(useUi().theme);
  const hover = useRef<number | null>(null);
  const [tip, setTip] = useState<{ x: number; rows: [string, string, string][] } | null>(null);
  const lastDraw = useRef({ ver: -1, hover: -2, w: 0 });

  const draw = () => {
    const c = ref.current; if (!c) return;
    const { ctx, w, h } = setupCanvas(c);
    ctx.clearRect(0, 0, w, h);
    const now = (store.snapshot ? Date.parse(store.snapshot.timestamp) : Date.now());
    const t0 = now - windowSec * 1000;
    const rings = series.map(s => s.ring ?? store.ring(s.key));
    if (emptyText !== undefined) {
      let any = false;
      for (const r of rings) { const lp = r.last(); if (lp && lp.t >= t0) { any = true; break; } }
      if (any === empty) setEmpty(!any);
    }
    let lo = min ?? Infinity, hi = typeof max === 'number' ? max : -Infinity;
    if (min === undefined || max === undefined || max === 'auto')
      for (const r of rings) for (let i = 0; i < r.size; i++) { const p = r.at(i); if (p.t < t0) continue; if (min === undefined) lo = Math.min(lo, p.v); if (typeof max !== 'number') hi = Math.max(hi, p.v); }
    if (!Number.isFinite(lo)) lo = 0; if (!Number.isFinite(hi)) hi = 1;
    if (threshold !== undefined && typeof max !== 'number') hi = Math.max(hi, threshold * 1.05);
    if (hi - lo < 1e-6) hi = lo + 1;
    if (min === undefined) lo = Math.max(0, lo - (hi - lo) * 0.1);
    if (typeof max !== 'number') hi = hi + (hi - lo) * 0.12;
    const showAxes = axes && w > 220 && h > 70;
    const padL = 2, padR = showAxes ? 58 : 2, padT = 6, padB = showAxes ? 14 : 4;
    const X = (t: number) => padL + ((t - t0) / (windowSec * 1000)) * (w - padL - padR);
    const Y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (h - padT - padB);

    if (grid) {
      ctx.strokeStyle = rgba(theme.c.line, 1); ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 1; i < 4; i++) { const y = Math.round(padT + (i / 4) * (h - padT - padB)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(w, y); }
      const step = windowSec > 1800 ? 600 : windowSec > 600 ? 300 : 60;
      for (let s = step; s < windowSec; s += step) { const x = Math.round(X(now - s * 1000)) + 0.5; ctx.moveTo(x, padT); ctx.lineTo(x, h - padB); }
      ctx.stroke();
      if (showAxes) {
        // Achsen: Werte rechts (mit Einheit), Zeit unten relativ zu jetzt
        ctx.font = '10px var(--f-num), sans-serif'; ctx.fillStyle = theme.c.dim; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        const key = series[0]?.key;
        // Werteachse nur, wenn alle Reihen dieselbe Einheit haben (sonst wäre die Skala für einen Teil falsch)
        const sameUnit = series.every(x => METRICS[x.key]?.unit === METRICS[key]?.unit);
        if (sameUnit) for (let i = 0; i <= 4; i += 2) { const v = hi - (i / 4) * (hi - lo); ctx.fillText(fmtMetric(key, v), w - padR + 4, padT + (i / 4) * (h - padT - padB)); }
        ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        let lastX = -100;
        for (let s = step; s < windowSec; s += step) {
          const x = X(now - s * 1000); if (Math.abs(x - lastX) < 44) continue; lastX = x;
          ctx.fillText(s >= 3600 ? `−${num(s / 3600, s % 3600 ? 1 : 0)} h` : `−${s / 60} min`, x, h - 2);
        }
      }
    }
    if (threshold !== undefined && threshold < hi) {
      ctx.setLineDash([3, 4]); ctx.strokeStyle = rgba(theme.c.hot, 0.6); ctx.beginPath();
      const y = Math.round(Y(threshold)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); ctx.setLineDash([]);
    }

    series.forEach((s, si) => {
      const r = rings[si]; if (r.size < 2) return;
      // Typisches Messintervall bestimmen → größere Abstände sind Lücken
      const dts: number[] = [];
      for (let i = Math.max(1, r.size - 30); i < r.size; i++) dts.push(r.at(i).t - r.at(i - 1).t);
      dts.sort((a, b) => a - b);
      // Nachgeladener Verlauf liegt im 5-s-Raster → erst ab 12 s (bzw. 3 × Messintervall) gilt ein Abstand als Lücke
      const gap = Math.max(12000, (dts[Math.floor(dts.length / 2)] ?? 1000) * 3);
      const segs: { x: number; y: number }[][] = [];
      let cur: { x: number; y: number }[] = [], prevT = -Infinity;
      for (let i = 0; i < r.size; i++) {
        const p = r.at(i); if (p.t < t0 - 2000) continue;
        if (p.t - prevT > gap && cur.length) { segs.push(cur); cur = []; }
        cur.push({ x: X(p.t), y: Y(p.v) }); prevT = p.t;
      }
      if (cur.length) segs.push(cur);
      const path = (pts: { x: number; y: number }[]) => {
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let k = 1; k < pts.length; k++) {
          const a = pts[k - 1], b = pts[k];
          if (smooth) { const mx = (a.x + b.x) / 2; ctx.bezierCurveTo(mx, a.y, mx, b.y, b.x, b.y); } else ctx.lineTo(b.x, b.y);
        }
      };
      for (const pts of segs) {
        if (pts.length === 1) { ctx.fillStyle = s.color; ctx.fillRect(pts[0].x - 1, pts[0].y - 1, 2, 2); continue; }
        ctx.beginPath(); path(pts);
        if (theme.glow > 0 && s.color.startsWith('#')) { ctx.strokeStyle = rgba(s.color, 0.18 * theme.glow); ctx.lineWidth = 5; ctx.stroke(); }
        ctx.strokeStyle = s.color; ctx.lineWidth = 1.6; ctx.stroke();
        if (s.fill !== false && si === 0) {
          ctx.lineTo(pts[pts.length - 1].x, h - padB); ctx.lineTo(pts[0].x, h - padB); ctx.closePath();
          const g = ctx.createLinearGradient(0, padT, 0, h);
          g.addColorStop(0, s.color.startsWith('#') ? rgba(s.color, 0.22) : 'rgba(0,229,255,.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g; ctx.fill();
        }
      }
      const lp = r.last(); if (lp) { ctx.fillStyle = s.color; ctx.fillRect(X(lp.t) - 2, Y(lp.v) - 2, 4, 4); }
    });

    if (hover.current !== null) {
      const hx = hover.current; const ht = t0 + ((hx - padL) / (w - padL - padR)) * windowSec * 1000;
      ctx.strokeStyle = rgba(theme.c.ink, 0.35); ctx.beginPath(); ctx.moveTo(Math.round(hx) + 0.5, 0); ctx.lineTo(Math.round(hx) + 0.5, h); ctx.stroke();
      const rows: [string, string, string][] = [];
      series.forEach((s, si) => {
        const r = rings[si]; let best: { t: number; v: number } | undefined; let bd = Infinity;
        for (let i = 0; i < r.size; i++) { const p = r.at(i); const d = Math.abs(p.t - ht); if (d < bd) { bd = d; best = p; } }
        if (best && bd < 5000) rows.push([s.color, s.label ?? METRICS[s.key]?.short ?? s.key, fmtMetric(s.key, best.v)]);
      });
      setTip(rows.length ? { x: hx, rows } : null);
    }
  };

  useFrame(() => {
    const ver = store.version, hv = hover.current ?? -1;
    const w = ref.current?.clientWidth ?? 0;
    if (ver === lastDraw.current.ver && hv === lastDraw.current.hover && w === lastDraw.current.w) return;
    lastDraw.current = { ver, hover: hv, w };
    draw();
  });
  useEffect(() => { lastDraw.current.ver = -1; }, [theme.id, windowSec, series.map(s => s.key).join()]);

  return (
    <div className="livechart" style={{ height: height ?? '100%' }}
      onPointerMove={e => { const r = e.currentTarget.getBoundingClientRect(); hover.current = e.clientX - r.left; }}
      onPointerLeave={() => { hover.current = null; setTip(null); }}>
      <canvas ref={ref} />
      {empty && emptyText && <div className="chart-empty">{emptyText}</div>}
      {tip && (
        <div className="chart-tip" style={{ left: Math.min(tip.x + 10, (ref.current?.clientWidth ?? 200) - 150) }}>
          {tip.rows.map(([c, l, v]) => <div key={l}><i style={{ background: c }} />{l}<b className="num">{v}</b></div>)}
        </div>
      )}
    </div>
  );
}
