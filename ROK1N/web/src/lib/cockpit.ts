import { useSyncExternalStore } from 'react';
import type { Snapshot, ThresholdInfo } from './types';
import { DEFAULT_THRESHOLDS, type Thresholds } from './metrics';
import { has } from './format';

/**
 * Dynamic Cockpit Engine.
 * Bestimmt aus echten Messwerten den Zustand der Oberfläche (Leerlauf, Gaming, Workload, Thermal Alert)
 * und ob der Nachtmodus gilt. Gegen Flackern: Ein neuer Zustand muss eine Weile anliegen (Eintrittsdauer),
 * der alte erst eine Weile verschwunden sein (Austrittsdauer, Hysterese), und jeder Zustand bleibt mindestens
 * `minDwellSec` Sekunden. Thermal Alert und Spielstart dürfen die Mindestdauer abkürzen – eine Warnung soll
 * nicht 20 s auf sich warten lassen.
 */
export type CockpitMode = 'idle' | 'gaming' | 'workload' | 'thermal';

export interface CockpitConfig {
  auto: boolean;                 // automatische Moduswechsel insgesamt
  gaming: boolean; workload: boolean; thermal: boolean;
  manual: CockpitMode | null;    // fester Modus (überschreibt die Automatik)
  night: 'off' | 'on' | 'schedule';
  nightFrom: string; nightTo: string; // "22:30"
  minDwellSec: number;
  adaptWidgets: boolean;         // Flügel beim Spielen/Workload automatisch umstellen
}
export const DEFAULT_COCKPIT: CockpitConfig = {
  auto: true, gaming: true, workload: true, thermal: true, manual: null,
  night: 'off', nightFrom: '23:00', nightTo: '07:00', minDwellSec: 12, adaptWidgets: true,
};

export interface HotSpot { key: string; target: 'cpu' | 'gpu' | 'ram' | 'storage' | 'board'; label: string; value: number; warn: number; critical: number; source?: string; kind?: string }
export interface CockpitState {
  mode: CockpitMode; since: number;
  candidate?: CockpitMode; candidateSince?: number;
  hot: HotSpot[];
  night: boolean;
}

// Eintritt/Austritt in Sekunden
const WORK_ENTER = 45, WORK_EXIT = 30, WORK_ENTER_S = 8, WORK_EXIT_S = 15;
const HOT_EXIT_MARGIN = 3, HOT_ENTER_S = 3, HOT_EXIT_S = 20;

/** Alle Messwerte, die ihre (hardwareabhängige) Warnschwelle erreichen. Unbestätigte Sensoren zählen nicht. */
export function hotSpots(s: Snapshot | undefined, margin = 0): HotSpot[] {
  if (!s) return [];
  const t: Thresholds = s.thresholds ?? DEFAULT_THRESHOLDS;
  const info = (k: string) => s.thresholdSources?.find((x: ThresholdInfo) => x.key === k);
  const out: HotSpot[] = [];
  const add = (key: string, target: HotSpot['target'], label: string, v: number | undefined, warn: number, crit: number) => {
    if (has(v) && v >= warn - margin) out.push({ key, target, label, value: v, warn, critical: crit, source: info(key)?.source, kind: info(key)?.kind });
  };
  const g = s.gpus[0];
  add('cpu', 'cpu', 'CPU-Package', s.cpu?.packageTemp, t.cpuTempWarn, t.cpuTempCritical);
  add('gpu', 'gpu', 'GPU-Kern', g?.temp, t.gpuTempWarn, t.gpuTempCritical);
  add('hotspot', 'gpu', 'GPU-Hotspot', g?.hotspotTemp, t.gpuHotspotWarn, t.gpuHotspotCritical);
  add('vram', 'gpu', 'Grafikspeicher', g?.memoryTemp, t.vramTempWarn, t.vramTempCritical);
  add('ram', 'ram', 'Arbeitsspeicher', s.memory?.temp, s.memory?.tempHighLimit ?? t.ramTempWarn, s.memory?.tempCriticalLimit ?? t.ramTempCritical);
  for (const d of s.storage) add('storage', 'storage', `Laufwerk ${d.volumes[0] ?? d.model ?? ''}`.trim(), d.temp, d.warnTempLimit ?? t.storageTempWarn, d.criticalTempLimit ?? t.storageTempCritical);
  const flagged = new Set((s.sensorFlags ?? []).map(f => f.sensor));
  for (const v of s.board?.vrmTemps ?? []) if (!v.flag && !flagged.has(v.name)) add('vrm', 'board', `Spannungswandler ${v.name}`.trim(), v.value, t.vrmTempWarn, t.vrmTempCritical);
  return out.sort((a, b) => (b.value - b.warn) - (a.value - a.warn));
}

function inNight(now: Date, from: string, to: string) {
  const m = (x: string) => { const [h, mi] = x.split(':').map(Number); return (h || 0) * 60 + (mi || 0); };
  const cur = now.getHours() * 60 + now.getMinutes(), a = m(from), b = m(to);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}

