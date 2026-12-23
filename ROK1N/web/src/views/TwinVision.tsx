import { useEffect, useRef, useState } from 'react';
import { ambient, useAmbient, useFramePolling, type AmbientState } from '../lib/ambient';
import { has, num } from '../lib/format';
import { TwinPhoto, fanName, type TwinMan, type Vision, type Platform } from './ambient/TwinPhoto';
import { ExplodeTwin } from './ambient/ExplodeTwin';
import { useTwinPkg } from '../lib/twinActive';
import { loadColor, thermalColor, type Mode } from './Thermal';
import '../styles/ambient.css';

/*
 * Thermal-, Load- und Airflow-Vision auf dem digitalen Zwilling (derselbe gerenderte Gehäusezwilling wie im Ambient Studio).
 * Eingefärbt werden nur Bauteile mit echtem Messwert – je Bauteil ein einheitlicher Wert, keine erfundene Verteilung.
 * Ohne Sensor schraffiert, unbestätigte Sensoren mit gestrichelter Bernstein-Kontur. Der Luftstrom ist schematisch.
 */
export const PART_CODES: Record<number, string> = { 1: 'board', 2: 'vrm', 3: 'cpu', 4: 'radiator', 5: 'ram0', 6: 'ram1', 7: 'gpu', 8: 'nvme0', 9: 'nvme1', 10: 'chipset', 11: 'psu', 12: 'cooler' };
const CODE_OF: Record<string, number> = Object.fromEntries(Object.entries(PART_CODES).map(([k, v]) => [v, +k]));
interface PartLike { id: string; label: string; kind?: string; temp?: number; load?: number; measured: boolean; flag?: string; rows?: [string, string][] }
interface FanLike { rpm?: number; label: string }
export type Scale = 'abs' | 'state';
const EMPTY = { devices: [], settings: { fanChannels: [] }, scenes: [], metrics: [], displays: [] } as unknown as AmbientState;
const rgbOf = (c: string) => { const m = c.match(/\d+/g); return m ? [+m[0], +m[1], +m[2]] : null; };

/** Temperaturgrenze je Bauteil: Herstellerangabe, wo bekannt, sonst ein klar gekennzeichneter Richtwert. */
export function partLimit(p: PartLike): { limit: number; src: string } | null {
  const id = p.id;
  if (id === 'cpu') return /7800X3D/i.test(p.label + JSON.stringify(p.rows ?? [])) ? { limit: 89, src: 'AMD: max. 89 °C (Ryzen 7 7800X3D)' } : { limit: 95, src: 'Richtwert 95 °C' };
  if (id === 'gpu') return { limit: 90, src: 'Richtwert 90 °C (NVIDIA GPU-Kern)' };
  if (id.startsWith('nvme')) { const g = p.rows?.find(r => r[0] === 'Grenzen')?.[1].match(/(\d+)/); return g ? { limit: +g[1], src: `${g[1]} °C laut Laufwerk` } : { limit: 70, src: 'Richtwert 70 °C' }; }
  if (id.startsWith('ram')) return { limit: 85, src: 'Richtwert 85 °C (JEDEC)' };
  if (id === 'vrm') return { limit: 105, src: 'Richtwert 105 °C' };
  if (id === 'chipset') return { limit: 90, src: 'Richtwert 90 °C' };
  if (id === 'board') return { limit: 80, src: 'Richtwert 80 °C' };
  if (id === 'radiator' || id === 'cooler') return { limit: 60, src: 'Richtwert 60 °C (Kühlflüssigkeit)' };
  return null;
}
/** Zustand relativ zur Grenze: kühl → normal → warm → kritisch (weicher Verlauf). */
export function stateColor(r: number): string {
  const stops: [number, number[]][] = [[0.0, [47, 155, 255]], [0.6, [61, 220, 132]], [0.8, [255, 200, 61]], [0.9, [255, 120, 50]], [1.0, [255, 59, 79]]];
  const x = Math.max(0, Math.min(1, r)); let i = 0; while (i < stops.length - 2 && x > stops[i + 1][0]) i++;
  const [a, ca] = stops[i], [b, cb] = stops[i + 1]; const t = (x - a) / (b - a || 1);
  return `rgb(${ca.map((v, k) => Math.round(v + (cb[k] - v) * t)).join(',')})`;
}

