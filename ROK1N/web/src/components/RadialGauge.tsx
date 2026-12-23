import { useId, type ReactNode } from 'react';
import { useUi } from '../lib/ui';
import { themeById } from '../lib/themes';
import { has, num } from '../lib/format';

const START = 135, SWEEP = 270;
const rad = (d: number) => (d * Math.PI) / 180;
const pt = (cx: number, cy: number, r: number, deg: number) => [cx + r * Math.cos(rad(deg)), cy + r * Math.sin(rad(deg))] as const;
function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const [x0, y0] = pt(cx, cy, r, a0), [x1, y1] = pt(cx, cy, r, a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export interface GaugeProps {
  value?: number | null; min?: number; max?: number; label: string; unit?: string; digits?: number;
  warn?: number; crit?: number; color?: string; peak?: number | null; sub?: ReactNode; compact?: boolean;
}

/** Radiales Instrument. Vier Bauformen je Theme (Bogen, Segmente, Haarlinie, Uhr). Werte animieren per CSS-Transition (GPU-günstig). */
export function RadialGauge({ value, min = 0, max = 100, label, unit, digits = 0, warn, crit, color, peak, sub, compact }: GaugeProps) {
  const u = useUi();
  const style = themeById(u.theme).gauge;
  const id = useId().replace(/:/g, '');
  const v = has(value) ? value : undefined;
  const t = v === undefined ? 0 : Math.max(0, Math.min(1, (v - min) / (max - min)));
  const state = v === undefined ? 'none' : crit !== undefined && v >= crit ? 'crit' : warn !== undefined && v >= warn ? 'warn' : 'ok';
  const acc = color ?? 'var(--a1)';
  const stroke = state === 'crit' ? 'var(--hot)' : state === 'warn' ? `color-mix(in srgb, ${acc} 45%, var(--hot))` : acc;
  const cx = 100, cy = 100, R = 80;
  const thresholdMark = (val: number | undefined, c: string) => {
    if (val === undefined || val <= min || val >= max) return null;
    const a = START + ((val - min) / (max - min)) * SWEEP;
    const [x0, y0] = pt(cx, cy, R + 7, a), [x1, y1] = pt(cx, cy, R + 13, a);
    return <line x1={x0} y1={y0} x2={x1} y2={y1} stroke={c} strokeWidth={2} />;
  };

  let dial: ReactNode;
  if (style === 'segment') {
    const n = 34;
    dial = Array.from({ length: n }, (_, i) => {
      const a0 = START + (i / n) * SWEEP + 1.2, a1 = START + ((i + 1) / n) * SWEEP - 1.2;
      const lit = (i + 0.5) / n <= t;
      return <path key={i} d={arc(cx, cy, R, a0, a1)} stroke={lit ? stroke : 'var(--line)'} strokeWidth={14} fill="none" style={{ transition: 'stroke .3s' }} />;
    });
  } else if (style === 'watch') {
    dial = (
      <>
        {Array.from({ length: 55 }, (_, i) => {
          const a = START + (i / 54) * SWEEP; const major = i % 9 === 0;
          const [x0, y0] = pt(cx, cy, R + 4, a), [x1, y1] = pt(cx, cy, R - (major ? 10 : 4), a);
          return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} stroke={major ? 'var(--a2)' : 'var(--dim)'} strokeWidth={major ? 1.6 : 0.8} />;
        })}
        <g style={{ transform: `rotate(${START + t * SWEEP}deg)`, transformOrigin: '100px 100px', transition: 'transform .45s ease-out' }}>
          <line x1={cx - 10} y1={cy} x2={cx + R - 6} y2={cy} stroke={stroke} strokeWidth={1.6} />
          <circle cx={cx} cy={cy} r={3.5} fill={stroke} />
        </g>
      </>
    );
  } else {
    const w = style === 'hairline' ? 3 : 10;
    dial = (
      <>
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor={state === 'ok' ? 'var(--a2)' : stroke} />
            <stop offset="1" stopColor={stroke} />
          </linearGradient>
        </defs>
        <path d={arc(cx, cy, R, START, START + SWEEP)} stroke="var(--line)" strokeWidth={style === 'hairline' ? 1.2 : w} fill="none" />
        {style === 'arc' && Array.from({ length: 46 }, (_, i) => {
          const a = START + (i / 45) * SWEEP; const major = i % 5 === 0;
          const [x0, y0] = pt(cx, cy, R + 9, a), [x1, y1] = pt(cx, cy, R + (major ? 16 : 12), a);
          return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} stroke={(i / 45) <= t ? stroke : 'var(--dim)'} strokeOpacity={(i / 45) <= t ? 0.9 : 0.35} strokeWidth={major ? 1.4 : 0.8} />;
        })}
        {/* Leuchten als breiter, transparenter Strich statt CSS-Filter (spart Renderzeit bei jeder Wertänderung) */}
        <path d={arc(cx, cy, R, START, START + SWEEP)} pathLength={100} stroke={stroke} strokeOpacity={0.16} strokeWidth={w + 10} fill="none" className="g-glow"
          strokeDasharray="100 100" style={{ strokeDashoffset: 100 - t * 100, transition: 'stroke-dashoffset .45s ease-out' }} />
        <path d={arc(cx, cy, R, START, START + SWEEP)} pathLength={100} stroke={`url(#g${id})`} strokeWidth={w} fill="none"
          strokeDasharray="100 100" style={{ strokeDashoffset: 100 - t * 100, transition: 'stroke-dashoffset .45s ease-out' }} />
      </>
    );
  }

  const peakMark = has(peak) && peak > min ? (() => {
    const a = START + Math.min(1, (peak - min) / (max - min)) * SWEEP;
    const [x, y] = pt(cx, cy, R - (style === 'segment' ? 11 : 9), a);
    return <circle cx={x} cy={y} r={2} fill="var(--ink)" opacity={0.8}><title>Spitze {num(peak, digits)} {unit}</title></circle>;
  })() : null;

  return (
    <div className="gauge" data-state={state}>
      <svg viewBox="0 0 200 178" preserveAspectRatio="xMidYMid meet" role="img" aria-label={`${label}: ${v === undefined ? 'nicht verfügbar' : `${num(v, digits)} ${unit ?? ''}`}`}>
        {dial}
        {thresholdMark(warn, 'color-mix(in srgb, var(--hot) 55%, var(--dim))')}
        {thresholdMark(crit, 'var(--hot)')}
        {peakMark}
      </svg>
      <div className="gauge-read">
        <div className={`gv num ${compact ? 'sm' : ''}`} style={{ color: state === 'crit' ? 'var(--hot)' : undefined }}>
          {v === undefined ? <span className="na">—</span> : num(v, digits)}<span className="unit">{v === undefined ? '' : unit}</span>
        </div>
        <div className="gl">{label}</div>
        {sub && <div className="gs">{sub}</div>}
      </div>
    </div>
  );
}
