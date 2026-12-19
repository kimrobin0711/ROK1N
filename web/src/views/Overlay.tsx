import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { store, useSnapshot } from '../lib/store';
import { useUi } from '../lib/ui';
import { useThresholds, type Thresholds } from '../lib/metrics';
import { has, num, DASH } from '../lib/format';
import { desktop } from '../lib/desktop';
import { setupCanvas, useFrame } from '../lib/anim';
import type { Snapshot } from '../lib/types';

export type OvGroup = 'sys' | 'gpu' | 'cpu' | 'ram' | 'fps';
/** Ein Overlay-Wert: Gruppe, Kurzname (Leiste/Block), Name in der Tabelle, Wert + Einheit, Warnung */
type Cell = { v: string; u?: string; hot?: boolean };
interface OvItem { key: string; group: OvGroup; short: string; name: string; pick: string; get: (s: Snapshot | undefined, th: Thresholds) => Cell | Cell[] }

const n0 = (x: number | undefined) => (has(x) ? num(x) : DASH);
const fanCells = (s: Snapshot | undefined): Cell[] => {
  const fans = s?.gpus[0]?.fans ?? [];
  if (!fans.length) return [{ v: DASH }];
  // Prozent, wenn der Treiber es liefert (wie im NVIDIA-Treiber), sonst Drehzahl
  return fans.map(f => (has(f.percent) ? { v: num(f.percent), u: '%' } : { v: n0(f.rpm), u: 'rpm' }));
};

/** Alle Werte, die das Overlay kennt. Reihenfolge = Reihenfolge in der Tabelle (nach Gruppen). */
export const OVERLAY_ITEMS: OvItem[] = [
  { key: 'clock', group: 'sys', short: 'ZEIT', name: 'Uhrzeit', pick: 'Uhrzeit', get: () => ({ v: new Date().toLocaleTimeString('de-DE') }) },
  { key: 'gpuTemp', group: 'gpu', short: 'GPU TEMP', name: 'Temp', pick: 'GPU °C', get: (s, th) => { const t = s?.gpus[0]?.temp; return { v: n0(t), u: '°C', hot: has(t) && t >= th.gpuTempWarn }; } },
  { key: 'gpu', group: 'gpu', short: 'GPU LAST', name: 'Auslastung', pick: 'GPU-Last', get: s => ({ v: n0(s?.gpus[0]?.load), u: '%' }) },
  { key: 'gpuClock', group: 'gpu', short: 'GPU TAKT', name: 'Takt', pick: 'GPU-Takt', get: s => ({ v: n0(s?.gpus[0]?.coreClock), u: 'MHz' }) },
  { key: 'gpuPower', group: 'gpu', short: 'GPU W', name: 'Watt', pick: 'GPU-Watt', get: s => ({ v: has(s?.gpus[0]?.power) ? num(s!.gpus[0].power, 1) : DASH, u: 'W' }) },
  { key: 'vram', group: 'gpu', short: 'VRAM', name: 'VRAM', pick: 'VRAM', get: s => ({ v: n0(s?.gpus[0]?.memoryUsedMb), u: 'MB' }) },
  { key: 'vramClock', group: 'gpu', short: 'VRAM TAKT', name: 'VRAM-Takt', pick: 'VRAM-Takt', get: s => ({ v: n0(s?.gpus[0]?.memoryClock), u: 'MHz' }) },
  { key: 'gpuFans', group: 'gpu', short: 'FAN', name: 'Lüfter', pick: 'GPU-Lüfter', get: fanCells },
  { key: 'cpuTemp', group: 'cpu', short: 'CPU TEMP', name: 'Temp', pick: 'CPU °C', get: (s, th) => { const t = s?.cpu?.packageTemp; return { v: n0(t), u: '°C', hot: has(t) && t >= th.cpuTempWarn }; } },
  { key: 'cpu', group: 'cpu', short: 'CPU LAST', name: 'Auslastung', pick: 'CPU-Last', get: s => ({ v: n0(s?.cpu?.load), u: '%' }) },
  { key: 'cpuClock', group: 'cpu', short: 'CPU TAKT', name: 'Takt', pick: 'CPU-Takt', get: s => ({ v: n0(s?.cpu?.maxClock), u: 'MHz' }) },
  { key: 'cpuPower', group: 'cpu', short: 'CPU W', name: 'Watt', pick: 'CPU-Watt', get: s => ({ v: has(s?.cpu?.power) ? num(s!.cpu!.power, 1) : DASH, u: 'W' }) },
  { key: 'ram', group: 'ram', short: 'RAM', name: 'Belegt', pick: 'RAM', get: s => ({ v: n0(s?.memory?.usedMb), u: 'MB' }) },
  { key: 'power', group: 'sys', short: 'PWR', name: 'System', pick: 'Leistung gesamt', get: s => ({ v: has(s?.power?.estimatedTotalW) ? `≈${num(s!.power!.estimatedTotalW)}` : DASH, u: 'W' }) },
  { key: 'fps', group: 'fps', short: 'FPS', name: 'FPS', pick: 'FPS', get: s => ({ v: s?.frames?.available ? num(s.frames.fps) : DASH, u: 'FPS' }) },
  { key: 'low1', group: 'fps', short: '1% LOW', name: '1 % Low', pick: '1% Low', get: s => ({ v: s?.frames?.available ? num(s.frames.low1) : DASH, u: 'FPS' }) },
  { key: 'frametime', group: 'fps', short: 'FT', name: 'Frametime', pick: 'Frametime', get: s => ({ v: s?.frames?.available ? num(s.frames.frameTimeMs, 1) : DASH, u: 'ms' }) },
  { key: 'ftGraph', group: 'fps', short: 'FT', name: 'Verlauf', pick: 'Frametime-Verlauf', get: () => ({ v: '' }) },
];
const GROUP_LABEL: Record<OvGroup, string> = { sys: '', gpu: 'GPU', cpu: 'CPU', ram: 'RAM', fps: 'FPS' };

