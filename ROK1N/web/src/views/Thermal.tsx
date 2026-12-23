import { useEffect, useMemo, useRef, useState } from 'react';
import { useSnapshot, store, Ring } from '../lib/store';
import { useThresholds } from '../lib/metrics';
import { useUi } from '../lib/ui';
import { rgba, themeById } from '../lib/themes';
import { effectsLevel, setupCanvas, useFrame } from '../lib/anim';
import { has, num, DASH } from '../lib/format';
import { Hud, Seg } from '../components/Hud';
import type { Snapshot } from '../lib/types';
import { TwinVision, partLimit, stateColor, type Scale } from './TwinVision';
import { HybridHud, HybridAlerts } from './HybridHud';
import { useTwinPkg, useVariants, hasExplode } from '../lib/twinActive';
import { ambient, useAmbient } from '../lib/ambient';
import { api } from '../lib/api';
import type { SensorReading } from '../lib/types';

// Wissenschaftliche Wärmeskala, unabhängig vom Theme: Blau → Cyan → Grün → Gelb → Orange → Rot/Magenta
const STOPS: [number, number[]][] = [[25, [40, 70, 255]], [40, [0, 210, 255]], [55, [60, 255, 170]], [68, [255, 220, 0]], [80, [255, 120, 20]], [92, [255, 30, 70]], [105, [255, 0, 170]]];
export function thermalColor(t: number) {
  if (t <= STOPS[0][0]) return `rgb(${STOPS[0][1].join(',')})`;
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i], [t0, c0] = STOPS[i - 1];
    if (t <= t1) { const k = (t - t0) / (t1 - t0); return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * k)).join(',')})`; }
  }
  return `rgb(${STOPS[STOPS.length - 1][1].join(',')})`;
}
export const loadColor = (l: number) => thermalColor(25 + Math.max(0, Math.min(100, l)) * 0.8);

/* ===================== Bauteile mit Zuordnung, Temperaturverlauf, Instrumente ===================== */
// Verlauf je Bauteil (nur echte Messwerte), gilt für Thermal Vision und Ambient-Inspector gemeinsam
const partHist = new Map<string, Ring>(); let histSeq = -1;
export function partHistory(id: string) { return partHist.get(id); }
/** Erkannte Bauteile inkl. zentral zugeordneter Sensoren; zeichnet den Temperaturverlauf mit. */
export function useTwinParts(wantReadings = false) {
  const s = useSnapshot();
  const amb = useAmbient(); useEffect(() => { if (!ambient.state) void ambient.reload(); }, []);
  const overrides = amb?.settings.twinSensors ?? {};
  const [readings, setReadings] = useState<SensorReading[]>([]);
  const need = Object.keys(overrides).length > 0 || wantReadings;
  useEffect(() => {
    if (!need) return; let alive = true; store.setClientState({ readings: true });
    const load = () => api.get<SensorReading[]>('/api/sensors').then(r => { if (alive) setReadings(r); }).catch(() => { /* nächster Versuch */ });
    load(); const t = setInterval(load, 1500);
    return () => { alive = false; clearInterval(t); store.setClientState({ readings: false }); };
  }, [need]);
  const scene0 = useMemo(() => buildScene(s), [s]);
  const scene = useMemo(() => ({ ...scene0, parts: scene0.parts.map(p => {
    const id = overrides[p.id]; if (!id) return p; const r = readings.find(x => x.id === id);
    const row: [string, string] = ['Sensor (zugeordnet)', r ? `${r.hardware} · ${r.name}` : 'nicht verfügbar'];
    return r && has(r.value) ? { ...p, temp: r.value, measured: true, flag: undefined, rows: [row, ...p.rows] } : { ...p, rows: [row, ...p.rows] };
  }) }), [scene0, readings, JSON.stringify(overrides)]);
  const seq = s?.sequence ?? 0;
  useEffect(() => {
    if (seq === histSeq || !s) return; histSeq = seq; const now = Date.now();
    for (const p of scene.parts) if (p.measured && has(p.temp)) { let r = partHist.get(p.id); if (!r) partHist.set(p.id, r = new Ring(900)); r.push(now, p.temp!); }
  }, [seq, scene]);
  return { s, scene, readings, overrides };
}

/** Rundinstrument: Wert relativ zur Bauteilgrenze (240°-Bogen, Farbe nach Zustand). */
export function TempGauge({ value, limit, label, size = 96 }: { value?: number; limit?: number; label: string; size?: number }) {
  const ok = has(value); const lim = limit ?? 100; const k = ok ? Math.max(0, Math.min(1, value! / lim)) : 0;
  const R = size / 2 - 7, cx = size / 2, cy = size / 2 + 4, a0 = Math.PI * 5 / 6, span = Math.PI * 4 / 3;
  const pt = (a: number) => [cx + R * Math.cos(a), cy + R * Math.sin(a)];
  const arc = (from: number, to: number) => { const [x0, y0] = pt(from), [x1, y1] = pt(to); return `M${x0},${y0} A${R},${R} 0 ${to - from > Math.PI ? 1 : 0} 1 ${x1},${y1}`; };
  const col = ok ? stateColor(k) : 'var(--dim)';
  return (
    <svg className="tv-gauge" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${ok ? `${num(value, 1)} °C` : 'nicht gemessen'}`}>
      <path d={arc(a0, a0 + span)} stroke="rgba(255,255,255,0.09)" strokeWidth="6" fill="none" strokeLinecap="round" />
      {limit && <path d={arc(a0 + span * 0.8, a0 + span)} stroke="rgba(255,90,90,0.22)" strokeWidth="6" fill="none" />}
      {ok && k > 0.005 && <path d={arc(a0, a0 + span * k)} stroke={col} strokeWidth="6" fill="none" strokeLinecap="round" style={{ filter: `drop-shadow(0 0 4px ${col})`, transition: 'd .6s ease' }} />}
      <text x={cx} y={cy + 1} textAnchor="middle" className="tv-gv">{ok ? num(value, 0) : '–'}<tspan className="tv-gu">{ok ? '°C' : ''}</tspan></text>
      <text x={cx} y={cy + 17} textAnchor="middle" className="tv-gl">{label}</text>
    </svg>
  );
}

/** Kompakter Temperaturverlauf (nur aufgezeichnete Messwerte, keine Glättung über Lücken). */
export function TempSpark({ id, limit, height = 56 }: { id: string; limit?: number; height?: number }) {
  const r = partHist.get(id);
  if (!r || r.size < 2) return <div className="tv-spark empty dim small">Verlauf entsteht, sobald Messwerte eintreffen.</div>;
  const pts: { t: number; v: number }[] = []; for (let i = 0; i < r.size; i++) pts.push(r.at(i));
  const W = 260, H = height, t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;
  let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v)); if (hi - lo < 4) { const m = (hi + lo) / 2; lo = m - 2; hi = m + 2; }
  const X = (t: number) => (t - t0) / Math.max(1, t1 - t0) * W, Y = (v: number) => H - 4 - (v - lo) / (hi - lo) * (H - 10);
  // Lücken (> 5 s ohne Messwert) unterbrechen die Linie
  let d = ''; pts.forEach((p, i) => { d += `${i && p.t - pts[i - 1].t < 5000 ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`; });
  const last = pts[pts.length - 1].v; const col = thermalColor(last); const st = r.stats();
  const since = new Date(t0).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="tv-spark">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Temperaturverlauf seit ${since}`}>
        <defs><linearGradient id={`sg-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={col} stopOpacity="0.28" /><stop offset="1" stopColor={col} stopOpacity="0" /></linearGradient></defs>
        {limit && limit <= hi + 2 && <line x1="0" x2={W} y1={Y(limit)} y2={Y(limit)} stroke="rgba(255,80,80,0.5)" strokeDasharray="3 3" />}
        <path d={`${d}L${X(t1).toFixed(1)},${H}L0,${H}Z`} fill={`url(#sg-${id})`} stroke="none" />
        <path d={d} fill="none" stroke={col} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="tv-spark-ft dim small"><span>seit {since}</span>{st && <span className="num">min {num(st.min, 1)} · Ø {num(st.avg, 1)} · max {num(st.max, 1)} °C</span>}</div>
    </div>
  );
}

