import { fanValue } from '../lib/fanGroups';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ambient, useAmbient, useFramePolling, type AmbientState } from '../lib/ambient';
import { has, num } from '../lib/format';
import { TwinPhoto, fanName, type TwinMan, type Vision, type Platform } from './ambient/TwinPhoto';
import { ExplodeTwin } from './ambient/ExplodeTwin';
import { ExplodedView, useXAvail, useXStyle, type XTele } from './ambient/ExplodedView';
import { makeXTele } from '../lib/explodeTele';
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
interface FanLike { rpm?: number; label: string; group?: number }
export interface Telemetry { load?: number; power?: number; rpm?: number; rpmLabel?: string }
export type Scale = 'abs' | 'state';
export type TProfile = 'precision' | 'cinematic' | 'holo' | 'blueprint';
export const PROFILE_CODE: Record<TProfile, number> = { precision: 0, cinematic: 1, holo: 2, blueprint: 3 };
export const PROFILE_LABEL: Record<TProfile, string> = { precision: 'Präzise', cinematic: 'Cinematic', holo: 'Holografisch', blueprint: 'Blueprint' };
const DIAG_COL: Record<string, string> = { ok: '#3ddc84', note: '#ffc83d', warn: '#ff3b4f', none: 'rgba(255,255,255,0.45)' };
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

