import { describe, expect, it } from 'vitest';
import { stepCockpit, hotSpots, DEFAULT_COCKPIT, type CockpitState } from '../src/lib/cockpit';
import { DEFAULT_THRESHOLDS } from '../src/lib/metrics';
import type { Snapshot } from '../src/lib/types';

const snap = (p: { cpu?: number; gpu?: number; cpuT?: number; gpuT?: number; game?: boolean }): Snapshot => ({
  systemId: 'x', systemName: 'x', timestamp: '', isDemo: true, sequence: 1, gpus: [{ id: 'gpu0', fans: [], load: p.gpu, temp: p.gpuT }], storage: [], alerts: [],
  cpu: { load: p.cpu, packageTemp: p.cpuT, cores: [], threadLoads: [], ccdTemps: [] } as never,
  activeSession: p.game ? { id: 1, game: 'Test', start: '', durationSeconds: 5, detection: '', frames: 0, lowsPreliminary: true } : undefined,
  capabilities: { hardwareMonitor: true, nvml: true, presentMon: true, elevated: true, pawnIo: true, notes: [] },
  thresholds: { ...DEFAULT_THRESHOLDS, cpuTempWarn: 80, cpuTempCritical: 89, gpuTempWarn: 83, gpuTempCritical: 90 }, thresholdSources: [], sensorFlags: [],
} as Snapshot);

function run(seq: [number, Snapshot][], cfg = DEFAULT_COCKPIT) {
  let st: CockpitState | undefined; const modes: string[] = [];
  for (const [t, s] of seq) { st = stepCockpit(st, s, t, cfg, new Date(2026, 0, 1, 12, 0)); modes.push(st.mode); }
  return modes;
}

describe('Dynamic Cockpit Engine', () => {
  it('übernimmt den ersten Zustand sofort', () => {
    expect(run([[0, snap({ cpu: 80 })]])).toEqual(['workload']);
  });
  it('Workload erst nach 8 s Last und frühestens nach der Mindestdauer', () => {
    const seq: [number, Snapshot][] = [[0, snap({ cpu: 5 })]];
    for (let t = 1; t <= 14; t++) seq.push([t, snap({ cpu: 70 })]);
    const m = run(seq);
    expect(m[8]).toBe('idle');           // 8 s Last, aber Mindestdauer 12 s noch nicht erreicht
    expect(m[12]).toBe('workload');
  });
  it('kurze Lastspitzen wechseln nicht (Hysterese)', () => {
    const seq: [number, Snapshot][] = [[0, snap({ cpu: 5 })]];
    for (let t = 1; t <= 40; t++) seq.push([t, snap({ cpu: t % 5 === 0 ? 90 : 10 })]);
    expect(run(seq).every(m => m === 'idle')).toBe(true);
  });
  it('Workload bleibt bei 35 % (Austritt erst unter 30 %)', () => {
    const seq: [number, Snapshot][] = [[0, snap({ cpu: 80 })]];
    for (let t = 1; t <= 60; t++) seq.push([t, snap({ cpu: 35 })]);
    expect(run(seq).at(-1)).toBe('workload');
  });
  it('Thermal Alert ignoriert die Mindestdauer, Spielstart ebenso', () => {
    const seq: [number, Snapshot][] = [[0, snap({ cpu: 5 })], [1, snap({ cpu: 5, gpuT: 85 })], [2, snap({ gpuT: 85 })], [3, snap({ gpuT: 85 })], [4, snap({ gpuT: 85 })]];
    expect(run(seq).at(-1)).toBe('thermal');
    expect(run([[0, snap({ cpu: 5 })], [1, snap({ game: true })]]).at(-1)).toBe('gaming');
  });
  it('Thermal endet erst 3 °C unter der Warnschwelle und nach 20 s', () => {
    const seq: [number, Snapshot][] = [[0, snap({ gpuT: 86 })]];
    for (let t = 1; t <= 30; t++) seq.push([t, snap({ gpuT: 81 })]); // 2 °C unter Warnung → bleibt
    expect(run(seq).at(-1)).toBe('thermal');
    const seq2: [number, Snapshot][] = [[0, snap({ gpuT: 86 })]];
    for (let t = 1; t <= 30; t++) seq2.push([t, snap({ gpuT: 70 })]);
    const m2 = run(seq2);
    expect(m2[15]).toBe('thermal'); expect(m2[25]).toBe('idle');
  });
  it('ohne Messwerte keine Hotspots, abgeschaltete Zustände werden ignoriert', () => {
    expect(hotSpots(snap({}))).toEqual([]);
    expect(run([[0, snap({ cpu: 90, gpuT: 95 })]], { ...DEFAULT_COCKPIT, thermal: false, workload: false })).toEqual(['idle']);
    expect(run([[0, snap({ cpu: 90 })]], { ...DEFAULT_COCKPIT, manual: 'gaming' })).toEqual(['gaming']);
  });
  it('Nachtmodus nach Zeitplan über Mitternacht', () => {
    const cfg = { ...DEFAULT_COCKPIT, night: 'schedule' as const, nightFrom: '23:00', nightTo: '07:00' };
    expect(stepCockpit(undefined, snap({}), 0, cfg, new Date(2026, 0, 1, 23, 30)).night).toBe(true);
    expect(stepCockpit(undefined, snap({}), 0, cfg, new Date(2026, 0, 1, 6, 59)).night).toBe(true);
    expect(stepCockpit(undefined, snap({}), 0, cfg, new Date(2026, 0, 1, 12, 0)).night).toBe(false);
  });
});