/** Roher Wunschzustand ohne Zeitfilter. */
function desired(s: Snapshot | undefined, cfg: CockpitConfig, prev: CockpitMode, hot: HotSpot[]): CockpitMode {
  if (cfg.thermal && hot.length > 0) return 'thermal';
  if (cfg.gaming && s?.activeSession) return 'gaming';
  if (cfg.workload) {
    const load = Math.max(s?.cpu?.load ?? 0, s?.gpus[0]?.load ?? 0);
    if (prev === 'workload' ? load >= WORK_EXIT : load >= WORK_ENTER) return 'workload';
  }
  return 'idle';
}

/** Ein Schritt der Zustandsmaschine. `now` in Sekunden. Rein funktional → testbar. */
export function stepCockpit(prev: CockpitState | undefined, s: Snapshot | undefined, now: number, cfg: CockpitConfig, wall = new Date()): CockpitState {
  const night = cfg.night === 'on' || (cfg.night === 'schedule' && inNight(wall, cfg.nightFrom, cfg.nightTo));
  const cur = prev ?? { mode: 'idle' as CockpitMode, since: now, hot: [], night };
  // Im Thermal-Zustand gilt eine Austrittsschwelle 3 °C unter der Warnschwelle (Hysterese)
  const hot = hotSpots(s, cur.mode === 'thermal' ? HOT_EXIT_MARGIN : 0);
  if (cfg.manual) return { mode: cfg.manual, since: cur.mode === cfg.manual ? cur.since : now, hot, night };
  if (!cfg.auto) return { mode: 'idle', since: cur.mode === 'idle' ? cur.since : now, hot, night };

  const want = desired(s, cfg, cur.mode, hot);
  // Erster Messwert: Zustand sofort übernehmen (kein Warten beim Öffnen)
  if (!prev && s) return { mode: want, since: now, hot, night };
  if (want === cur.mode) return { ...cur, candidate: undefined, candidateSince: undefined, hot, night };

  const candSince = cur.candidate === want && cur.candidateSince !== undefined ? cur.candidateSince : now;
  const held = now - candSince;
  // Benötigte Haltedauer des Kandidaten
  const need = want === 'thermal' ? HOT_ENTER_S
    : want === 'gaming' ? 0
    : cur.mode === 'thermal' ? HOT_EXIT_S
    : want === 'workload' ? WORK_ENTER_S
    : cur.mode === 'workload' ? WORK_EXIT_S
    : 2;
  const urgent = want === 'thermal' || want === 'gaming';
  const dwellOk = urgent || now - cur.since >= cfg.minDwellSec;
  if (held >= need && dwellOk) return { mode: want, since: now, hot, night };
  return { ...cur, candidate: want, candidateSince: candSince, hot, night };
}

/** Verständliche Ursache für den Thermal-Zustand. */
const KIND: Record<string, string> = { hersteller: 'Herstellerangabe', modul: 'Angabe des Speichermoduls', laufwerk: 'Angabe des Laufwerks', sensor: 'vom Sensor gemeldet', richtwert: 'Richtwert', benutzer: 'eigener Grenzwert' };
export function thermalCause(h: HotSpot) {
  const crit = h.value >= h.critical;
  const v = h.value.toLocaleString('de-DE', { maximumFractionDigits: 0 });
  const k = h.kind ? KIND[h.kind] : undefined;
  return `${h.label}: ${v} °C – ${crit ? 'über der kritischen Grenze' : 'über der Warnschwelle'} von ${(crit ? h.critical : h.warn).toLocaleString('de-DE')} °C${k ? ` (${k})` : ''}.`;
}

export const MODE_LABEL: Record<CockpitMode, string> = { idle: 'LEERLAUF', gaming: 'GAMING', workload: 'WORKLOAD', thermal: 'THERMAL ALERT' };

/* ---------- globaler Zustand für die Oberfläche ---------- */
let state: CockpitState | undefined;
let cfgRef: () => CockpitConfig = () => DEFAULT_COCKPIT;
let ver = 0;
const ls = new Set<() => void>();

export const cockpit = {
  get: () => state,
  configure(getCfg: () => CockpitConfig) { cfgRef = getCfg; },
  /** Bei jedem neuen Snapshot aufrufen. */
  update(s: Snapshot | undefined) {
    const next = stepCockpit(state, s, performance.now() / 1000, cfgRef());
    const changed = !state || next.mode !== state.mode || next.night !== state.night || next.hot.length !== state.hot.length || next.hot[0]?.value !== state.hot[0]?.value;
    state = next;
    if (changed) {
      ver++;
      if (typeof document !== 'undefined') { document.documentElement.dataset.cockpit = next.mode; document.documentElement.dataset.night = String(next.night); }
      ls.forEach(l => l());
    }
  },
  subscribe(l: () => void) { ls.add(l); return () => { ls.delete(l); }; },
};

export function useCockpit(): CockpitState {
  useSyncExternalStore(cockpit.subscribe, () => ver);
  return state ?? { mode: 'idle', since: 0, hot: [], night: false };
}
