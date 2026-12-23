import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ambient, hex2rgb, hsv2rgb, miniData, miniRig, rgb2hex, rgb2hsv, SUPPORT_LABEL, useMini, type AmbientLayer, type Device } from '../../lib/ambient';
import { setupCanvas, useFrame } from '../../lib/anim';
import { I } from './icons';

/* ---------- kleine Bausteine ---------- */
export function Tog({ on, onChange, label, big }: { on: boolean; onChange: (v: boolean) => void; label: string; big?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`as-tog${big ? ' big' : ''}`} onClick={() => onChange(!on)} />;
}
export function TogLabel({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: ReactNode }) {
  return (
    <div className="as-row" style={{ alignItems: 'flex-start', gap: 12 }}>
      <Tog on={on} onChange={onChange} label={label} />
      <div className="as-col" style={{ gap: 2, cursor: 'pointer' }} onClick={() => onChange(!on)}><span>{label}</span>{hint && <span className="mut sm">{hint}</span>}</div>
    </div>
  );
}
export function Slider({ label, value, min, max, step = 1, fmt, onChange, hideLabel }: { label: string; value: number; min: number; max: number; step?: number; fmt?: (v: number) => string; onChange: (v: number) => void; hideLabel?: boolean }) {
  const p = ((value - min) / (max - min)) * 100;
  return (
    <div className="as-field">
      {!hideLabel && <div className="as-label"><span>{label}</span><b className="num">{fmt ? fmt(value) : value}</b></div>}
      <input className="as-slider" type="range" aria-label={label} min={min} max={max} step={step} value={value} style={{ ['--p' as string]: `${p}%` }} onChange={e => onChange(+e.target.value)} />
    </div>
  );
}
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div className="as-seg" role="group" aria-label={label}>{options.map(([k, l]) => <button key={k} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>;
}
export function More({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ReactNode }) {
  return <button className="as-more" aria-expanded={open} onClick={onToggle}><I.chevron />{children}</button>;
}

export function supportClass(d: Device) {
  if (d.simulated) return 'sim';
  return d.support === 'Full' || d.support === 'Confirmed' ? 'ok' : d.support === 'Untested' ? 'info' : d.support === 'Partial' ? 'warn' : 'bad';
}
export function SupportBadge({ d }: { d: Device }) {
  return <span className={`as-badge ${supportClass(d)}`} title={d.supportNote}>{d.simulated ? 'Simulation' : SUPPORT_LABEL[d.support]}</span>;
}
/** Gerät mit Echtzeit-Modus, dessen Farben RØK1N wirklich setzen kann. */
export const controllable = (d: Device) => d.directCapable;

/* ---------- Miniatur-Vorschau: Tastatur, Mauspad-Rand und drei Lüfter mit echten Effektfarben ---------- */
export function MiniRig({ mkey, layers, variant = 'full' }: { mkey: string; layers?: AmbientLayer[]; variant?: 'full' | 'tiny' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const vis = useVisible(ref);
  useMini(vis ? mkey : null, layers);
  useFrame(() => {
    const cv = ref.current; if (!cv || !vis || !cv.clientWidth) return;
    const { ctx, w, h } = setupCanvas(cv, 2);
    drawMini(ctx, w, h, miniData(mkey), variant);
  }, vis);
  return <canvas ref={ref} aria-hidden="true" />;
}

function useVisible(ref: React.RefObject<HTMLElement | null>) {
  const [v, setV] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(es => setV(es.some(e => e.isIntersecting)), { rootMargin: '100px' });
    io.observe(el); return () => io.disconnect();
  }, [ref]);
  return v;
}