/* ===================== Isometrische Szene ===================== */
type V3 = [number, number, number];
export type Mode = 'hw' | 'temp' | 'load';
interface Fan { c: V3; r: number; axis: 'x' | 'y' | 'z'; rpm?: number; label: string }
interface Part {
  id: string; label: string; kind: 'case' | 'board' | 'cpu' | 'cooler' | 'radiator' | 'ram' | 'gpu' | 'nvme' | 'chipset' | 'vrm' | 'psu';
  p: V3; s: V3; temp?: number; load?: number; measured: boolean; flag?: string; explode: number;
  rows: [string, string][]; metrics?: string[];
}

const C = { W: 230, D: 470, H: 480 };              // Gehäuse: Breite (x), Tiefe (y), Höhe (z)
const BX = 8;                                        // Mainboard-Ebene (x)

/** Szene aus der erkannten Hardware aufbauen – nichts Erfundenes: fehlt ein Sensor, bleibt das Bauteil neutral. */
export function buildScene(s: Snapshot | undefined) {
  const parts: Part[] = []; const fans: Fan[] = [];
  const b = s?.board, g = s?.gpus[0], c = s?.cpu, m = s?.memory;
  const trusted = (v?: { value?: number; flag?: string }) => (v && !v.flag && has(v.value) ? v.value : undefined);
  const find = (re: RegExp) => b?.temps.find(t => re.test(t.name));
  const sys = find(/system|motherboard|mainboard/i);
  const pch = find(/PCH|chipset|FCH/i);
  const vrm = b?.vrmTemps.filter(v => !v.flag && has(v.value)) ?? [];
  const pump = b?.fans.find(f => f.kind === 'pump');
  const cpuFan = b?.fans.find(f => /cpu/i.test(f.name) && f.kind !== 'pump');
  const caseFans = b?.fans.filter(f => f.kind !== 'pump' && f !== cpuFan) ?? [];

  parts.push({ id: 'board', label: 'Mainboard', kind: 'board', p: [BX, 60, 110], s: [4, 330, 340], temp: trusted(sys), measured: has(trusted(sys)), explode: 0,
    rows: [['Modell', b?.model ?? DASH], ['Mainboard', has(trusted(sys)) ? `${num(trusted(sys), 1)} °C` : 'nicht gemessen'], ...(b?.temps ?? []).map(t => [t.name, `${num(t.value, 1)} °C${t.flag ? ' · unbestätigt' : ''}`] as [string, string])] });
  parts.push({ id: 'vrm', label: 'Spannungswandler', kind: 'vrm', p: [BX + 4, 95, 360], s: [14, 20, 75], temp: vrm.length ? Math.max(...vrm.map(v => v.value!)) : undefined, measured: vrm.length > 0, explode: 0.3,
    rows: vrm.length ? vrm.map(v => [v.name, `${num(v.value, 1)} °C`]) : [['Temperatur', 'nicht gemessen']] });
  parts.push({ id: 'cpu', label: 'CPU', kind: 'cpu', p: [BX + 4, 125, 345], s: [6, 60, 60], temp: c?.packageTemp, load: c?.load, measured: has(c?.packageTemp), explode: 0.6, metrics: ['cpu.temp', 'cpu.load'],
    rows: [['Modell', c?.name ?? DASH], ['Temperatur', has(c?.packageTemp) ? `${num(c!.packageTemp, 1)} °C` : 'nicht gemessen'], ['Auslastung', has(c?.load) ? `${num(c!.load)} %` : DASH], ['Leistung', has(c?.power) ? `${num(c!.power, 1)} W` : DASH]] });
  if (pump) {
    parts.push({ id: 'cooler', label: 'AIO-Pumpe', kind: 'cooler', p: [BX + 10, 128, 348], s: [34, 54, 54], measured: false, explode: 1.1, temp: undefined,
      rows: [['Pumpe', has(pump.rpm) ? `${num(pump.rpm)} U/min` : DASH], ['Temperatur', 'kein Sensor']] });
    parts.push({ id: 'radiator', label: 'Radiator (oben)', kind: 'radiator', p: [60, 110, C.H - 36], s: [120, 250, 26], measured: false, explode: 0.8,
      rows: [['Lüfter', cpuFan && has(cpuFan.rpm) ? `${num(cpuFan.rpm)} U/min` : DASH], ['Temperatur', 'kein Sensor']] });
    if (cpuFan) for (const yy of [170, 290]) fans.push({ c: [120, yy, C.H - 40], r: 50, axis: 'z', rpm: cpuFan.rpm, label: cpuFan.name });
  } else {
    parts.push({ id: 'cooler', label: 'CPU-Kühler', kind: 'cooler', p: [BX + 10, 115, 335], s: [120, 85, 85], measured: false, explode: 1.1,
      rows: [['Lüfter', cpuFan && has(cpuFan.rpm) ? `${num(cpuFan.rpm)} U/min` : DASH], ['Temperatur', 'kein Sensor']] });
    if (cpuFan) fans.push({ c: [70, 202, 377], r: 38, axis: 'y', rpm: cpuFan.rpm, label: cpuFan.name });
  }
  const mods = m?.modules.length ? m.modules : [{ slot: 'RAM', temp: m?.temp }];
  const ramFlag = s?.sensorFlags.some(f => f.key === 'ram:temp');
  mods.slice(0, 4).forEach((md, i) => parts.push({ id: `ram${i}`, label: `RAM ${md.slot}`, kind: 'ram', p: [BX + 4, 215 + i * 16, 300], s: [34, 6, 130], temp: ramFlag ? undefined : md.temp ?? m?.temp, load: m?.load,
    measured: !ramFlag && has(md.temp ?? m?.temp), flag: ramFlag ? 'statisch' : undefined, explode: 0.9, metrics: ['ram.load'],
    rows: [['Steckplatz', md.slot], ['Temperatur', has(md.temp ?? m?.temp) ? `${num(md.temp ?? m?.temp, 1)} °C` : 'nicht gemessen'], ['Belegung', has(m?.load) ? `${num(m!.load)} %` : DASH]] }));
  const nvmes = (s?.storage ?? []).filter(d => /nvme/i.test(`${d.kind} ${d.model}`));
  nvmes.slice(0, 2).forEach((d, i) => parts.push({ id: `nvme${i}`, label: `NVMe ${d.volumes.join(' ')}`, kind: 'nvme', p: [BX + 4, 130 + i * 0, 285 - i * 110], s: [4, 80, 22], temp: d.temp, load: d.activity, measured: has(d.temp), explode: 0.7,
    rows: [['Modell', d.model ?? DASH], ['Temperatur', has(d.temp) ? `${num(d.temp, 1)} °C` : 'nicht gemessen'], ['Grenzen', has(d.warnTempLimit) ? `${num(d.warnTempLimit)} / ${num(d.criticalTempLimit)} °C (laut Laufwerk)` : DASH], ['Aktivität', has(d.activity) ? `${num(d.activity)} %` : DASH]] }));
  parts.push({ id: 'chipset', label: 'Chipsatz', kind: 'chipset', p: [BX + 4, 300, 150], s: [8, 40, 40], temp: trusted(pch), measured: has(trusted(pch)), explode: 0.4,
    rows: [['Temperatur', has(trusted(pch)) ? `${num(trusted(pch), 1)} °C` : 'nicht gemessen']] });
  if (g) {
    parts.push({ id: 'gpu', label: g.name ?? 'Grafikkarte', kind: 'gpu', p: [BX + 6, 40, 205], s: [130, 300, 46], temp: g.temp, load: g.load, measured: has(g.temp), explode: 1.6, metrics: ['gpu.temp', 'gpu.hotspot', 'gpu.load'],
      rows: [['Kern', has(g.temp) ? `${num(g.temp, 1)} °C` : 'nicht gemessen'], ['Hotspot', has(g.hotspotTemp) ? `${num(g.hotspotTemp, 1)} °C` : DASH], ['Grafikspeicher', has(g.memoryTemp) ? `${num(g.memoryTemp, 1)} °C` : DASH],
        ['Auslastung', has(g.load) ? `${num(g.load)} %` : DASH], ['Leistung', has(g.power) ? `${num(g.power)} W` : DASH], ['PCIe', g.pcie?.generation ? `Gen${g.pcie.generation} x${g.pcie.width}` : DASH]] });
    const nf = Math.min(3, Math.max(2, g.fans.length || 2));
    for (let i = 0; i < nf; i++) fans.push({ c: [BX + 6 + 70, 40 + (300 / nf) * (i + 0.5), 205], r: Math.min(52, 300 / nf / 2 - 6), axis: 'z', rpm: g.fans[i]?.rpm, label: `GPU-Lüfter ${i + 1}` });
  }
  parts.push({ id: 'psu', label: 'Netzteil', kind: 'psu', p: [30, 30, 10], s: [150, 170, 86], measured: false, explode: 0.2, rows: [['Temperatur', 'kein Sensor – nicht gemessen']] });
  // Gehäuselüfter (AirForce GT1): zuerst zwei seitlich an der rechten Wand (Ansaugen), danach hinten (Abluft)
  caseFans.forEach((f, i) => {
    if (i < 2) fans.push({ c: [C.W - 18, C.D - 100, 300 - i * 125], r: 56, axis: 'x', rpm: f.rpm, label: f.name });
    else if (i === 2) fans.push({ c: [C.W / 2, 18, 390], r: 52, axis: 'y', rpm: f.rpm, label: f.name });
  });
  return { parts, fans, hasCaseFans: caseFans.length > 0 || !!cpuFan,
    twinFans: { front: caseFans.slice(0, 2).map(f => ({ rpm: f.rpm, label: f.name })), rear: caseFans.slice(2, 3).map(f => ({ rpm: f.rpm, label: f.name })), top: pump && cpuFan ? [0, 1].map(() => ({ rpm: cpuFan.rpm, label: cpuFan.name })) : [] } };
}