export function TwinVision({ parts, fans, mode, labels, airflow, selected, onSelect, view, scale = 'abs', opacity = 0.55, open, fan, onFan, profile = 'precision', scan, diag, fanOverride, telemetry, hist, morph, camera, studio }: {
  parts: PartLike[]; fans: { front: FanLike[]; rear: FanLike[]; top: FanLike[]; slots?: Partial<Record<number, FanLike>> }; mode: Mode | 'hybrid'; labels: boolean; airflow: boolean;
  selected: string | null; onSelect: (id: string | null) => void; view: 'cinematic' | 'editor' | 'explode'; scale?: Scale; opacity?: number;
  open?: boolean; fan?: number | null; onFan?: (f: number | null) => void;
  /** Darstellungsprofil (nur Darstellung, Messwerte unverändert) */ profile?: TProfile;
  /** Diagnose-Scan: Fortschritt 0…1 und Ergebnis je Bauteil/Lüfter (id → Stufe) */ scan?: number | null; diag?: Record<string, string>;
  /** vom Benutzer zugeordnete Drehzahlsensoren je Lüfterplatz */ fanOverride?: Record<number, FanLike>;
  /** zusätzliche echte Messwerte je Bauteil (Auslastung, Leistung, Drehzahl) für das Diagnose-HUD */ telemetry?: Record<string, Telemetry>;
  /** Übergang real → holografisch (Showcase): Lage der Scan-Ebene 0…1 */ morph?: number | null;
  /** Kamerafahrt und Grundlicht (Showcase) */ camera?: React.ComponentProps<typeof TwinPhoto>['camera']; studio?: number;
  /** aufgezeichneter Temperaturverlauf je Bauteil */ hist?: (id: string) => { t: number; v: number }[] | undefined;
}) {
  const st = useAmbient(); useEffect(() => { if (!ambient.state) void ambient.reload(); }, []);
  const { pkg } = useTwinPkg(view);
  useFramePolling(mode === 'hw' || mode === 'hybrid');
  const [pins, setPins] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('rok1n.thermal.pins') ?? '[]'); } catch { return []; } });
  const togglePin = (id: string) => setPins(p => { const n = p.includes(id) ? p.filter(x => x !== id) : [...p, id]; try { localStorage.setItem('rok1n.thermal.pins', JSON.stringify(n)); } catch { /* egal */ } return n; });
  const [hov, setHov] = useState<string | null>(null);
  const xtele = useMemo(() => makeXTele({ parts: parts as never, twinFans: fans as never }), [parts, fans]);
  const hud = (profile === 'holo' || profile === 'blueprint') && mode !== 'hw' && mode !== 'hybrid' && view !== 'explode';
  const hits = useRef<{ id: string; r: number[]; pin: number[]; fan?: number }[]>([]);
  const byId = new Map(parts.map(p => [p.id, p]));
  const vision: Vision = { tint: mode !== 'hw' && mode !== 'hybrid', rgb: mode === 'hybrid', opacity, profile: mode === 'hw' || mode === 'hybrid' ? 0 : PROFILE_CODE[profile], scan: scan ?? undefined, morph: morph ?? undefined, selected: selected ? CODE_OF[selected] ?? null : null, parts: {} };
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
      return [n, fanOverride?.[n] ?? (fans.slots ? fans.slots[grp === 'cooler' ? 4 : n] : f), (fm.dir as 'in' | 'out') ?? (n <= 2 ? 'in' : 'out')];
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
    }
    // ---------- Diagnose-Scan: Ergebnis erscheint am Bauteil, sobald die Scanlinie es erreicht ----------
    if (scan != null && diag) {
      const xs = scan * man.w; ctx.save();
      const marks: [string, number, number][] = [];
      for (const [code, id] of Object.entries(PART_CODES)) { const mp = man.parts?.[code]; if (mp && diag[id] && mp.cx <= xs) marks.push([id, mp.cx, mp.cy]); }
      if (man.fans) for (const [k, fp] of Object.entries(man.fans)) if (diag[`fan${k}`] && fp.cx <= xs) marks.push([`fan${k}`, fp.cx, fp.cy]);
      for (const [id, x0, y0] of marks) { const [x, y] = map(x0, y0); const col = DIAG_COL[diag[id]];
        ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); }
      ctx.font = "600 12px 'Saira Semi Condensed', sans-serif"; ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.textAlign = 'left';
      ctx.fillText(scan < 1 ? `Diagnose-Scan · ${Math.round(scan * 100)} % · wertet nur vorhandene Messwerte aus` : 'Diagnose-Scan abgeschlossen · Ergebnis in der Seitenleiste', 14, 22);
      ctx.restore();
    }
    // ---------- Callouts außerhalb der Hardware, kollisionsfrei, anheftbar ----------
    hits.current = [];
    if (hud && man.parts) { drawHud(ctx, map, man, t, W, H); return; }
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
      const [ax, ay] = map(fp.cx, fp.cy); const txt = `${fanName(i, man.fans)} · ${dir === 'in' ? 'Ansaugen' : 'Abluft'}`; const val = fanValue(fl);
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
    // Dichte nach Zoom: kompakt (ein Wert), normal, ausführlich (mit Grenzwertanteil) – ohne Überlappung
    const detail = sc > 1.05 ? 2 : sc < 0.42 || items.length * 48 > H - 30 ? 0 : 1;
    if (detail === 0) for (const it of items) { it.txt = `${it.txt}  ${it.val}`; it.w = ctx.measureText(it.txt).width + 34; }
    const H0 = detail === 0 ? 24 : detail === 2 ? 54 : 40, gap = detail === 0 ? 5 : 8;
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
      const c = vision.parts[+it.code]; const vc = it.col ?? (c?.measured && c.color ? `rgb(${c.color.join(',')})` : c?.unconfirmed ? '#ffb840' : 'rgba(255,255,255,0.5)');
      ctx.textAlign = 'left';
      if (detail === 0) { ctx.fillStyle = vc; ctx.beginPath(); ctx.arc(x + 11, it.y + 12, 3, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = "600 11.5px 'Saira Semi Condensed', sans-serif"; ctx.fillText(it.txt, x + 20, it.y + 16); }
      else {
        ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.font = "500 11px 'Saira Semi Condensed', sans-serif"; ctx.fillText(it.txt, x + 10, it.y + 15);
        ctx.fillStyle = vc; ctx.font = "700 14px 'Chakra Petch', sans-serif"; ctx.fillText(it.val, x + 10, it.y + 33);
        if (detail === 2) { const p = byId.get(it.id); const lim = p ? partLimit(p) : null; ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = "500 10.5px 'Saira Semi Condensed', sans-serif";
          ctx.fillText(it.fan != null ? 'Drehzahl nur angezeigt' : p?.measured && has(p.temp) && lim ? `Grenze ${lim.limit} °C · ${Math.round(p.temp! / lim.limit * 100)} %` : p?.measured ? '' : 'nicht bewertet', x + 10, it.y + 48); }
      }
      if (it.fan != null) { hits.current.push({ id: it.id, r: [x, it.y, x + it.w, it.y + H0], pin: [0, 0, -1, -1], fan: it.fan }); continue; }
      // Stecknadel: Messwert bleibt sichtbar, auch wenn die Beschriftung aus ist
      const px = x + it.w - 16, py = it.y + (detail === 0 ? 9 : 12); ctx.fillStyle = pinned ? '#00e5ff' : 'rgba(255,255,255,0.3)';
      ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(px - 0.75, py, 1.5, 7);
      hits.current.push({ id: it.id, r: [x, it.y, x + it.w, it.y + H0], pin: [px - 10, py - 10, px + 10, py + 12] });
    }
  };
  /* ===== Dynamisches Diagnose-HUD (Holografisch/Blueprint): wenige Instrumente, Details bei Hover/Auswahl ===== */
  const drawHud = (ctx: CanvasRenderingContext2D, map: (x: number, y: number) => [number, number], man: TwinMan, t: number, W: number, H: number) => {
    const wide = W / H > 2.3; const CW = wide ? 236 : 214; const CY = '0,229,255';
    const F = (w: number, sz: number, fam = "'Saira Semi Condensed'") => `${w} ${sz}px ${fam}, sans-serif`;
    const pb = man.bbox; const [hx0] = map(pb[0], pb[1]); const [hx1] = map(pb[2], pb[3]);
    const ratio = (p: PartLike) => { const l = partLimit(p); return p.measured && has(p.temp) && l ? p.temp! / l.limit : 0; };
    const entries = Object.entries(PART_CODES).map(([code, id]) => ({ code, id, p: byId.get(id), mp: man.parts?.[code] })).filter(x => x.p && x.mp && x.mp.px >= 300);
    const sweep = scan ?? morph; const xsScan = sweep != null ? pb[0] + sweep * (pb[2] - pb[0]) + 0 : null;
    const revealed = (cx: number) => xsScan == null || cx <= xsScan;
    // technische Messpunkte an allen Bauteilen (ohne Text): Fadenkreuz, Farbe des Messwerts bzw. neutral
    for (const e of entries) {
      if (!revealed(e.mp!.cx)) continue;
      const [x, y] = map(e.mp!.cx, e.mp!.cy); const c = vision.parts[+e.code]; const col = c?.measured && c.color ? `rgb(${c.color.join(',')})` : 'rgba(150,190,210,0.55)';
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x - 3, y); ctx.moveTo(x + 3, y); ctx.lineTo(x + 7, y); ctx.moveTo(x, y - 7); ctx.lineTo(x, y - 3); ctx.moveTo(x, y + 3); ctx.lineTo(x, y + 7); ctx.stroke();
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, c?.measured ? 2.2 : 1.4, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    }
    // Diagnose-Scan 2.0: Daten erscheinen, sobald die Scan-Ebene das Bauteil erreicht
    // Sichtbar: wichtigste Werte (CPU, GPU, alles ab 85 % der Grenze), dazu Hover/Auswahl/angeheftet
    const key = (id: string, p: PartLike) => id === 'cpu' || id === 'gpu' || ratio(p) >= 0.85 || pins.includes(id);
    const shown = entries.filter(e => !selected || e.id === hov).filter(e => (labels && key(e.id, e.p!)) || e.id === hov || e.id === selected || (!!diag?.[e.id] && e.p!.measured))
      .filter(e => revealed(e.mp!.cx) && e.id !== selected);
    type Card = { e: typeof entries[number]; ax: number; ay: number; side: number; y: number; h: number; x: number };
    const rows = (id: string, p: PartLike): [string, string][] => { const tm = telemetry?.[id]; const r: [string, string][] = [];
      if (tm && has(tm.load)) r.push(['Auslastung', `${num(tm.load)} %`]); if (tm && has(tm.power)) r.push(['Leistung', `${num(tm.power, 0)} W`]);
      if (tm && has(tm.rpm)) r.push([tm.rpmLabel ?? 'Lüfter', `${num(tm.rpm)} U/min`]); if (!p.measured) r.unshift(['Temperatur', p.flag ? 'unbestätigt' : 'kein Sensor']); return r; };
    const cards: Card[] = shown.map(e => { const [ax, ay] = map(e.mp!.cx, e.mp!.cy); const r = rows(e.id, e.p!); const h = 58 + (e.p!.measured && hist?.(e.id)?.length ? 22 : 0) + r.length * 15;
      return { e, ax, ay, side: ax < (hx0 + hx1) / 2 ? -1 : 1, y: 0, h, x: 0 }; });
    const leftRoom = hx0 - 24, rightRoom = W - hx1 - 24;
    for (const c of cards) { if (c.side < 0 && leftRoom < CW && rightRoom >= CW) c.side = 1; if (c.side > 0 && rightRoom < CW && leftRoom >= CW) c.side = -1; }
    for (const side of [-1, 1]) {
      const col = cards.filter(c => c.side === side).sort((a, b) => a.ay - b.ay);
      // 32:9: zweite Spalte, wenn eine Spalte nicht reicht
      const room = side < 0 ? leftRoom : rightRoom; const cols = wide && room >= CW * 2 + 16 && col.reduce((a, c) => a + c.h + 10, 0) > H - 60 ? 2 : 1;
      col.forEach((c, k) => { const lane = cols === 2 ? k % 2 : 0; c.x = side < 0 ? Math.max(8, hx0 - 24 - CW - lane * (CW + 14)) : Math.min(W - CW - 8, hx1 + 24 + lane * (CW + 14)); });
      for (let lane = 0; lane < cols; lane++) { const ln = col.filter((_, k) => (cols === 2 ? k % 2 : 0) === lane);
        let y = 44; for (const c of ln) { c.y = Math.max(y, c.ay - c.h / 2); y = c.y + c.h + 10; }
        let lim = H - 40; for (const c of [...ln].reverse()) { if (c.y + c.h > lim) c.y = lim - c.h; lim = c.y - 10; } }
    }
    const spark = (id: string, x: number, y: number, w: number, h: number, col: string) => {
      const r = hist?.(id); if (!r || r.length < 2) return; const pts = r.slice(-180); let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v)); if (hi - lo < 3) { const m = (hi + lo) / 2; lo = m - 1.5; hi = m + 1.5; }
      const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1; ctx.strokeStyle = col; ctx.lineWidth = 1.3; ctx.beginPath();
      pts.forEach((p, i) => { const px = x + (p.t - t0) / Math.max(1, t1 - t0) * w, py = y + h - (p.v - lo) / (hi - lo) * h; if (i && p.t - pts[i - 1].t < 5000) ctx.lineTo(px, py); else ctx.moveTo(px, py); }); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.font = F(500, 9.5); ctx.textAlign = 'right'; ctx.fillText(`${num(lo, 0)}–${num(hi, 0)} °C`, x + w, y - 2); ctx.textAlign = 'left';
    };
    const panel = (x: number, y: number, w: number, h: number, accent: string, strong = false) => {
      const g = ctx.createLinearGradient(x, y, x, y + h); g.addColorStop(0, 'rgba(6,16,24,0.86)'); g.addColorStop(1, 'rgba(3,8,12,0.78)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.fill();
      ctx.strokeStyle = `rgba(${CY},${strong ? 0.55 : 0.22})`; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = accent; ctx.fillRect(x, y + 8, 2, h - 16);                       // Messfarbe als schmale Akzentkante
      ctx.strokeStyle = `rgba(${CY},0.7)`; const k = 7; ctx.beginPath();               // Eckmarken
      ctx.moveTo(x + w - k, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + k); ctx.moveTo(x, y + h - k); ctx.lineTo(x, y + h); ctx.lineTo(x + k, y + h); ctx.stroke();
    };
    for (const c of cards) {
      const p = c.e.p!; const vc = vision.parts[+c.e.code]; const col = vc?.measured && vc.color ? `rgb(${vc.color.join(',')})` : p.flag ? '#ffb840' : 'rgba(170,200,215,0.6)';
      const ex = c.side < 0 ? c.x + CW : c.x, ey = c.y + 18;
      ctx.strokeStyle = `rgba(${CY},0.38)`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(c.ax + c.side * 9, c.ay); ctx.lineTo(ex - c.side * 14, ey); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(c.ax, c.ay, 6, 0, Math.PI * 2); ctx.stroke();
      panel(c.x, c.y, CW, c.h, col, c.e.id === hov);
      ctx.fillStyle = 'rgba(200,230,240,0.7)'; ctx.font = F(600, 10.5); ctx.fillText(p.label.toUpperCase().slice(0, 30), c.x + 12, c.y + 16);
      const lim = partLimit(p);
      ctx.fillStyle = col; ctx.font = F(700, 22, "'Chakra Petch'"); ctx.fillText(p.measured && has(p.temp) ? `${num(p.temp, 1)}` : '–', c.x + 12, c.y + 42);
      const vw = ctx.measureText(p.measured && has(p.temp) ? `${num(p.temp, 1)}` : '–').width;
      if (p.measured) { ctx.font = F(500, 12); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillText('°C', c.x + 16 + vw, c.y + 42); }
      if (lim && p.measured && has(p.temp)) { const r = Math.min(1, p.temp! / lim.limit); const bx = c.x + CW - 92, by = c.y + 34;
        ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(bx, by, 80, 3); ctx.fillStyle = stateColor(r); ctx.fillRect(bx, by, 80 * r, 3);
        ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = F(500, 9.5); ctx.fillText(`${Math.round(r * 100)} % von ${lim.limit} °C`, bx, by - 4); }
      let yy = c.y + 54;
      if (p.measured && hist?.(c.e.id)?.length) { spark(c.e.id, c.x + 12, yy + 4, CW - 24, 14, col); yy += 22; }
      ctx.font = F(500, 11);
      for (const [k, v] of rows(c.e.id, p)) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText(k, c.x + 12, yy + 8); ctx.fillStyle = 'rgba(235,245,250,0.92)'; ctx.textAlign = 'right'; ctx.fillText(v, c.x + CW - 12, yy + 8); ctx.textAlign = 'left'; yy += 15; }
      hits.current.push({ id: c.e.id, r: [c.x, c.y, c.x + CW, c.y + c.h], pin: [0, 0, -1, -1] });
    }
    // Lüfter: kompakte Drehzahl-Marken direkt am Lüfter, ohne Verbindungslinien
    if (man.fans && (airflow || scan != null)) for (const [n, fl] of fanTable(man)) { const fp = man.fans[String(n)]; if (!fp || !revealed(fp.cx)) continue;
      const [x, y] = map(fp.cx, fp.cy); const v = fanValue(fl);
      ctx.font = F(600, 10.5); const w = ctx.measureText(v).width + 16; ctx.fillStyle = 'rgba(4,10,14,0.78)'; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 9, w, 18, 9); ctx.fill();
      ctx.strokeStyle = `rgba(${CY},0.35)`; ctx.stroke(); ctx.fillStyle = fl && has(fl.rpm) ? 'rgba(160,235,255,0.95)' : 'rgba(255,255,255,0.45)'; ctx.textAlign = 'center'; ctx.fillText(v, x, y + 4); ctx.textAlign = 'left';
      hits.current.push({ id: `fan${n}`, r: [x - w / 2, y - 9, x + w / 2, y + 9], pin: [0, 0, -1, -1], fan: n }); }
    // Component Focus 2.0: räumlicher Fokusrahmen und großes Live-Instrument
    const fe = selected ? entries.find(e => e.id === selected) : undefined;
    if (fe) {
      const bb = fe.mp!.bbox; let [x0, y0] = map(bb[0], bb[1]); let [x1, y1] = map(bb[2], bb[3]); const pad = 10; x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
      const dx = -16, dy = -11; const pulse = 0.55 + 0.25 * Math.sin(t * 2.2);
      ctx.strokeStyle = `rgba(${CY},0.16)`; ctx.lineWidth = 1; ctx.strokeRect(x0 + dx, y0 + dy, x1 - x0, y1 - y0);         // hintere Ebene
      ctx.beginPath(); for (const [a, b] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { ctx.moveTo(a, b); ctx.lineTo(a + dx, b + dy); } ctx.stroke();
      ctx.strokeStyle = `rgba(${CY},${pulse})`; ctx.lineWidth = 1.5; const k = Math.min(22, (x1 - x0) / 4); ctx.beginPath();
      for (const [a, b, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { ctx.moveTo(a + sx * k, b); ctx.lineTo(a, b); ctx.lineTo(a, b + sy * k); } ctx.stroke();
      ctx.fillStyle = `rgba(${CY},0.85)`; ctx.font = F(600, 10.5); ctx.fillText(`FOKUS · ${fe.p!.label.toUpperCase()}`, x0, y0 - 6);
      // großes Instrument
      const p = fe.p!; const vc = vision.parts[+fe.code]; const col = vc?.measured && vc.color ? `rgb(${vc.color.join(',')})` : 'rgba(170,200,215,0.7)'; const lim = partLimit(p);
      const r = rows(fe.id, p); const IW = wide ? 330 : 300, IH = 194 + r.length * 18;
      // Instrument dort, wo Platz ist: neben dem Bauteil, sonst am gegenüberliegenden Bildrand
      const right = (x0 + x1) / 2 < W / 2; const ix = right ? (W - x1 > IW + 40 ? x1 + 28 : W - IW - 20) : (x0 > IW + 40 ? x0 - 28 - IW : 20); const iy = Math.max(44, Math.min(H - IH - 40, (y0 + y1) / 2 - IH / 2));
      ctx.strokeStyle = `rgba(${CY},0.45)`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(right ? x1 : x0, (y0 + y1) / 2); ctx.lineTo(right ? ix : ix + IW, iy + 30); ctx.stroke();
      panel(ix, iy, IW, IH, col, true);
      ctx.fillStyle = 'rgba(200,230,240,0.8)'; ctx.font = F(600, 11); ctx.fillText(p.label.toUpperCase().slice(0, 36), ix + 16, iy + 20);
      const gx = ix + 70, gy = iy + 96, R = 46, a0 = Math.PI * 0.75, span = Math.PI * 1.5; const kk = lim && p.measured && has(p.temp) ? Math.min(1, p.temp! / lim.limit) : 0;
      ctx.lineCap = 'round'; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.beginPath(); ctx.arc(gx, gy, R, a0, a0 + span); ctx.stroke();
      if (kk > 0) { ctx.strokeStyle = stateColor(kk); ctx.shadowColor = stateColor(kk); ctx.shadowBlur = 8; ctx.beginPath(); ctx.arc(gx, gy, R, a0, a0 + span * kk); ctx.stroke(); ctx.shadowBlur = 0; }
      ctx.lineCap = 'butt'; ctx.textAlign = 'center'; ctx.fillStyle = col; ctx.font = F(700, 26, "'Chakra Petch'"); ctx.fillText(p.measured && has(p.temp) ? num(p.temp, 1) : '–', gx, gy + 6);
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = F(500, 10.5); ctx.fillText(p.measured ? '°C' : p.flag ? 'unbestätigt' : 'kein Sensor', gx, gy + 22); if (lim) ctx.fillText(`Grenze ${lim.limit} °C`, gx, gy + 56); ctx.textAlign = 'left';
      const sx = ix + 136, sw = IW - 152; ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = F(500, 10); ctx.fillText('Verlauf (aufgezeichnet)', sx, iy + 50);
      if (p.measured && hist?.(fe.id)?.length) spark(fe.id, sx, iy + 62, sw, 46, col); else { ctx.fillText(p.measured ? 'entsteht mit den nächsten Messwerten' : 'kein Messwert – kein Verlauf', sx, iy + 80); }
      let yy = iy + 172; ctx.font = F(500, 12);
      for (const [k2, v2] of r) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText(k2, ix + 16, yy); ctx.fillStyle = 'rgba(235,245,250,0.95)'; ctx.textAlign = 'right'; ctx.font = F(600, 13, "'Chakra Petch'"); ctx.fillText(v2, ix + IW - 16, yy); ctx.textAlign = 'left'; ctx.font = F(500, 12); yy += 18; }
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.font = F(500, 10); ctx.fillText(lim ? lim.src : 'Keine Temperaturgrenze hinterlegt', ix + 16, iy + IH - 12);
      hits.current.push({ id: fe.id, r: [ix, iy, ix + IW, iy + IH], pin: [0, 0, -1, -1] });
    }
    void t;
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
      <TwinOrExplode explode={view === 'explode'} xprof={profile} tele={xtele} onSelectX={() => { /* Auswahl in der Explosion: eigene Karte */ }} st={st ?? EMPTY} pkg={pkg} label="Digitaler Zwilling des PC-Gehäuses" vision={vision} zoomKey={`thermal-${view}`} onOverlayClick={onOverlayClick}
        onHoverPart={c => setHov(c ? PART_CODES[c] ?? null : null)} onPart={c => onSelect(c ? PART_CODES[c] && byId.has(PART_CODES[c]) ? PART_CODES[c] : null : null)} overlay={overlay} overlayLive={airflow || scan != null || morph != null || (hud && !!selected)} camera={camera} studio={studio}
        platform={view === 'explode' ? undefined : CASE_PLATFORM[view]} open={view !== 'explode' && open} onFan={onFan} selFan={fan ?? null}
        focus={fan != null ? { key: `fan${fan}`, fan } : selected && CODE_OF[selected] ? { key: selected, part: CODE_OF[selected] } : null} />
    </div>
  );
}

function TwinOrExplode({ explode, xprof, tele, onSelectX, ...p }: { explode: boolean; xprof: string; tele: (g: string) => XTele | null; onSelectX: (g: string | null) => void } & React.ComponentProps<typeof TwinPhoto>) {
  const x = useXAvail(explode ? p.pkg : null);
  const [style, setStyle] = useXStyle('rok1n.xstyle.thermal', xprof === 'blueprint' ? 'blueprint' : xprof === 'cinematic' ? 'cinematic' : 'holo');
  if (explode && x) return <ExplodedView pkg={p.pkg} st={p.st} label="Interaktive Explosionsansicht mit Live-Messwerten je Bauteil" style={style} onStyle={setStyle} tele={tele} onSelect={onSelectX} />;
  if (explode && x == null) return null;
  return explode ? <ExplodeTwin {...p} /> : <TwinPhoto {...p} />;
}