function drawMini(ctx: CanvasRenderingContext2D, w: number, h: number, d: Uint8Array | undefined, variant: 'full' | 'tiny') {
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  const rig = miniRig(); if (!rig) return;
  const col = (i: number, a = 1) => d && d.length >= i * 3 + 3 ? `rgba(${d[i * 3]},${d[i * 3 + 1]},${d[i * 3 + 2]},${a})` : `rgba(20,24,30,${a})`;
  const lum = (i: number) => d && d.length >= i * 3 + 3 ? Math.max(d[i * 3], d[i * 3 + 1], d[i * 3 + 2]) / 255 : 0;
  const tiny = variant === 'tiny';
  const pad = tiny ? 3 : Math.max(6, w * 0.04);
  // Aufteilung: Mauspad links (mit Tastatur darauf), Lüfterspalte rechts
  const fanW = tiny ? w * 0.22 : Math.min(w * 0.2, h * 0.36);
  const mx = pad, my = pad + h * (tiny ? 0 : 0.06), mw = w - fanW - pad * 2.6, mh = h - my - pad;
  // Mauspad
  ctx.fillStyle = '#07080a'; rr(ctx, mx, my, mw, mh, tiny ? 3 : 8); ctx.fill();
  const segs = 96;
  ctx.lineWidth = tiny ? 1.4 : Math.max(2, h * 0.018); ctx.lineCap = 'round';
  const per = (p: number): [number, number] => { const W = mw, H = mh, P = 2 * (W + H); let q = p * P; if (q < W) return [mx + q, my]; q -= W; if (q < H) return [mx + W, my + q]; q -= H; if (q < W) return [mx + W - q, my + H]; q -= W; return [mx, my + H - q]; };
  const matStart = rig.findIndex(r => r[0] === 1); const matN = rig.filter(r => r[0] === 1).length;
  for (let s = 0; s < segs; s++) {
    const p0 = s / segs, p1 = (s + 1) / segs; const li = matStart + Math.floor(p0 * matN) % matN;
    const [x0, y0] = per(p0), [x1, y1] = per(p1);
    ctx.strokeStyle = col(li); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  if (!tiny) { // Lichtschein des Rands nach innen
    ctx.save(); rr(ctx, mx, my, mw, mh, 8); ctx.clip(); ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < matN; k++) { const [x, y] = per((k + 0.5) / matN); const g = ctx.createRadialGradient(x, y, 0, x, y, mh * 0.5); g.addColorStop(0, col(matStart + k, 0.22 * lum(matStart + k) + 0.04)); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(x - mh, y - mh, mh * 2, mh * 2); }
    ctx.restore();
  }
  // Tastatur
  const kx = mx + mw * 0.06, ky = my + mh * 0.2, kw = mw * 0.62, kh = mh * 0.6;
  ctx.fillStyle = '#0d0f12'; rr(ctx, kx - 2, ky - 2, kw + 4, kh + 4, tiny ? 2 : 5); ctx.fill();
  const cols = 22, rows = 6, cw = kw / cols, ch = kh / rows;
  rig.forEach((r, i) => {
    if (r[0] !== 0) return;
    const c = Math.floor(r[1] * cols), ro = Math.floor(r[2] * rows);
    const x = kx + c * cw, y = ky + ro * ch;
    ctx.fillStyle = col(i, 0.25 + 0.75 * lum(i)); rr(ctx, x + cw * 0.1, y + ch * 0.12, cw * 0.8, ch * 0.76, tiny ? 0.8 : 2); ctx.fill();
  });
  // Lüfter
  const fx = w - fanW / 2 - pad, fr = Math.min(fanW * 0.42, (h - pad * 2) / 6.4);
  const fanStart = rig.findIndex(r => r[0] === 2);
  for (let f = 0; f < 3; f++) {
    const cy = pad + (h - pad * 2) * (f + 0.5) / 3;
    ctx.fillStyle = '#08090b'; ctx.beginPath(); ctx.arc(fx, cy, fr * 1.12, 0, Math.PI * 2); ctx.fill();
    for (let k = 0; k < 12; k++) {
      const i = fanStart + f * 12 + k; const a0 = (k / 12) * Math.PI * 2 - Math.PI / 2, a1 = ((k + 1) / 12) * Math.PI * 2 - Math.PI / 2;
      ctx.strokeStyle = col(i); ctx.lineWidth = tiny ? 1.6 : Math.max(2, fr * 0.2); ctx.beginPath(); ctx.arc(fx, cy, fr * 0.86, a0, a1 + 0.02); ctx.stroke();
    }
    ctx.strokeStyle = '#1a1d22'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(fx, cy, fr * 0.24, 0, Math.PI * 2); ctx.stroke();
  }
}

export function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), Math.max(0, Math.min(r, w / 2, h / 2)));
}