function hull(pts: [number, number][]) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function inPoly(x: number, y: number, poly: [number, number][]) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

/** Farbe (Hex aus dem Theme oder rgb(...) aus der Wärmeskala) mit Deckkraft. */
function withA(col: string, a: number) {
  if (col.startsWith('#')) return rgba(col, a);
  const m = col.match(/\d+(\.\d+)?/g); return m ? `rgba(${m[0]},${m[1]},${m[2]},${a})` : col;
}
/** Farbe aufhellen/abdunkeln (Faktor > 1 heller). */
function shade(col: string, f: number) {
  let r: number, g: number, b: number;
  if (col.startsWith('#')) { const n = parseInt(col.slice(1), 16); r = (n >> 16) & 255; g = (n >> 8) & 255; b = n & 255; }
  else { const m = col.match(/\d+/g)!; r = +m[0]; g = +m[1]; b = +m[2]; }
  const c = (v: number) => Math.round(Math.max(0, Math.min(255, f >= 1 ? v + (255 - v) * (f - 1) : v * f)));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}

const YAW0 = Math.PI / 4, YAW_MIN = Math.PI * 0.14, YAW_MAX = Math.PI * 0.36;

/**
 * Röntgenblick ins Gehäuse (isometrisch, Leinwand, mit der Maus drehbar). Farben nur aus echten Messwerten; nicht gemessene
 * Bauteile bleiben neutral bzw. schraffiert – auch das Leuchten sitzt nur auf gemessenen Bauteilen und breitet sich nicht aus.
 * Der Luftstrom ist eine schematische Darstellung, keine Strömungssimulation.
 */