/** Frametime-Verlauf der letzten Frames als feine Linie (Spitzen in Warnfarbe). Zeichnet nur bei neuen Daten. */
function FtSpark() {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef(-1);
  useFrame(() => {
    const c = ref.current; if (!c || !c.clientWidth || store.version === last.current) return;
    last.current = store.version;
    const { ctx, w, h } = setupCanvas(c);
    ctx.clearRect(0, 0, w, h);
    const r = store.frameTimes; const n = Math.min(r.size, 160); if (n < 2) return;
    let mx = 8, sum = 0;
    for (let i = r.size - n; i < r.size; i++) { mx = Math.max(mx, r.at(i).v); sum += r.at(i).v; }
    const avg = sum / n; mx = Math.min(100, mx * 1.2);
    const css = getComputedStyle(c);
    ctx.lineWidth = 1.2; ctx.strokeStyle = css.getPropertyValue('--ov-fps').trim() || '#FF9A3C';
    ctx.beginPath();
    for (let i = 0; i < n; i++) { const v = r.at(r.size - n + i).v; const x = (i / (n - 1)) * w, y = h - 1 - (v / mx) * (h - 2); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
    ctx.fillStyle = css.getPropertyValue('--hot').trim() || '#FF4F6D';
    for (let i = 0; i < n; i++) { const v = r.at(r.size - n + i).v; if (v > avg * 1.8) ctx.fillRect((i / (n - 1)) * w - 1, h - 1 - (v / mx) * (h - 2) - 1, 2, 2); }
  });
  return <canvas ref={ref} className="ov-spark" aria-label="Frametime-Verlauf" />;
}

/** Uhrzeit sekundengenau, auch wenn gerade kein Snapshot kommt. */
function useSecondTick(on: boolean) {
  const [, set] = useState(0);
  useEffect(() => { if (!on) return; const t = setInterval(() => set(x => x + 1), 1000); return () => clearInterval(t); }, [on]);
}

/** Gaming-Overlay: transparente Seite, die von der Desktop-App als klick-durchlässiges Fenster dargestellt wird. */
/**
 * panel = Sensor-Panel: dieselbe Tabelle bildschirmfüllend auf einem eigenen Monitor (z. B. hochkant).
 * Schwarzer Hintergrund statt Transparenz, Größe passt sich automatisch an Höhe und Breite an.
 */
export function OverlayView({ panel = false }: { panel?: boolean }) {
  const s = useSnapshot();
  const u = useUi();
  const th = useThresholds();
  const box = useRef<HTMLDivElement>(null);
  const [clickThrough, setClickThrough] = useState(true);
  useSecondTick(u.overlay.items.includes('clock'));
  // Fenstergröße an den Inhalt anpassen und Klick-Modus von der Desktop-App übernehmen
  const [fit, setFit] = useState(1);
  useEffect(() => {
    if (!panel || !box.current) return;
    // Natürliche Größe bei Skala 1 messen und so skalieren, dass die Tabelle den Bildschirm füllt (5 % Rand)
    const measure = () => {
      const el = box.current; if (!el) return;
      const cur = Number(getComputedStyle(el).getPropertyValue('--ov-scale')) || 1;
      const r = el.getBoundingClientRect();
      const nat = { w: r.width / cur, h: r.height / cur };
      if (!nat.w || !nat.h) return;
      const next = Math.max(0.5, Math.min(innerHeight * 0.92 / nat.h, innerWidth * 0.9 / nat.w));
      setFit(f => (Math.abs(f - next) > 0.01 ? next : f));
    };
    const ro = new ResizeObserver(measure); ro.observe(box.current);
    addEventListener('resize', measure);
    return () => { ro.disconnect(); removeEventListener('resize', measure); };
  }, [panel]);
  useEffect(() => {
    if (panel || !desktop.available || !box.current) return;
    const ro = new ResizeObserver(() => { const r = box.current!.getBoundingClientRect(); desktop.send('overlaySize', { w: Math.ceil(r.width + 16), h: Math.ceil(r.height + 16) }); });
    ro.observe(box.current);
    const wv = (globalThis as unknown as { chrome?: { webview?: { addEventListener(t: string, f: (e: { data: { type?: string; clickThrough?: boolean } }) => void): void } } }).chrome?.webview;
    wv?.addEventListener('message', e => { if (e.data?.type === 'overlayMode') setClickThrough(!!e.data.clickThrough); });
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (panel) return;
    document.documentElement.classList.add('transparent');
    return () => document.documentElement.classList.remove('transparent');
  }, [panel]);

  const on = new Set(u.overlay.items);
  const style = { '--ov-scale': panel ? fit : u.overlay.scale, '--ov-opacity': panel ? 1 : u.overlay.opacity } as CSSProperties;
  const table = panel || u.overlay.style === 'table';
  // Tabelle: feste Reihenfolge nach Gruppen; andere Stile: Reihenfolge der Auswahl
  const list = table ? OVERLAY_ITEMS.filter(i => on.has(i.key)) : u.overlay.items.map(k => OVERLAY_ITEMS.find(i => i.key === k)).filter((i): i is OvItem => !!i);

  return (
    <div className={`overlay ov-${table ? 'table' : u.overlay.style} ${u.overlay.colors === 'theme' ? 'ov-theme' : ''} ${panel ? 'ov-panel' : ''}`} style={style}>
      <div className={`ov-box ${desktop.available && !clickThrough ? 'drag' : ''}`} ref={box} title={desktop.available && !clickThrough ? 'Zum Verschieben ziehen' : undefined}>
        {list.map((it, idx) => {
          const gap = table && idx > 0 && list[idx - 1].group !== it.group;
          if (it.key === 'ftGraph') return <div key={it.key} className={`ov-item ov-g-fps ov-graph ${gap ? 'gap' : ''}`}><FtSpark /></div>;
          const cells = ([] as Cell[]).concat(it.get(s, th));
          return cells.map((c, ci) => {
            const name = table
              ? (it.key === 'clock' ? '' : `${GROUP_LABEL[it.group]}${GROUP_LABEL[it.group] && it.name !== GROUP_LABEL[it.group] ? ' | ' : ''}${it.name !== GROUP_LABEL[it.group] ? it.name : ''}${cells.length > 1 ? ` ${ci + 1}` : ''}`)
              : `${it.short}${cells.length > 1 ? ci + 1 : ''}`;
            return (
              <div key={`${it.key}${ci}`} className={`ov-item ov-g-${it.group} ${it.key === 'fps' ? 'fps' : ''} ${it.key === 'clock' ? 'ov-clock' : ''} ${c.hot ? 'hot' : ''} ${gap && ci === 0 ? 'gap' : ''}`}>
                {name && <span>{name}</span>}
                <b className="num">{c.v}{table && c.u && c.v !== DASH ? <sup>{c.u}</sup> : !table && c.u && c.v !== DASH && c.u !== 'FPS' ? (c.u === '%' || c.u === '°C' ? c.u : ` ${c.u}`) : ''}</b>
              </div>
            );
          });
        })}
      </div>
      {!desktop.available && !panel && <p className="ov-hint">Vorschau. In der Desktop-App erscheint das Overlay transparent über dem Spiel.</p>}
    </div>
  );
}