/* ---------- Geräte-Miniatur mit den aktuellen Live-Farben ---------- */
export function DeviceThumb({ d }: { d: Device }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useFrame(() => {
    const cv = ref.current; if (!cv) return;
    const { ctx, w, h } = setupCanvas(cv, 2);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    const c = ambient.frame?.colors[d.id];
    const col = (i: number) => c && c.length >= i * 3 + 3 ? `rgb(${c[i * 3]},${c[i * 3 + 1]},${c[i * 3 + 2]})` : '#1b1f25';
    if (d.type === 'Keyboard' || d.type === 'Keypad') {
      ctx.fillStyle = '#121418'; rr(ctx, 4, 9, w - 8, h - 18, 3); ctx.fill();
      const mz = d.zones.find(z => z.kind === 'matrix');
      const kw = (w - 12) / (mz?.matrixWidth || 22), kh = (h - 22) / (mz?.matrixHeight || 6);
      d.leds.forEach(([, , , u, v, , , lw], i) => { if ((lw ?? 0) < 0) return; ctx.fillStyle = col(i); ctx.fillRect(6 + u * (w - 12) - kw * 0.38, 11 + v * (h - 22) - kh * 0.38, kw * 0.76, kh * 0.76); });
    } else if (d.type === 'Mousemat') {
      ctx.fillStyle = '#0a0b0d'; rr(ctx, 5, 8, w - 10, h - 16, 4); ctx.fill();
      ctx.lineWidth = 2.4;
      const n = d.leds.length || 1; const segs = 40;
      const P = 2 * ((w - 10) + (h - 16));
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs * P, t1 = (s + 1) / segs * P; const at = (t: number): [number, number] => { const W = w - 10, H = h - 16; if (t < W) return [5 + t, 8]; t -= W; if (t < H) return [5 + W, 8 + t]; t -= H; if (t < W) return [5 + W - t, 8 + H]; t -= W; return [5, 8 + H - t]; };
        const [x0, y0] = at(t0), [x1, y1] = at(t1);
        ctx.strokeStyle = col(nearestPerimeter(d, s / segs, n)); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
    } else {
      // Mainboard/ARGB: Platine mit Zonenbalken
      ctx.fillStyle = '#0f1216'; rr(ctx, 8, 4, w - 16, h - 8, 3); ctx.fill();
      const zs = d.zones.filter(z => z.count > 0);
      zs.slice(0, 5).forEach((z, zi) => {
        const y = 9 + zi * ((h - 18) / Math.max(1, Math.min(5, zs.length)));
        const bh = Math.max(2, (h - 18) / Math.max(1, Math.min(5, zs.length)) - 3);
        const n = Math.min(z.count, 24);
        for (let k = 0; k < n; k++) { const i = z.start + Math.floor(k * z.count / n); ctx.fillStyle = col(i); ctx.fillRect(12 + k * ((w - 24) / n), y, Math.max(1, (w - 24) / n - 1), bh); }
      });
    }
  });
  return <canvas ref={ref} aria-hidden="true" />;
}

/** LED eines Rand-Geräts, die einem Punkt des Umfangs (0..1) am nächsten liegt – anhand der echten LED-Positionen. */
export function nearestPerimeter(d: Device, p: number, n: number) {
  if (n <= 1) return 0;
  let best = 0, bd = 9;
  for (let i = 0; i < d.leds.length; i++) {
    const [, , , u, v] = d.leds[i];
    const q = perimeterPos(u, v);
    const dd = Math.min(Math.abs(q - p), 1 - Math.abs(q - p));
    if (dd < bd) { bd = dd; best = i; }
  }
  return best;
}
/** Position eines Punktes (u,v im Einheitsquadrat) auf dem Rechteckumfang, 0 = oben links, im Uhrzeigersinn. */
export function perimeterPos(u: number, v: number) {
  const dTop = v, dRight = 1 - u, dBottom = 1 - v, dLeft = u;
  const m = Math.min(dTop, dRight, dBottom, dLeft);
  if (m === dTop) return u / 4;
  if (m === dRight) return 0.25 + v / 4;
  if (m === dBottom) return 0.5 + (1 - u) / 4;
  return 0.75 + (1 - v) / 4;
}