export function XrayScene({ mode, labels, airflow, explode, selected, onSelect }: { mode: Mode; labels: boolean; airflow: boolean; explode: boolean; selected: string | null; onSelect: (id: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = themeById(useUi().theme);
  const st = useRef({
    ex: 0, t: 0, yaw: YAW0, yawT: YAW0, drag: null as null | { x: number; yaw: number; moved: boolean },
    rot: new Map<string, number>(), particles: [] as { t: number; path: number; sp: number }[],
    hits: [] as { id: string; poly: [number, number][] }[], hover: null as string | null,
  });

  useFrame((_, dt) => {
    const cv = ref.current; if (!cv || !cv.clientWidth) return;
    const fx = effectsLevel();
    const { ctx, w, h } = setupCanvas(cv, fx === 2 ? 2 : 1);
    ctx.clearRect(0, 0, w, h);
    const k = st.current;
    k.t += dt;
    k.ex += ((explode ? 1 : 0) - k.ex) * Math.min(1, dt * 4);
    k.yaw += (k.yawT - k.yaw) * Math.min(1, dt * 8);
    const { parts, fans } = buildScene(store.snapshot);
    const T = theme.c;

    // ---------- Projektion (drehbar um die Hochachse) ----------
    const projRaw = (v: V3, yaw: number): [number, number] => {
      const ca = Math.cos(yaw), sa = Math.sin(yaw);
      return [(v[1] * ca - v[0] * sa) * 1.2247, (v[0] * ca + v[1] * sa) * 0.7071 - v[2]];
    };
    const corners: V3[] = [[0, 0, 0], [C.W, 0, 0], [0, C.D, 0], [C.W, C.D, 0], [0, 0, C.H], [C.W, C.D, C.H], [C.W, 0, C.H], [0, C.D, C.H]];
    // Maßstab über den ganzen Drehbereich, damit beim Drehen nichts springt; Platz für Boden und Beschriftung
    let sc = Infinity;
    for (const yw of [YAW_MIN, YAW0, YAW_MAX]) {
      const pr = corners.map(c => projRaw(c, yw));
      const bw = Math.max(...pr.map(p => p[0])) - Math.min(...pr.map(p => p[0])), bh = Math.max(...pr.map(p => p[1])) - Math.min(...pr.map(p => p[1]));
      sc = Math.min(sc, (w - 40) / bw, (h - 50) / (bh + 40));
    }
    const prc = corners.map(c => projRaw(c, k.yaw));
    const minX = Math.min(...prc.map(p => p[0])), maxX = Math.max(...prc.map(p => p[0])), minY = Math.min(...prc.map(p => p[1])), maxY = Math.max(...prc.map(p => p[1]));
    const ox = w / 2 - (minX + maxX) / 2 * sc, oy = h / 2 - (minY + maxY) / 2 * sc - 6;
    const P = (v: V3): [number, number] => { const [x, y] = projRaw(v, k.yaw); return [ox + x * sc, oy + y * sc]; };
    const depth = (v: V3) => v[0] * Math.cos(k.yaw) + v[1] * Math.sin(k.yaw) + v[2] * 0.9;
    const poly = (pts: [number, number][]) => { ctx.beginPath(); pts.forEach(([px, py], j) => (j ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.closePath(); };
    const quad = (pts: V3[]) => poly(pts.map(P));
    const line = (a: V3, b: V3) => { const p1 = P(a), p2 = P(b); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); };

    // ---------- Bühne: Bodenraster, Schatten, Vignette ----------
    {
      const [cx, cy] = P([C.W / 2, C.D / 2, 0]);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, sc * 420);
      g.addColorStop(0, withA(T.a1, 0.10)); g.addColorStop(0.45, withA(T.a2, 0.035)); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.lineWidth = 1;
      for (let i = -5; i <= 5 + Math.ceil(C.D / 60); i++) {
        const yy = i * 60, a = Math.max(0, 0.13 - Math.abs(yy - C.D / 2) / 2600);
        ctx.strokeStyle = withA(T.a1, a); ctx.beginPath(); line([-260, yy, 0], [C.W + 260, yy, 0]); ctx.stroke();
      }
      for (let i = -5; i <= 5 + Math.ceil(C.W / 60); i++) {
        const xx = i * 60, a = Math.max(0, 0.13 - Math.abs(xx - C.W / 2) / 2600);
        ctx.strokeStyle = withA(T.a1, a); ctx.beginPath(); line([xx, -260, 0], [xx, C.D + 260, 0]); ctx.stroke();
      }
      // weicher Kontaktschatten
      quad([[-14, -14, 0], [C.W + 14, -14, 0], [C.W + 14, C.D + 14, 0], [-14, C.D + 14, 0]]);
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fill();
    }

    // ---------- Gehäuse hinten (Rückwand, Boden, Heck) ----------
    const back = ctx.createLinearGradient(...P([0, 0, C.H]), ...P([0, C.D, 0]));
    back.addColorStop(0, withA(T.line, 0.9)); back.addColorStop(1, withA(T.line, 0.35));
    quad([[0, 0, 0], [0, C.D, 0], [0, C.D, C.H], [0, 0, C.H]]); ctx.fillStyle = back; ctx.fill();
    quad([[0, 0, 0], [C.W, 0, 0], [C.W, C.D, 0], [0, C.D, 0]]); ctx.fillStyle = withA(T.line, 0.5); ctx.fill();
    quad([[0, 0, 0], [C.W, 0, 0], [C.W, 0, C.H], [0, 0, C.H]]); ctx.fillStyle = withA(T.line, 0.35); ctx.fill();
    // Heckblende: Lüftungsschlitze + Slotblenden
    ctx.strokeStyle = withA(T.dim, 0.18); ctx.beginPath();
    for (let i = 0; i < 7; i++) line([30, 0, 200 + i * 14], [150, 0, 200 + i * 14]);
    ctx.stroke();
    // Netzteil-Abdeckung (Shroud)
    quad([[0, 0, 100], [C.W, 0, 100], [C.W, C.D, 100], [0, C.D, 100]]); ctx.fillStyle = withA(T.line, 0.35); ctx.fill();
    ctx.strokeStyle = withA(T.dim, 0.22); ctx.beginPath(); line([0, 0, 100], [C.W, 0, 100]); line([C.W, 0, 100], [C.W, C.D, 100]); line([C.W, C.D, 100], [0, C.D, 100]); ctx.stroke();

    // Scan-Ebene (nur Thermisch, nur volle Effekte): rein optisch, färbt nichts ein
    if (mode === 'temp' && fx === 2) {
      const z = ((k.t * 0.22) % 1) * C.H;
      quad([[0, 0, z], [C.W, 0, z], [C.W, C.D, z], [0, C.D, z]]);
      ctx.fillStyle = withA(T.a1, 0.025); ctx.fill(); ctx.strokeStyle = withA(T.a1, 0.22); ctx.lineWidth = 1; ctx.stroke();
    }

    // ---------- Bauteile ----------
    const exOff = (pt: Part) => k.ex * pt.explode * 70;
    const colorOf = (pt: Part) => {
      if (mode === 'temp') return pt.measured && has(pt.temp) ? thermalColor(pt.temp) : null;
      if (mode === 'load') return has(pt.load) ? loadColor(pt.load) : null;
      return pt.kind === 'gpu' ? T.a3 : pt.kind === 'ram' ? T.a2 : pt.kind === 'psu' ? T.dim : T.a1;
    };
    const order = [...parts].sort((a, b) => depth([a.p[0] + a.s[0] / 2, a.p[1] + a.s[1] / 2, a.p[2]]) - depth([b.p[0] + b.s[0] / 2, b.p[1] + b.s[1] / 2, b.p[2]]));
    k.hits = [];
    const anchors: { pt: Part; at: [number, number]; col: string | null }[] = [];
    const dimOthers = selected && selected !== 'board';
    for (const pt of order) {
      const dx = exOff(pt);
      const [x, y, z] = [pt.p[0] + dx, pt.p[1], pt.p[2]], [sx, sy, sz] = pt.s;
      const V = (a: number, b: number, c: number): V3 => [x + a * sx, y + b * sy, z + c * sz];
      const v = (a: number, b: number, c: number) => P(V(a, b, c));
      const col = colorOf(pt);
      const sel = selected === pt.id, hov = k.hover === pt.id;
      ctx.globalAlpha = dimOthers && !sel ? 0.32 : 1;
      const faces: { f: [number, number][]; lit: number }[] = [
        { f: [v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)], lit: 0.78 },  // +x (Glasseite)
        { f: [v(0, 1, 0), v(1, 1, 0), v(1, 1, 1), v(0, 1, 1)], lit: 0.55 },  // +y (vorne)
        { f: [v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)], lit: 1.0 },   // oben
      ];
      const base = pt.kind === 'board' ? (mode === 'hw' ? 0.22 : 0.12) : mode === 'hw' ? 0.16 : 0.62;
      faces.forEach(({ f, lit }, i) => {
        poly(f);
        if (col) {
          const g = ctx.createLinearGradient(f[0][0], f[0][1], f[2][0], f[2][1]);
          g.addColorStop(0, withA(shade(col, lit * 1.05), base * (0.75 + lit * 0.4)));
          g.addColorStop(1, withA(shade(col, lit * 0.7), base * 0.7));
          ctx.fillStyle = g; ctx.fill();
        } else {
          ctx.fillStyle = withA(T.line, 0.5 * lit); ctx.fill();
          if (mode !== 'hw') {
            // nicht gemessen: neutral schraffiert
            ctx.save(); poly(f); ctx.clip(); ctx.strokeStyle = withA(T.dim, 0.22); ctx.lineWidth = 1; ctx.beginPath();
            const xs = f.map(p => p[0]), ys = f.map(p => p[1]);
            for (let d = Math.min(...xs) - 200; d < Math.max(...xs) + 200; d += 7) { ctx.moveTo(d, Math.min(...ys)); ctx.lineTo(d + (Math.max(...ys) - Math.min(...ys)), Math.max(...ys)); }
            ctx.stroke(); ctx.restore();
          }
        }
        if (i === 2 && col && pt.kind !== 'board') {
          // Glanzkante oben
          const g2 = ctx.createLinearGradient(f[0][0], f[0][1], f[1][0], f[1][1]);
          g2.addColorStop(0, 'rgba(255,255,255,0.10)'); g2.addColorStop(1, 'rgba(255,255,255,0)');
          poly(f); ctx.fillStyle = g2; ctx.fill();
        }
      });
      // Kanten mit Leuchten – nur gemessene (bzw. im Hardware-Modus alle) Bauteile leuchten
      const edge = col ?? T.a1;
      const glow = fx > 0 && col && pt.kind !== 'board' && (mode !== 'hw' || sel || hov);
      ctx.save();
      if (glow) { ctx.shadowColor = withA(edge, 0.9); ctx.shadowBlur = (sel ? 18 : 10) * (fx === 2 ? 1 : 0.6) * (sel ? 1 + 0.25 * Math.sin(k.t * 5) : 1); }
      ctx.strokeStyle = sel ? T.ink : withA(edge, hov ? 1 : col ? 0.85 : 0.32); ctx.lineWidth = sel ? 2 : hov ? 1.5 : 1;
      for (const { f } of faces) { poly(f); ctx.stroke(); }
      ctx.restore();

      // ---------- Details je Bauteil (schematisch) ----------
      ctx.lineWidth = 1;
      const detail = withA(col ?? T.a1, col ? 0.5 : 0.22);
      ctx.strokeStyle = detail; ctx.beginPath();
      if (pt.kind === 'board') {
        ctx.strokeStyle = withA(T.a1, 0.14);
        for (let i = 0; i < 11; i++) { const yy = 0.12 + i * 0.06; line(V(1, yy, 0.74), V(1, yy, 0.56)); line(V(1, yy, 0.56), V(1, yy + 0.22, 0.43)); line(V(1, yy + 0.22, 0.43), V(1, yy + 0.22, 0.30)); }
        // PCIe-Steckplätze, Sockel
        for (const zz of [0.33, 0.2, 0.08]) line(V(1, 0.08, zz), V(1, 0.78, zz));
        ctx.stroke(); ctx.beginPath(); ctx.strokeStyle = withA(T.a1, 0.25);
        quad([V(1, 0.19, 0.69), V(1, 0.4, 0.69), V(1, 0.4, 0.9), V(1, 0.19, 0.9)]);
      } else if (pt.kind === 'ram') {
        for (let i = 1; i < 7; i++) line(V(0.1, 1, i / 7), V(0.9, 1, i / 7));
        ctx.stroke();
        // Lichtleiste oben (nur Hardware-Ansicht – kein Messwert)
        if (mode === 'hw') { const hue = (k.t * 40 + pt.p[1]) % 360; quad([V(0, 0, 1), V(1, 0, 1), V(1, 1, 1), V(0, 1, 1)]); ctx.fillStyle = `hsla(${hue},90%,60%,${fx ? 0.55 : 0.3})`; ctx.fill(); }
        ctx.beginPath();
      } else if (pt.kind === 'gpu') {
        // Kühlrippen auf der Glasseite, Lichtkante, Backplate-Linie
        for (let i = 1; i < 26; i++) line(V(1, i / 26, 0.18), V(1, i / 26, 0.82));
        ctx.stroke(); ctx.beginPath(); ctx.strokeStyle = withA(col ?? T.a3, 0.9); ctx.lineWidth = 2;
        line(V(1, 0.04, 0.92), V(1, 0.55, 0.92)); ctx.stroke(); ctx.lineWidth = 1; ctx.beginPath(); ctx.strokeStyle = detail;
        line(V(0, 0, 1.0), V(0, 1, 1.0));
      } else if (pt.kind === 'radiator') {
        for (let i = 1; i < 40; i++) line(V(0.05, i / 40, 1), V(0.95, i / 40, 1));
      } else if (pt.kind === 'vrm' || pt.kind === 'chipset') {
        for (let i = 1; i < 6; i++) line(V(i / 6, 0.05, 1), V(i / 6, 0.95, 1));
      } else if (pt.kind === 'psu') {
        for (let i = 1; i < 12; i++) line(V(1, 0.15 + i * 0.05, 0.25), V(1, 0.15 + i * 0.05, 0.75));
      } else if (pt.kind === 'nvme') {
        line(V(1, 0.1, 0.5), V(1, 0.9, 0.5));
      } else if (pt.kind === 'cooler') {
        // Pumpenkopf / Kühler: Ring auf der Glasseite
        const [cx, cy] = v(1, 0.5, 0.5); const r = Math.abs(v(1, 1, 0.5)[0] - v(1, 0, 0.5)[0]) * 0.32 + 4;
        ctx.stroke(); ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.9, 0, 0, Math.PI * 2);
        ctx.strokeStyle = withA(T.a1, 0.55); ctx.lineWidth = 1.5;
        if (fx === 2) { ctx.save(); ctx.shadowColor = T.a1; ctx.shadowBlur = 8; ctx.stroke(); ctx.restore(); } else ctx.stroke();
        ctx.beginPath(); ctx.lineWidth = 1;
      }
      ctx.stroke();
      ctx.globalAlpha = 1;

      const hp = hull([v(0, 0, 0), v(1, 0, 0), v(0, 1, 0), v(1, 1, 0), v(0, 0, 1), v(1, 0, 1), v(0, 1, 1), v(1, 1, 1)]);
      if (pt.kind !== 'board') { k.hits.push({ id: pt.id, poly: hp }); anchors.push({ pt, at: v(1, 0.5, 1), col }); }
    }
    k.hits.unshift({ id: 'board', poly: hull(parts.filter(p => p.kind === 'board').flatMap(pt => [P(pt.p), P([pt.p[0] + pt.s[0], pt.p[1] + pt.s[1], pt.p[2] + pt.s[2]]), P([pt.p[0], pt.p[1] + pt.s[1], pt.p[2]]), P([pt.p[0], pt.p[1], pt.p[2] + pt.s[2]])])) });

    // ---------- Lüfter (Drehzahl echt, stark verlangsamt dargestellt) ----------
    for (const f of fans) {
      const key = f.label + f.c.join();
      const spinning = has(f.rpm) && f.rpm > 1;
      const rot = (k.rot.get(key) ?? 0) + (spinning && fx > 0 ? dt * f.rpm! * 0.012 : 0);
      k.rot.set(key, rot);
      const off = f.label.startsWith('GPU') ? k.ex * 1.6 * 70 : 0;
      const at = (a: number, r: number): V3 => f.axis === 'z' ? [f.c[0] + off + Math.cos(a) * r, f.c[1] + Math.sin(a) * r, f.c[2]] : f.axis === 'y' ? [f.c[0] + Math.cos(a) * r, f.c[1], f.c[2] + Math.sin(a) * r] : [f.c[0], f.c[1] + Math.cos(a) * r, f.c[2] + Math.sin(a) * r];
      const ring = (r: number) => { ctx.beginPath(); for (let i = 0; i <= 48; i++) { const [px, py] = P(at((i / 48) * Math.PI * 2, r)); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); } ctx.closePath(); };
      // Rahmen (quadratisch)
      ctx.strokeStyle = withA(T.dim, 0.25); ctx.lineWidth = 1; ctx.beginPath();
      const sq = [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4].map(a => P(at(a, f.r * 1.36)));
      poly(sq); ctx.stroke();
      // Bewegungsunschärfe: je schneller, desto mehr Scheibe
      if (spinning) { ring(f.r * 0.95); ctx.fillStyle = withA(T.a1, Math.min(0.16, f.rpm! / 20000)); ctx.fill(); }
      // Flügel als gefüllte, gebogene Blätter
      for (let bl = 0; bl < 7; bl++) {
        const a = rot + (bl / 7) * Math.PI * 2;
        ctx.beginPath();
        const p0 = P(at(a, f.r * 0.22)), p1 = P(at(a + 0.55, f.r * 0.92)), p2 = P(at(a + 0.95, f.r * 0.92)), p3 = P(at(a + 0.32, f.r * 0.22));
        const m1 = P(at(a + 0.12, f.r * 0.6)), m2 = P(at(a + 0.75, f.r * 0.62));
        ctx.moveTo(p0[0], p0[1]); ctx.quadraticCurveTo(m1[0], m1[1], p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.quadraticCurveTo(m2[0], m2[1], p3[0], p3[1]); ctx.closePath();
        ctx.fillStyle = withA(T.a1, spinning ? 0.16 : 0.06); ctx.fill();
        ctx.strokeStyle = withA(T.a1, spinning ? 0.45 : 0.15); ctx.stroke();
      }
      ring(f.r); ctx.strokeStyle = withA(T.a1, spinning ? 0.6 : 0.2); ctx.lineWidth = 1.2;
      if (spinning && fx === 2) { ctx.save(); ctx.shadowColor = T.a1; ctx.shadowBlur = 6; ctx.stroke(); ctx.restore(); } else ctx.stroke();
      ring(f.r * 0.2); ctx.fillStyle = withA(T.a1, spinning ? 0.22 : 0.08); ctx.fill(); ctx.strokeStyle = withA(T.a1, 0.5); ctx.stroke();
    }

    // ---------- Luftstrom (schematisch): Leuchtspuren, kühl → warm ----------
    if (airflow && fx > 0) {
      const caseRpm = fans.filter(f => !f.label.startsWith('GPU')).map(f => f.rpm ?? 0);
      const speed = caseRpm.length ? Math.max(0.05, caseRpm.reduce((a, b) => a + b, 0) / caseRpm.length / 6000) : 0.05;
      const paths: V3[][] = [
        [[C.W / 2, C.D + 40, 150], [C.W / 2, C.D - 80, 170], [C.W / 2, 220, 300], [C.W / 2, 40, 400], [C.W / 2, -50, 410]],
        [[C.W / 2 + 20, C.D + 40, 260], [C.W / 2 + 20, C.D - 80, 290], [C.W / 2 + 20, 250, 400], [C.W / 2 + 20, 200, C.H - 10], [C.W / 2 + 20, 200, C.H + 60]],
        [[C.W / 2 - 20, C.D + 40, 360], [C.W / 2 - 20, C.D - 100, 380], [C.W / 2 - 20, 150, 430], [C.W / 2 - 20, 20, 430], [C.W / 2 - 20, -50, 430]],
      ];
      const pos = (path: V3[], t: number): V3 => {
        const segs = path.length - 1, f = Math.max(0, Math.min(0.9999, t)) * segs, i = Math.floor(f), u = f - i, a = path[i], b2 = path[i + 1];
        return [a[0] + (b2[0] - a[0]) * u, a[1] + (b2[1] - a[1]) * u, a[2] + (b2[2] - a[2]) * u];
      };
      const n = fx === 2 ? 72 : 36;
      while (k.particles.length < n) k.particles.push({ t: Math.random(), path: k.particles.length % paths.length, sp: 0.6 + Math.random() * 0.8 });
      k.particles.length = n;
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      for (const q of k.particles) {
        q.t = (q.t + dt * speed * q.sp * 0.6) % 1;
        const path = paths[q.path];
        const [ax, ay] = P(pos(path, q.t - 0.035)), [bx, by] = P(pos(path, q.t));
        const g = ctx.createLinearGradient(ax, ay, bx, by);
        const c = q.t > 0.55 ? T.hot : T.a1, a = Math.sin(q.t * Math.PI) * 0.7;
        g.addColorStop(0, withA(c, 0)); g.addColorStop(1, withA(c, a));
        ctx.strokeStyle = g; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      }
      ctx.restore();
      const [tx, ty] = P([C.W, C.D, 0]);
      ctx.font = "12px 'Saira Semi Condensed', sans-serif"; ctx.fillStyle = T.dim; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
      ctx.fillText('Luftstrom schematisch – keine Simulation', Math.min(w - 8, tx), Math.min(h - 16, ty + 10));
    }

    // ---------- Gehäuse vorne: Glasseite mit Spiegelung, Kanten mit Lichtleiste ----------
    {
      const gl = [P([C.W, 0, 0]), P([C.W, C.D, 0]), P([C.W, C.D, C.H]), P([C.W, 0, C.H])];
      const g = ctx.createLinearGradient(gl[3][0], gl[3][1], gl[1][0], gl[1][1]);
      g.addColorStop(0, 'rgba(255,255,255,0.05)'); g.addColorStop(0.35, 'rgba(255,255,255,0.0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.035)'); g.addColorStop(0.56, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,0.02)');
      poly(gl); ctx.fillStyle = g; ctx.fill();
      // Front-Mesh (Punktraster)
      if (fx === 2) {
        ctx.fillStyle = withA(T.dim, 0.18);
        for (let zz = 120; zz < C.H - 20; zz += 16) for (let xx = 18; xx < C.W - 10; xx += 16) { const [px, py] = P([xx, C.D, zz]); ctx.fillRect(px - 0.6, py - 0.6, 1.2, 1.2); }
      }
      const E: [V3, V3][] = [[[0, 0, 0], [C.W, 0, 0]], [[0, 0, 0], [0, C.D, 0]], [[C.W, 0, 0], [C.W, C.D, 0]], [[0, C.D, 0], [C.W, C.D, 0]], [[0, 0, C.H], [C.W, 0, C.H]], [[0, 0, C.H], [0, C.D, C.H]], [[C.W, 0, C.H], [C.W, C.D, C.H]], [[0, C.D, C.H], [C.W, C.D, C.H]], [[0, 0, 0], [0, 0, C.H]], [[C.W, 0, 0], [C.W, 0, C.H]], [[0, C.D, 0], [0, C.D, C.H]], [[C.W, C.D, 0], [C.W, C.D, C.H]]];
      ctx.strokeStyle = withA(T.dim, 0.4); ctx.lineWidth = 1; ctx.beginPath(); for (const [a, b] of E) line(a, b); ctx.stroke();
      // Lichtkante an der vorderen Glaskante
      ctx.save(); if (fx === 2) { ctx.shadowColor = T.a1; ctx.shadowBlur = 10; }
      ctx.strokeStyle = withA(T.a1, 0.7); ctx.lineWidth = 1.5; ctx.beginPath(); line([C.W, C.D, 0], [C.W, C.D, C.H]); line([C.W, C.D, C.H], [C.W, 0, C.H]); ctx.stroke(); ctx.restore();
      // Eckwinkel
      ctx.strokeStyle = withA(T.ink, 0.55); ctx.lineWidth = 1.5; ctx.beginPath();
      for (const c of corners) {
        const nb = corners.filter(o => [0, 1, 2].filter(j => o[j] !== c[j]).length === 1);
        for (const o of nb) { const d = [o[0] - c[0], o[1] - c[1], o[2] - c[2]].map(x => Math.sign(x) * 18) as V3; line(c, [c[0] + d[0], c[1] + d[1], c[2] + d[2]]); }
      }
      ctx.stroke();
    }

    // ---------- Beschriftungen: Karten mit Führungslinien, ohne Überlappung ----------
    if (labels) {
      const placed: [number, number, number, number][] = [];
      const free = (x: number, y: number, wd: number, ht: number) => x >= 4 && x + wd <= w - 4 && y >= 4 && y + ht <= h - 4 && !placed.some(([a, b, c, d]) => x < a + c + 4 && x + wd + 4 > a && y < b + d + 3 && y + ht + 3 > b);
      // wichtigste zuerst (gemessen, groß)
      const list = [...anchors].sort((a, b) => Number(b.pt.measured) - Number(a.pt.measured) || b.pt.s[1] * b.pt.s[2] - a.pt.s[1] * a.pt.s[2]);
      for (const { pt, at, col } of list) {
        const lab = pt.label.length > 24 ? pt.label.slice(0, 22) + '…' : pt.label;
        const val = mode === 'load' ? (has(pt.load) ? `${num(pt.load)} %` : '') : has(pt.temp) && pt.measured ? `${num(pt.temp)} °C` : pt.flag ? 'unbestätigt' : '';
        ctx.font = "600 11px 'Saira Semi Condensed', sans-serif"; const lw = ctx.measureText(lab).width;
        ctx.font = "700 15px 'Chakra Petch', sans-serif"; const vw = val ? ctx.measureText(val).width : 0;
        const cw = Math.max(lw, vw) + 18, ch = val ? 36 : 20;
        let pos: [number, number] | null = null;
        for (let r = 0; r < 12 && !pos; r++) for (const [ddx, ddy] of [[14, -ch - 6], [14, 6], [-cw - 14, -ch - 6], [-cw - 14, 6]]) {
          const xx = at[0] + ddx + (ddx > 0 ? r * 10 : -r * 10), yy = at[1] + ddy + (ddy < 0 ? -r * 12 : r * 12);
          if (free(xx, yy, cw, ch)) { pos = [xx, yy]; break; }
        }
        if (!pos) continue;   // kein Platz: Werte stehen in der Liste daneben
        placed.push([pos[0], pos[1], cw, ch]);
        const accent = col ?? T.dim;
        const quiet = !val;   // ohne Messwert: nur Name, zurückhaltend
        const dimmed = selected && selected !== 'board' && selected !== pt.id;
        ctx.globalAlpha = dimmed ? 0.35 : quiet ? 0.7 : 1;
        // Führungslinie mit Ankerpunkt
        const ex2 = pos[0] < at[0] ? pos[0] + cw : pos[0], ey2 = pos[1] + ch / 2;
        ctx.strokeStyle = withA(accent, 0.7); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(at[0], at[1]); ctx.lineTo(ex2 + (pos[0] < at[0] ? 6 : -6), ey2); ctx.lineTo(ex2, ey2); ctx.stroke();
        ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(at[0], at[1], 2.5, 0, Math.PI * 2); ctx.fill();
        // Karte
        ctx.beginPath(); ctx.roundRect(pos[0], pos[1], cw, ch, 4); ctx.fillStyle = 'rgba(2,6,10,.82)'; ctx.fill();
        ctx.strokeStyle = withA(accent, selected === pt.id ? 0.9 : 0.35); ctx.stroke();
        ctx.fillStyle = accent; ctx.fillRect(pos[0], pos[1] + 4, 2.5, ch - 8);
        ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.font = "600 11px 'Saira Semi Condensed', sans-serif"; ctx.fillStyle = withA(T.ink, 0.75); ctx.fillText(lab, pos[0] + 9, pos[1] + 4);
        if (val) {
          ctx.font = "700 15px 'Chakra Petch', sans-serif"; ctx.fillStyle = col && val.endsWith('°C') ? shade(col, 1.25) : T.ink;
          ctx.fillText(val, pos[0] + 9, pos[1] + 17);
        }
        ctx.globalAlpha = 1;
      }
    }
  });

  const pick = (e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
    const hits = st.current.hits.filter(hh => inPoly(x, y, hh.poly));
    return hits.length ? hits[hits.length - 1].id : null; // zuletzt gezeichnet = vorne
  };
  const k = st.current;
  return <canvas ref={ref} className="xray" role="img" aria-label="Röntgenansicht des PC-Inneren, schematisch. Mit gedrückter Maustaste drehen, Doppelklick setzt zurück."
    onPointerDown={e => { if (e.pointerType === 'mouse' && e.button === 0) { k.drag = { x: e.clientX, yaw: k.yawT, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); } }}
    onPointerMove={e => {
      if (k.drag) {
        const d = e.clientX - k.drag.x;
        if (Math.abs(d) > 3) k.drag.moved = true;
        k.yawT = Math.max(YAW_MIN, Math.min(YAW_MAX, k.drag.yaw - d * 0.004));
        e.currentTarget.style.cursor = 'grabbing'; return;
      }
      k.hover = pick(e); e.currentTarget.style.cursor = k.hover ? 'pointer' : 'grab';
    }}
    onPointerUp={e => { if (e.pointerType !== 'mouse' || !k.drag) return; const moved = k.drag.moved; k.drag = null; if (!moved) onSelect(pick(e)); e.currentTarget.style.cursor = 'grab'; }}
    onPointerLeave={() => { if (!k.drag) k.hover = null; }}
    onDoubleClick={() => { k.yawT = YAW0; }}
    onClick={e => { if (e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType === 'mouse') return; onSelect(pick(e)); }} />;
}