/** Plattform je Perspektive (Anteile der Gehäuse-Box) */
export const CASE_PLATFORM: Record<'cinematic' | 'editor', Platform> & { explode?: Platform } = {
  cinematic: { rx: 0.74, ry: 0.2, dy: 0.17, t: 0.02, box: '3' },
  editor: { rx: 0.7, ry: 0.085, dy: 0.02, t: 0.018, box: '3' },
};

export function TwinVision({ parts, fans, mode, labels, airflow, selected, onSelect, view, scale = 'abs', opacity = 0.55, open, fan, onFan }: {
  parts: PartLike[]; fans: { front: FanLike[]; rear: FanLike[]; top: FanLike[] }; mode: Mode | 'hybrid'; labels: boolean; airflow: boolean;
  selected: string | null; onSelect: (id: string | null) => void; view: 'cinematic' | 'editor' | 'explode'; scale?: Scale; opacity?: number;
  open?: boolean; fan?: number | null; onFan?: (f: number | null) => void;
}) {
  const st = useAmbient(); useEffect(() => { if (!ambient.state) void ambient.reload(); }, []);
  const { pkg } = useTwinPkg(view);
  useFramePolling(mode === 'hw' || mode === 'hybrid');
  const [pins, setPins] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('rok1n.thermal.pins') ?? '[]'); } catch { return []; } });
  const togglePin = (id: string) => setPins(p => { const n = p.includes(id) ? p.filter(x => x !== id) : [...p, id]; try { localStorage.setItem('rok1n.thermal.pins', JSON.stringify(n)); } catch { /* egal */ } return n; });
  const hits = useRef<{ id: string; r: number[]; pin: number[]; fan?: number }[]>([]);
  const byId = new Map(parts.map(p => [p.id, p]));
  const vision: Vision = { tint: mode !== 'hw' && mode !== 'hybrid', rgb: mode === 'hybrid', opacity, selected: selected ? CODE_OF[selected] ?? null : null, parts: {} };
  for (const [code, id] of Object.entries(PART_CODES)) {
    const p = byId.get(id); if (!p) continue;
    const lim = partLimit(p);
    if (mode === 'load') vision.parts[+code] = { measured: has(p.load), color: has(p.load) ? rgbOf(loadColor(p.load!)) : null, heat: has(p.load) ? p.load! / 100 : 0 };
    else {
      const ok = p.measured && has(p.temp); const heat = ok && lim ? p.temp! / lim.limit : 0;
      vision.parts[+code] = { measured: ok, unconfirmed: !ok && !!p.flag, heat, color: ok ? rgbOf(scale === 'state' && lim ? stateColor(heat) : thermalColor(p.temp!)) : null };
    }
  }
  const valueOf = (p: PartLike) => {
    if (mode === 'load') return has(p.load) ? `${num(p.load)} %` : '–';
    if (p.measured && has(p.temp)) { const lim = partLimit(p); return scale === 'state' && lim ? `${num(p.temp, 1)} °C · ${Math.round(p.temp! / lim.limit * 100)} %` : `${num(p.temp, 1)} °C`; }
    return p.flag ? 'unbestätigt' : 'kein Sensor';
  };
  /** Lüfter des aktiven Modells → (Slot, Drehzahlsensor in Anschlussreihenfolge je Gruppe, konfigurierte Richtung) */
  const fanTable = (man: TwinMan): [number, FanLike | undefined, 'in' | 'out'][] => {
    const gi: Record<string, number> = {};
    return Object.keys(man.fans ?? {}).map(Number).sort((a, b) => a - b).map(n => {
      const fm = man.fans![String(n)]; const grp = fm.pos === 'cooler' ? 'cooler' : n <= 2 ? 'front' : n === 3 ? 'rear' : 'top'; const k = gi[grp] = (gi[grp] ?? -1) + 1;
      const f = grp === 'front' ? fans.front[k] : grp === 'rear' ? fans.rear[k] : grp === 'top' ? fans.top[k] : fans.top[0];
      return [n, f, (fm.dir as 'in' | 'out') ?? (n <= 2 ? 'in' : 'out')];
    });
  };
  const overlay = (ctx: CanvasRenderingContext2D, map: (x: number, y: number) => [number, number], man: TwinMan, t: number, sc: number) => {
    const W = ctx.canvas.clientWidth, H = ctx.canvas.clientHeight;
    // ---------- Luftstrom (schematisch): weiche Stromlinien mit Tiefenstaffelung ----------
    if (airflow && man.fans) {
      const mid = man.parts?.['1'] ?? { cx: man.w / 2, cy: man.h / 2 };
      // Lüfter des aktiven Modells mit konfigurierter Richtung; Drehzahl je Gruppe in Anschlussreihenfolge (echte Sensoren, sonst ruhig)
      const slots: [string, FanLike | undefined, 'in' | 'out'][] = fanTable(man).map(([n, f, d]) => [String(n), f ?? { rpm: undefined, label: '' }, d]);
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      for (const [k, f, dir] of slots) {
        const fp = man.fans[k]; if (!fp || !f) continue;
        const [fx, fy] = map(fp.cx, fp.cy); const [mx, my] = map(mid.cx, mid.cy);
        let dx = mx - fx, dy = my - fy; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L; const nx = -dy, ny = dx;
        const R = Math.max(14, fp.r * sc * 0.9);
        const col = dir === 'in' ? [90, 200, 255] : [255, 160, 70]; const speed = has(f.rpm) ? Math.min(1.5, Math.max(0.25, f.rpm! / 1100)) : 0.3;
        // Abluft-Schwerpunkt: Ansaugströme laufen durch das Gehäuse dorthin weiter (schematisch)
        const exK = slots.filter(q => q[2] === 'out').map(q => q[0]);
        const ex = exK.length ? exK.reduce((u, q) => { const [x, y] = map(man.fans![q].cx, man.fans![q].cy); return [u[0] + x / exK.length, u[1] + y / exK.length]; }, [0, 0]) : [mx, my - L * 0.4];
        for (let lane = -2; lane <= 2; lane++) {
          const depth = 1 - Math.abs(lane) / 3;                         // äußere Bahnen schmaler und blasser → räumliche Staffelung
          const off = lane / 2 * R;
          let P: number[][];
          if (dir === 'in') P = [[fx - dx * 80 + nx * off, fy - dy * 80 + ny * off], [fx + nx * off * 0.8, fy + ny * off * 0.8], [mx + nx * off * 0.7, my + ny * off * 0.7], [fx + (ex[0] - fx) * 0.82 + nx * off * 0.5, fy + (ex[1] - fy) * 0.82 + ny * off * 0.5]];
          else P = [[fx + dx * L * 0.5 + nx * off * 0.6, fy + dy * L * 0.5 + ny * off * 0.6], [fx + dx * L * 0.2 + nx * off * 0.8, fy + dy * L * 0.2 + ny * off * 0.8], [fx + nx * off, fy + ny * off], [fx - dx * 90 + nx * off * 1.3, fy - dy * 90 + ny * off * 1.3]];
          const at = (u: number) => { const v = 1 - u; const k0 = v * v * v, k1 = 3 * v * v * u, k2 = 3 * v * u * u, k3 = u * u * u; return [k0 * P[0][0] + k1 * P[1][0] + k2 * P[2][0] + k3 * P[3][0], k0 * P[0][1] + k1 * P[1][1] + k2 * P[2][1] + k3 * P[3][1]]; };
          // ruhige Grundlinie
          ctx.strokeStyle = `rgba(${col},${0.05 * depth})`; ctx.lineWidth = 6 * depth + 2; ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]); ctx.bezierCurveTo(P[1][0], P[1][1], P[2][0], P[2][1], P[3][0], P[3][1]); ctx.stroke();
          // feine Partikel, die mit der Drehzahl mitwandern (dezent, keine schnellen Wechsel)
          for (let q = 0; q < 5; q++) {
            const u = ((t * speed * 0.22 + q / 5 + (lane + 2) * 0.071) % 1); const pp = at(u); const al = Math.sin(u * Math.PI) * 0.35 * depth;
            ctx.fillStyle = `rgba(${col},${al})`; ctx.beginPath(); ctx.arc(pp[0] + Math.sin(u * 9 + lane) * 2, pp[1] + Math.cos(u * 7 + q) * 2, 1.1 + depth * 0.9, 0, Math.PI * 2); ctx.fill();
          }
          // wandernde, weich auslaufende Pulse
          for (let q = 0; q < 2; q++) {
            const u0 = ((t * speed * 0.38 + q * 0.5 + (lane + 2) * 0.13) % 1);
            for (let s2 = 0; s2 < 16; s2++) {
              const u = u0 - s2 * 0.016; if (u < 0 || u > 1) continue; const p0 = at(u), p1 = at(Math.max(0, u - 0.016));
              const al = (1 - s2 / 16) * Math.sin(Math.min(1, u) * Math.PI) * 0.55 * depth;
              ctx.strokeStyle = `rgba(${col},${al})`; ctx.lineWidth = (2.6 - s2 * 0.11) * (0.6 + depth * 0.6);
              ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
            }
          }
        }
      }
      ctx.restore();
      ctx.font = "500 11px 'Saira Semi Condensed', sans-serif"; ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.textAlign = 'left';
      ctx.fillText('Luftstrom schematisch – keine Strömungssimulation · Blau: Ansaugen, Orange: Abluft · Richtung aus deiner Lüfterkonfiguration, Drehzahlen nach Reihenfolge der Lüfteranschlüsse', 14, H - 14);
    }
    // ---------- Callouts außerhalb der Hardware, kollisionsfrei, anheftbar ----------
    hits.current = [];
    const show = Object.entries(PART_CODES).map(([code, id]) => ({ code, id, p: byId.get(id), mp: man.parts?.[code] }))
      .filter(x => x.p && x.mp && x.mp.px >= 300 && (labels || pins.includes(x.id)));
    if (!man.parts) return;
    // Spalten direkt neben den Bauteilen (Vereinigung der Bauteil-Umrisse), nicht am Bildrand
    const pb = Object.values(man.parts).reduce((u, q) => [Math.min(u[0], q.bbox[0]), Math.min(u[1], q.bbox[1]), Math.max(u[2], q.bbox[2]), Math.max(u[3], q.bbox[3])], [1e9, 1e9, -1e9, -1e9]);
    let [bx0] = map(pb[0], pb[1]); let [bx1] = map(pb[2], pb[3]); const cxm = (bx0 + bx1) / 2;
    ctx.font = "600 12px 'Saira Semi Condensed', sans-serif";
    type Item = { code: string; id: string; ax: number; ay: number; txt: string; val: string; w: number; side: number; y: number; fan?: number; col?: string };
    const items: Item[] = show.map(x => { const [ax, ay] = map(x.mp!.cx, x.mp!.cy); const txt = `${x.p!.label}`; const val = valueOf(x.p!); const w = Math.max(ctx.measureText(txt).width, ctx.measureText(val).width) + 30; return { code: x.code, id: x.id, ax, ay, txt, val, w, side: ax < cxm ? -1 : 1, y: 0 }; });
    // Lüfter-Schilder (bei Luftstrom oder Auswahl): Lage, Rolle und Drehzahl, im selben kollisionsfreien Spaltensystem
    if (man.fans) for (const [k, fp] of Object.entries(man.fans)) {
      const i = +k; if (!(airflow || fan === i)) continue; const row = fanTable(man).find(r => r[0] === i); const fl = row?.[1]; const dir = row?.[2] ?? 'out'; if (!fl && fan !== i && !airflow) continue;
      const [ax, ay] = map(fp.cx, fp.cy); const txt = `${fanName(i, man.fans)} · ${dir === 'in' ? 'Ansaugen' : 'Abluft'}`; const val = fl && has(fl.rpm) ? `${num(fl.rpm)} U/min` : 'keine Drehzahl';
      const w = Math.max(ctx.measureText(txt).width, ctx.measureText(val).width) + 30;
      items.push({ code: '', id: `fan${i}`, ax, ay, txt, val, w, side: ax < cxm ? -1 : 1, y: 0, fan: i, col: dir === 'in' ? 'rgb(110,205,255)' : 'rgb(255,170,90)' });
    }
    if (!items.length) return;
    // Wenn Platz ist: Spalten außerhalb des gesamten Geräts (Gehäuse, Lüfter), damit kein Schild Hardware verdeckt
    if (man.bbox) {
      const [hx0] = map(man.bbox[0], man.bbox[1]); const [hx1] = map(man.bbox[2], man.bbox[3]);
      const mw = Math.max(...items.map(i => i.w)) + 34;
      const leftOk = hx0 - mw >= 8, rightOk = hx1 + mw <= W - 8;
      if (leftOk && rightOk) { bx0 = hx0; bx1 = hx1; }
      else if (leftOk) { bx0 = hx0; for (const i of items) i.side = -1; }
      else if (rightOk) { bx1 = hx1; for (const i of items) i.side = 1; }
    }
    const H0 = 40, gap = 8;
    for (const side of [-1, 1]) {
      const col = items.filter(i => i.side === side).sort((a, b) => a.ay - b.ay);
      // von oben nach unten stapeln, danach von unten zurückschieben (bleibt im Bild)
      let y = 8; for (const it of col) { it.y = Math.max(y, it.ay - H0 / 2); y = it.y + H0 + gap; }
      let lim = H - 30; for (const it of [...col].reverse()) { if (it.y + H0 > lim) it.y = lim - H0; lim = it.y - gap; }
    }
    for (const it of items) {
      const sel = it.fan != null ? fan === it.fan : selected === it.id, pinned = pins.includes(it.id);
      const x = it.side < 0 ? Math.max(8, bx0 - 26 - it.w) : Math.min(W - it.w - 8, bx1 + 26);
      const ex = it.side < 0 ? x + it.w : x; const ey = it.y + H0 / 2;
      // Verbindungslinie: vom Bauteil waagrecht zur Spalte, dann zum Schild
      ctx.strokeStyle = sel ? 'rgba(0,229,255,0.9)' : 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1;
      const kx = it.side < 0 ? Math.min(it.ax - 10, bx0 - 10) : Math.max(it.ax + 10, bx1 + 10);
      ctx.beginPath(); ctx.moveTo(it.ax, it.ay); ctx.lineTo(kx, it.ay); ctx.lineTo(it.side < 0 ? ex + 8 : ex - 8, ey); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(it.ax, it.ay, 3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = 'rgba(8,10,14,0.86)'; ctx.beginPath(); ctx.roundRect(x, it.y, it.w, H0, 8); ctx.fill();
      ctx.strokeStyle = sel ? 'rgba(0,229,255,0.9)' : pinned ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.font = "500 11px 'Saira Semi Condensed', sans-serif"; ctx.fillText(it.txt, x + 10, it.y + 15);
      const c = vision.parts[+it.code]; ctx.fillStyle = it.col ?? (c?.measured && c.color ? `rgb(${c.color.join(',')})` : c?.unconfirmed ? '#ffb840' : 'rgba(255,255,255,0.5)');
      ctx.font = "700 14px 'Chakra Petch', sans-serif"; ctx.fillText(it.val, x + 10, it.y + 33);
      if (it.fan != null) { hits.current.push({ id: it.id, r: [x, it.y, x + it.w, it.y + H0], pin: [0, 0, -1, -1], fan: it.fan }); continue; }
      // Stecknadel: Messwert bleibt sichtbar, auch wenn die Beschriftung aus ist
      const px = x + it.w - 16, py = it.y + 12; ctx.fillStyle = pinned ? '#00e5ff' : 'rgba(255,255,255,0.3)';
      ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(px - 0.75, py, 1.5, 7);
      hits.current.push({ id: it.id, r: [x, it.y, x + it.w, it.y + H0], pin: [px - 10, py - 10, px + 10, py + 12] });
    }
  };
  const onOverlayClick = (x: number, y: number) => {
    for (const h of hits.current) {
      if (x >= h.pin[0] && x <= h.pin[2] && y >= h.pin[1] && y <= h.pin[3]) { togglePin(h.id); return true; }
      if (x >= h.r[0] && x <= h.r[2] && y >= h.r[1] && y <= h.r[3]) { if (h.fan != null) onFan?.(h.fan); else onSelect(h.id); return true; }
    }
    return false;
  };
  return (
    <div className="tv-twin">
      <TwinOrExplode explode={view === 'explode'} st={st ?? EMPTY} pkg={pkg} label="Digitaler Zwilling des PC-Gehäuses" vision={vision} zoomKey={`thermal-${view}`} onOverlayClick={onOverlayClick}
        onPart={c => onSelect(c ? PART_CODES[c] && byId.has(PART_CODES[c]) ? PART_CODES[c] : null : null)} overlay={overlay} overlayLive={airflow}
        platform={view === 'explode' ? undefined : CASE_PLATFORM[view]} open={view !== 'explode' && open} onFan={onFan} selFan={fan ?? null}
        focus={fan != null ? { key: `fan${fan}`, fan } : selected && CODE_OF[selected] ? { key: selected, part: CODE_OF[selected] } : null} />
    </div>
  );
}

function TwinOrExplode({ explode, ...p }: { explode: boolean } & React.ComponentProps<typeof TwinPhoto>) {
  return explode ? <ExplodeTwin {...p} /> : <TwinPhoto {...p} />;
}