/* ---------- Farbpicker: Farbrad, HSV/RGB/HEX, Schnellfarben, zuletzt verwendet, Favoriten ---------- */
export const QUICK_COLORS = ['#FFFFFF', '#FF2D2D', '#FF7A00', '#FFC400', '#B6FF00', '#38F5B4', '#00E5FF', '#2F6BFF', '#6A3DFF', '#B040FF', '#FF2E88', '#FF9EC4'];
const LS_RECENT = 'rok1n.amb.recent', LS_FAV = 'rok1n.amb.favcolors';
const load = (k: string): string[] => { try { const v = JSON.parse(localStorage.getItem(k) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 16) : []; } catch { return []; } };
export function pushRecent(c: string) { try { localStorage.setItem(LS_RECENT, JSON.stringify([c, ...load(LS_RECENT).filter(x => x !== c)].slice(0, 12))); } catch { /* egal */ } }

export function ColorPicker({ value, onChange, wide }: { value: string; onChange: (c: string) => void; wide?: boolean }) {
  const [r, g, b] = hex2rgb(value); const [h, s, v] = rgb2hsv(r, g, b);
  const [hsv, setHsv] = useState<[number, number, number]>([h, s, v]);
  const [mode, setMode] = useState<'hsv' | 'rgb'>('hsv');
  const [hexText, setHexText] = useState(value);
  const [recent, setRecent] = useState(() => load(LS_RECENT));
  const [favs, setFavs] = useState(() => load(LS_FAV));
  const wheel = useRef<HTMLCanvasElement>(null);
  const commitT = useRef(0);
  // externen Wert übernehmen, ohne Farbton bei Grau/Schwarz zu verlieren
  useEffect(() => { setHexText(value); if (rgb2hex(...hsv2rgb(...hsv)) !== value.toUpperCase()) setHsv([s === 0 || v === 0 ? hsv[0] : h, s, v]); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const cv = wheel.current; if (!cv) return;
    const { ctx, w } = setupCanvas(cv, 2); const R = w / 2;
    const img = ctx.createImageData(Math.round(w * (cv.width / w)), Math.round(w * (cv.width / w)));
    const N = img.width;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = x - N / 2, dy = y - N / 2, d = Math.hypot(dx, dy) / (N / 2);
      const o = (y * N + x) * 4;
      if (d > 1) { img.data[o + 3] = 0; continue; }
      const hue = (Math.atan2(dy, dx) * 180 / Math.PI + 450) % 360;
      const [rr2, gg, bb] = hsv2rgb(hue, d * 100, hsv[2] * 0.6 + 40);
      img.data[o] = rr2; img.data[o + 1] = gg; img.data[o + 2] = bb; img.data[o + 3] = d > 0.985 ? Math.round((1 - d) / 0.015 * 255) : 255;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.putImageData(img, 0, 0); void R;
  }, [hsv[2] > 50]); // eslint-disable-line react-hooks/exhaustive-deps
  const emit = (n: [number, number, number]) => {
    setHsv(n); const hex = rgb2hex(...hsv2rgb(...n)); setHexText(hex); onChange(hex);
    clearTimeout(commitT.current); commitT.current = window.setTimeout(() => { pushRecent(hex); setRecent(load(LS_RECENT)); }, 900);
  };
  const pickWheel = (e: React.PointerEvent) => {
    const rc = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const dx = e.clientX - rc.left - rc.width / 2, dy = e.clientY - rc.top - rc.height / 2;
    const d = Math.min(1, Math.hypot(dx, dy) / (rc.width / 2));
    emit([Math.round((Math.atan2(dy, dx) * 180 / Math.PI + 450) % 360), Math.round(d * 100), Math.max(hsv[2], 25)]);
  };
  const pickV = (e: React.PointerEvent) => { const rc = (e.currentTarget as HTMLElement).getBoundingClientRect(); emit([hsv[0], hsv[1], Math.round(Math.max(0, Math.min(1, (e.clientX - rc.left) / rc.width)) * 100)]); };
  const a = (hsv[0] - 90) * Math.PI / 180, rad = hsv[1] / 100 * 50;
  const full = rgb2hex(...hsv2rgb(hsv[0], hsv[1], 100));
  const isFav = favs.includes(value.toUpperCase());
  const toggleFav = () => { const n = isFav ? favs.filter(x => x !== value.toUpperCase()) : [value.toUpperCase(), ...favs].slice(0, 16); setFavs(n); try { localStorage.setItem(LS_FAV, JSON.stringify(n)); } catch { /* egal */ } };
  const sw = (c: string, k: string) => <button key={k} className={`as-sw${c.toUpperCase() === value.toUpperCase() ? ' on' : ''}`} style={{ background: c }} title={c} aria-label={`Farbe ${c}`} onClick={() => { const [x, y, z] = hex2rgb(c); const n = rgb2hsv(x, y, z); emit(n); }} />;
  return (
    <div className="as-col" style={{ gap: 12 }}>
      <div className={`as-picker${wide ? ' wide' : ''}`}>
        <div className="as-wheel" onPointerDown={e => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); pickWheel(e); }} onPointerMove={e => e.buttons && pickWheel(e)} aria-label="Farbrad" role="slider" aria-valuetext={value}>
          <canvas ref={wheel} />
          <i style={{ left: `${50 + Math.cos(a) * rad}%`, top: `${50 + Math.sin(a) * rad}%`, background: value }} />
        </div>
        <div className="as-pick-side">
          <div className="as-pick-cur">
            <i style={{ background: value }} />
            <input className="as-input" value={hexText} aria-label="HEX-Farbwert" maxLength={7}
              onChange={e => { setHexText(e.target.value); const t = e.target.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(t)) { const hx = ('#' + t.replace('#', '')).toUpperCase(); const [x, y, z] = hex2rgb(hx); emit(rgb2hsv(x, y, z)); } }} />
            <button className={`as-icon sm${isFav ? '' : ''}`} aria-pressed={isFav} title={isFav ? 'Aus Favoriten entfernen' : 'Als Favorit merken'} onClick={toggleFav}>{isFav ? <I.starFill /> : <I.star />}</button>
          </div>
          <div className="as-vbar" style={{ background: `linear-gradient(90deg, #000, ${full})` }} role="slider" aria-label="Helligkeit der Farbe" aria-valuenow={hsv[2]}
            onPointerDown={e => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); pickV(e); }} onPointerMove={e => e.buttons && pickV(e)}>
            <i style={{ left: `${hsv[2]}%`, background: value }} />
          </div>
          <div className="as-row" style={{ justifyContent: 'space-between' }}>
            <Seg label="Farbmodell" value={mode} options={[['hsv', 'HSV'], ['rgb', 'RGB']]} onChange={setMode} />
          </div>
          <div className="as-nums">
            {mode === 'hsv'
              ? (['Farbton', 'Sättigung', 'Hellwert'] as const).map((k, j) => <label key={k}>{k}<input className="as-input" type="number" min={0} max={j ? 100 : 359} value={hsv[j]} onChange={e => { const n = [...hsv] as [number, number, number]; n[j] = Math.max(0, Math.min(j ? 100 : 359, +e.target.value)); emit(n); }} /></label>)
              : (['Rot', 'Grün', 'Blau'] as const).map((k, j) => <label key={k}>{k}<input className="as-input" type="number" min={0} max={255} value={[r, g, b][j]} onChange={e => { const q = [r, g, b]; q[j] = Math.max(0, Math.min(255, +e.target.value)); emit(rgb2hsv(q[0], q[1], q[2])); }} /></label>)}
          </div>
        </div>
      </div>
      <div className="as-sw-row">{QUICK_COLORS.map(c => sw(c, c))}</div>
      {recent.length > 0 && <div className="as-sw-row"><span className="as-sw-lbl">Zuletzt verwendet</span>{recent.slice(0, 12).map(c => sw(c, 'r' + c))}</div>}
      {favs.length > 0 && <div className="as-sw-row"><span className="as-sw-lbl">Favoriten</span>{favs.map(c => sw(c, 'f' + c))}</div>}
    </div>
  );
}

export const GRADIENTS: [string, string[]][] = [
  ['RØK1N', ['#00E5FF', '#8A5CFF']], ['Sonnenuntergang', ['#FF2E88', '#FF7A00', '#FFC400']], ['Ozean', ['#00E5FF', '#2F6BFF', '#0B1E8A']],
  ['Feuer', ['#FF1E00', '#FF7A00', '#FFD000']], ['Wald', ['#0B6B3A', '#38F5B4', '#B6FF00']], ['Eis', ['#FFFFFF', '#9FE8FF', '#2F6BFF']],
  ['Synthwave', ['#FF2E88', '#8A5CFF', '#00E5FF']], ['Gold', ['#FFC400', '#FF9A1F', '#7A3A00']], ['Polarlicht', ['#38F5B4', '#00E5FF', '#8A5CFF', '#FF2E88']],
];