const FAN_POS = ['seitlich oben', 'seitlich unten', '', 'hinten', 'Radiator hinten', 'Radiator vorne'];
/** Lüfter-Inspector: Lage im Gehäuse, Drehzahl (Zuordnung nach Reihenfolge der Mainboard-Anschlüsse), Rolle im Luftstrom. */
function FanDetail({ idx, fans, onClose }: { idx: number; fans: { front: { rpm?: number; label: string }[]; rear: { rpm?: number; label: string }[]; top: { rpm?: number; label: string }[] }; onClose: () => void }) {
  const f = idx < 3 ? fans.front[idx] : idx === 3 ? fans.rear[0] : fans.top[idx - 4];
  const role = idx < 3 ? 'Ansaugen (Seite)' : 'Abluft';
  return (
    <div className="tv-detail">
      <div className="row"><b>Lüfter {FAN_POS[idx]}</b><button className="btn sm ghost" onClick={onClose}>Übersicht</button></div>
      <dl className="dd-kv one">
        <div><dt>Rolle</dt><dd>{role}</dd></div>
        <div><dt>Drehzahl</dt><dd className="num">{f && has(f.rpm) ? `${num(f.rpm)} U/min` : 'keine Drehzahl zugeordnet'}</dd></div>
        <div><dt>Sensor</dt><dd>{f ? f.label : '—'}</dd></div>
      </dl>
      <p className="dim small">{idx >= 4 ? 'Radiatorlüfter teilen sich den CPU-Lüfteranschluss.' : 'Drehzahl nach Reihenfolge der Mainboard-Lüfteranschlüsse zugeordnet – nicht bestätigt.'} Die Lüfterdrehzahl wird hier nur angezeigt, nicht verändert.</p>
    </div>
  );
}

