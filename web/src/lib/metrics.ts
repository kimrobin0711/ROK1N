import { useSyncExternalStore } from 'react';
import { api } from './api';
import { useSnapshot } from './store';

export interface Thresholds {
  cpuTempWarn: number; cpuTempCritical: number; gpuTempWarn: number; gpuTempCritical: number;
  gpuHotspotWarn: number; gpuHotspotCritical: number; storageTempWarn: number; storageTempCritical: number;
  ramLoadWarn: number; ramLoadCritical: number; diskFreePercentWarn: number; diskFreePercentCritical: number;
  latencyWarnMs: number; packetLossWarn: number; powerWarnW: number; sustainSeconds: number;
  vramTempWarn: number; vramTempCritical: number; ramTempWarn: number; ramTempCritical: number;
  vrmTempWarn: number; vrmTempCritical: number; chipsetTempWarn: number; chipsetTempCritical: number;
}
export interface TempOverride { warn?: number | null; critical?: number | null }

export interface ServerSettings {
  systemName: string; systemId: string; pingTarget: string;
  polling: { activeIntervalMs: number; backgroundIntervalMs: number; gamingIntervalMs: number; lowPerformanceMode: boolean; processScanEvery: number; staticInfoRefreshMinutes: number };
  thresholds: Thresholds;
  temperatureOverrides: Record<string, TempOverride>;
  energy: { pricePerKwh: number; currency: string; unmeasuredBaseW: number; psuEfficiency: number; includeMonitor: boolean; monitorW: number };
  gaming: { autoDetect: boolean; recordSessions: boolean; reduceEffectsWhileGaming: boolean; minSessionSeconds: number; includeExecutables: string[]; excludeExecutables: string[]; presentMonPath?: string };
  history: { enabled: boolean; fineRetentionHours: number; minuteRetentionDays: number; hourRetentionDays: number };
  networkAccess: { lanEnabled: boolean; port: number; allowRemoteAgents: boolean };
  ui?: Record<string, unknown>;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  cpuTempWarn: 85, cpuTempCritical: 95, gpuTempWarn: 80, gpuTempCritical: 88, gpuHotspotWarn: 95, gpuHotspotCritical: 105,
  storageTempWarn: 70, storageTempCritical: 80, ramLoadWarn: 90, ramLoadCritical: 97, diskFreePercentWarn: 10, diskFreePercentCritical: 5,
  latencyWarnMs: 80, packetLossWarn: 2, powerWarnW: 550, sustainSeconds: 8,
  vramTempWarn: 95, vramTempCritical: 105, ramTempWarn: 60, ramTempCritical: 80, vrmTempWarn: 90, vrmTempCritical: 105, chipsetTempWarn: 80, chipsetTempCritical: 95,
};

let settings: ServerSettings | undefined;
let ver = 0;
const ls = new Set<() => void>();
export const serverSettings = {
  get: () => settings,
  async load() { settings = await api.get<ServerSettings>('/api/settings'); ver++; ls.forEach(l => l()); return settings; },
  async save(patch: Partial<ServerSettings>) { await api.put('/api/settings', patch); return this.load(); },
  subscribe: (l: () => void) => { ls.add(l); return () => { ls.delete(l); }; },
  version: () => ver,
};
export function useServerSettings() { useSyncExternalStore(serverSettings.subscribe, serverSettings.version); return settings; }
/** Wirksame Grenzwerte: hardwareabhängig vom Server ermittelt (Snapshot), sonst Einstellungen/Standard. */
export function useThresholds(): Thresholds {
  const s = useServerSettings();
  const snap = useSnapshot();
  return snap?.thresholds ?? s?.thresholds ?? DEFAULT_THRESHOLDS;
}

export interface MetricMeta { label: string; short: string; unit: string; min: number; max: number | 'auto'; warn?: (t: Thresholds) => number; crit?: (t: Thresholds) => number; kind: 'temp' | 'load' | 'power' | 'rate' | 'clock' | 'fps' | 'ms' | 'score' }

export const METRICS: Record<string, MetricMeta> = {
  'cpu.load': { label: 'CPU-Auslastung', short: 'CPU', unit: '%', min: 0, max: 100, kind: 'load' },
  'cpu.temp': { label: 'CPU-Temperatur', short: 'CPU °C', unit: '°C', min: 20, max: 105, warn: t => t.cpuTempWarn, crit: t => t.cpuTempCritical, kind: 'temp' },
  'cpu.power': { label: 'CPU-Leistung', short: 'CPU W', unit: 'W', min: 0, max: 'auto', kind: 'power' },
  'cpu.clock': { label: 'CPU-Takt', short: 'CPU MHz', unit: 'MHz', min: 0, max: 'auto', kind: 'clock' },
  'gpu.load': { label: 'GPU-Auslastung', short: 'GPU', unit: '%', min: 0, max: 100, kind: 'load' },
  'gpu.temp': { label: 'GPU-Temperatur', short: 'GPU °C', unit: '°C', min: 20, max: 100, warn: t => t.gpuTempWarn, crit: t => t.gpuTempCritical, kind: 'temp' },
  'gpu.hotspot': { label: 'GPU-Hotspot', short: 'Hotspot', unit: '°C', min: 20, max: 115, warn: t => t.gpuHotspotWarn, crit: t => t.gpuHotspotCritical, kind: 'temp' },
  'gpu.power': { label: 'GPU-Leistung', short: 'GPU W', unit: 'W', min: 0, max: 'auto', kind: 'power' },
  'gpu.clock': { label: 'GPU-Takt', short: 'GPU MHz', unit: 'MHz', min: 0, max: 'auto', kind: 'clock' },
  'gpu.vram': { label: 'VRAM-Belegung', short: 'VRAM', unit: '%', min: 0, max: 100, kind: 'load' },
  'ram.load': { label: 'RAM-Auslastung', short: 'RAM', unit: '%', min: 0, max: 100, warn: t => t.ramLoadWarn, crit: t => t.ramLoadCritical, kind: 'load' },
  'net.down': { label: 'Download', short: 'DL', unit: 'B/s', min: 0, max: 'auto', kind: 'rate' },
  'net.up': { label: 'Upload', short: 'UL', unit: 'B/s', min: 0, max: 'auto', kind: 'rate' },
  'net.latency': { label: 'Latenz', short: 'Ping', unit: 'ms', min: 0, max: 'auto', warn: t => t.latencyWarnMs, kind: 'ms' },
  'fps': { label: 'FPS', short: 'FPS', unit: 'fps', min: 0, max: 'auto', kind: 'fps' },
  'fps.low1': { label: '1% Low', short: '1% Low', unit: 'fps', min: 0, max: 'auto', kind: 'fps' },
  'frametime': { label: 'Frametime', short: 'FT', unit: 'ms', min: 0, max: 'auto', kind: 'ms' },
  'power.est': { label: 'Gesamtverbrauch (Schätzung)', short: 'System W ≈', unit: 'W', min: 0, max: 'auto', warn: t => t.powerWarnW, kind: 'power' },
  'power.measured': { label: 'Gemessen CPU+GPU', short: 'CPU+GPU W', unit: 'W', min: 0, max: 'auto', kind: 'power' },
  'health': { label: 'Health-Score', short: 'Health', unit: 'pts', min: 0, max: 100, kind: 'score' },
  'disk.read': { label: 'Laufwerke lesen', short: 'Lesen', unit: 'B/s', min: 0, max: 'auto', kind: 'rate' },
  'disk.write': { label: 'Laufwerke schreiben', short: 'Schreiben', unit: 'B/s', min: 0, max: 'auto', kind: 'rate' },
};