export function ThermalView() {
  const s = useSnapshot();
  const th = useThresholds();
  const [tmode, setMode] = useState<Mode | 'hybrid'>('temp');
  const mode: Mode = tmode === 'hybrid' ? 'hw' : tmode;
  const [fanSel, setFanSel] = useState<number | null>(null);
  const [glassOpen, setGlassOpenS] = useState<boolean>(() => { try { return localStorage.getItem('rok1n.thermal.open') === '1'; } catch { return false; } });
  const setGlassOpen = (v: boolean) => { setGlassOpenS(v); try { localStorage.setItem('rok1n.thermal.open', v ? '1' : '0'); } catch { /* egal */ } };
  const [labels, setLabels] = useState(true);
  const [airflow, setAirflow] = useState(true);
  const [explode, setExplode] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [disp, setDisp] = useState<'twin' | 'schema'>(() => { try { return (localStorage.getItem('rok1n.thermal.disp') as 'twin' | 'schema') || 'twin'; } catch { return 'twin'; } });
  const [tview, setTviewS] = useState<'cinematic' | 'editor'>(() => { try { return localStorage.getItem('rok1n.thermal.view') === 'cinematic' ? 'cinematic' : 'editor'; } catch { return 'editor'; } });
  const setTview = (v: 'cinematic' | 'editor') => { setTviewS(v); try { localStorage.setItem('rok1n.thermal.view', v); } catch { /* egal */ } };
  const setDispP = (d: 'twin' | 'schema') => { setDisp(d); try { localStorage.setItem('rok1n.thermal.disp', d); } catch { /* egal */ } };
  const variants = useVariants(); const { active: twinActive } = useTwinPkg('cinematic');
  const twinExplode = explode && hasExplode(twinActive, variants);       // Explosion aus demselben gerenderten Modell, sonst 3D-Schema
  const schema = disp === 'schema' || (explode && !twinExplode);
  const [tscale, setTscaleS] = useState<Scale>(() => { try { return localStorage.getItem('rok1n.thermal.scale') === 'state' ? 'state' : 'abs'; } catch { return 'abs'; } });
  const setTscale = (v: Scale) => { setTscaleS(v); try { localStorage.setItem('rok1n.thermal.scale', v); } catch { /* egal */ } };
  const [opac, setOpacS] = useState<number>(() => { try { const v = parseFloat(localStorage.getItem('rok1n.thermal.opacity') ?? ''); return isFinite(v) ? v : 0.55; } catch { return 0.55; } });
  const setOpac = (v: number) => { setOpacS(v); try { localStorage.setItem('rok1n.thermal.opacity', String(v)); } catch { /* egal */ } };
  // Digitaler Zwilling: vom Benutzer zugeordnete Sensoren (zentral gespeichert) ersetzen die automatische Erkennung
  const { scene, readings, overrides } = useTwinParts(sel != null);
  const part = scene.parts.find(p => p.id === sel);
  // Min/Max seit Öffnen der Ansicht je Bauteil (nur echte Messwerte)
  const mm = useRef(new Map<string, [number, number, number, number, number]>());   // min, max, Summe, Anzahl, letzte Sequenz
  for (const p of scene.parts) if (p.measured && has(p.temp)) { const o = mm.current.get(p.id); const sq = s?.sequence ?? 0; if (o && o[4] === sq) continue; mm.current.set(p.id, o ? [Math.min(o[0], p.temp), Math.max(o[1], p.temp), o[2] + p.temp, o[3] + 1, sq] : [p.temp, p.temp, p.temp, 1, sq]); }
  const measured = scene.parts.filter(p => p.measured).length;
  const flags = s?.sensorFlags ?? [];

  return (
    <div className="thermal">
      <div className="tv-stage">
        <div className="tv-tools">
          <Seg value={disp} onChange={setDispP} options={[['twin', 'Zwilling'], ['schema', '3D-Schema']]} />
          {disp === 'twin' && !twinExplode && <Seg value={tview} onChange={setTview} options={[['editor', 'Innen'], ['cinematic', 'Cinematic']]} />}
          <Seg value={schema && tmode === 'hybrid' ? 'hw' : tmode} onChange={v => { setMode(v); }} options={schema ? [['hw', 'Hardware'], ['temp', 'Thermisch'], ['load', 'Last']] : [['hw', 'Hardware'], ['hybrid', 'Hybrid'], ['temp', 'Thermisch'], ['load', 'Last']]} />
          {!schema && mode === 'temp' && <Seg value={tscale} onChange={setTscale} options={[['abs', 'Absolut °C'], ['state', 'Zustand']]} />}
          {!schema && mode !== 'hw' && <label className="tv-opac" title="Deckkraft der Einfärbung – das Material bleibt immer sichtbar">Deckkraft
            <input type="range" min={0.15} max={1} step={0.05} value={opac} onChange={e => setOpac(+e.target.value)} aria-label="Deckkraft der Einfärbung" /></label>}
          <label className="chk"><input type="checkbox" checked={labels} onChange={e => setLabels(e.target.checked)} /> Beschriftung</label>
          <label className="chk"><input type="checkbox" checked={airflow} onChange={e => setAirflow(e.target.checked)} disabled={!scene.hasCaseFans} /> Luftstrom</label>
          {!schema && <label className="chk" title="Glas-Seitenwand animiert abnehmen (nur Darstellung)"><input type="checkbox" checked={glassOpen} onChange={e => setGlassOpen(e.target.checked)} /> Seitenwand offen</label>}
          <label className="chk"><input type="checkbox" checked={explode} onChange={e => setExplode(e.target.checked)} /> Explosionsansicht</label>
          <span className="dim small tv-note">{schema ? `Schematisch aus der erkannten Hardware – Lage und Größe angenähert. Ziehen zum Drehen, Doppelklick setzt zurück.${disp === 'twin' && explode ? ' Für dieses Modell gibt es keine gerenderte Explosionsansicht – daher das 3D-Schema.' : ''}` : tmode === 'hybrid' ? 'Hybrid: echte LED-Farben der aktuellen Szene mit Live-Temperaturen. Werte nur mit echtem Messwert.' : 'Digitaler Zwilling (gerendert). Gefärbt nur mit echtem Messwert, schraffiert = kein Sensor. Luftstrom schematisch.'}</span>
        </div>
        {!schema && tmode === 'hybrid' && <HybridHud s={s} scene={scene} />}
        {schema ? <XrayScene mode={mode} labels={labels} airflow={airflow && scene.hasCaseFans} explode={explode} selected={sel} onSelect={setSel} />
          : <TwinVision parts={scene.parts} fans={scene.twinFans} mode={tmode} labels={labels} airflow={airflow && scene.hasCaseFans} selected={sel} onSelect={id => { setSel(id); if (id) setFanSel(null); }} view={twinExplode ? 'explode' : tview} scale={tscale} opacity={opac}
              open={glassOpen} fan={fanSel} onFan={f => { setFanSel(f); if (f != null) setSel(null); }} />}
        {!schema && tmode === 'hybrid' && <HybridAlerts s={s} />}
      </div>
      <aside className="tv-side">
        <Hud title="Thermal Vision" code={`${measured} GEMESSEN`}>
          <div className="tv-legend">
            {mode === 'load' ? <>
              <div className="tv-scale"><i style={{ background: `linear-gradient(90deg, ${[0, 25, 50, 75, 100].map(loadColor).join(',')})` }} /><span>0 %</span><span>50</span><span>100 %</span></div>
            </> : <div className="tv-scale"><i style={{ background: `linear-gradient(90deg, ${[25, 40, 55, 68, 80, 92, 105].map(thermalColor).join(',')})` }} /><span>25 °C</span><span>65</span><span>105 °C</span></div>}
            <div className="tv-keys"><span><i className="hatch" />nicht gemessen</span><span><i className="flagk" />unbestätigt (nicht eingefärbt)</span></div>
          </div>
          {fanSel != null && !part ? <FanDetail idx={fanSel} fans={scene.twinFans} onClose={() => setFanSel(null)} /> : part ? (
            <div className="tv-detail">
              <div className="row"><b>{part.label}</b><button className="btn sm ghost" onClick={() => setSel(null)}>Übersicht</button></div>
              <div className="tv-inst">
                <TempGauge value={part.measured ? part.temp : undefined} limit={partLimit(part)?.limit} label={partLimit(part) ? `Grenze ${partLimit(part)!.limit} °C` : 'Temperatur'} size={108} />
                {part.measured ? <TempSpark id={part.id} limit={partLimit(part)?.limit} /> : <div className="tv-spark empty dim small">Kein Messwert – kein Verlauf.</div>}
              </div>
              <dl className="dd-kv one">{part.rows.map(([k2, v2]) => <div key={k2}><dt>{k2}</dt><dd className="num">{v2}</dd></div>)}
                {partLimit(part) && <div><dt>Grenze</dt><dd className="num">{partLimit(part)!.src}{part.measured && has(part.temp) ? ` · jetzt ${Math.round(part.temp! / partLimit(part)!.limit * 100)} %` : ''}</dd></div>}
                {mm.current.get(part.id) && <div><dt>Min / Ø / Max seit Öffnen</dt><dd className="num">{num(mm.current.get(part.id)![0], 1)} / {num(mm.current.get(part.id)![2] / mm.current.get(part.id)![3], 1)} / {num(mm.current.get(part.id)![1], 1)} °C</dd></div>}
              </dl>
              {!part.measured && <p className="dim small">Für dieses Bauteil gibt es keinen Temperatursensor. Es wird keine Temperatur geschätzt.</p>}
              <label className="tv-assign"><span className="dim small">Sensor zuordnen (gilt in allen Ansichten)</span>
                <select className="input" value={overrides[part.id] ?? ''} aria-label={`Sensor für ${part.label}`}
                  onChange={e => { void ambient.post('/api/ambient/twin', { part: part.id, sensor: e.target.value || null }); }}>
                  <option value="">Automatisch (erkannte Zuordnung)</option>
                  {readings.filter(r => r.sensorType === 'Temperature' && !/limit/i.test(r.name)).map(r => <option key={r.id} value={r.id}>{r.hardware} · {r.name}{has(r.value) ? ` (${num(r.value, 1)} °C)` : ''}</option>)}
                </select>
              </label>
            </div>
          ) : (
            <>
              <div className="tv-gauges">
                {scene.parts.filter(p => p.id === 'cpu' || p.id === 'gpu').map(p => <button key={p.id} className="tv-gbtn" onClick={() => setSel(p.id)} title={`${p.label} – Details`}>
                  <TempGauge value={p.measured ? p.temp : undefined} limit={partLimit(p)?.limit} label={p.id === 'cpu' ? 'CPU' : 'GPU'} size={92} /></button>)}
              </div>
              <p className="dim small">Bauteil oder Lüfter anklicken für Details. Gefärbt werden nur Bauteile mit echtem Messwert.</p>
              <ul className="tv-list">
                {scene.parts.filter(p => p.kind !== 'psu').map(p => (
                  <li key={p.id} className={p.measured ? '' : 'dim'} onClick={() => setSel(p.id)}>
                    <i style={{ background: p.measured && has(p.temp) ? thermalColor(p.temp) : 'transparent', borderColor: p.measured ? 'transparent' : 'var(--dim)' }} />
                    <span className="ell">{p.label}</span>
                    <b className="num" style={{ color: p.measured && has(p.temp) && p.temp >= Math.min(th.cpuTempWarn, th.gpuTempWarn) ? 'var(--hot)' : undefined }}>{p.measured && has(p.temp) ? `${num(p.temp, 1)} °C` : p.flag ? 'unbestätigt' : '—'}</b>
                  </li>
                ))}
                {flags.filter(f => f.component === 'Mainboard').map(f => (
                  <li key={f.key} className="dim" title={f.reason}><i style={{ borderColor: '#ffb020' }} /><span className="ell">Mainboard: {f.sensor}</span><b className="num">{num(f.value, 1)} °C · unbestätigt</b></li>
                ))}
              </ul>
            </>
          )}
        </Hud>
      </aside>
    </div>
  );
}
