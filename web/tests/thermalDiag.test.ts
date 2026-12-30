import { describe, expect, it } from 'vitest';
import { diagnose, diagnosePart, diagnoseFan, trend, isCpuSensor } from '../src/lib/thermalDiag';

describe('Diagnose-Scan', () => {
  it('bewertet nichts ohne Messwert', () => {
    expect(diagnosePart({ id: 'psu', label: 'Netzteil', measured: false }, 0).level).toBe('none');
    expect(diagnosePart({ id: 'ram0', label: 'RAM', measured: false, flag: 'statisch', temp: 85 }, 0).text).toMatch(/unbestätigt/);
  });
  it('stuft relativ zur Grenze ein', () => {
    expect(diagnosePart({ id: 'cpu', label: 'CPU', measured: true, temp: 60, limit: 89 }, 0).level).toBe('ok');
    expect(diagnosePart({ id: 'cpu', label: 'CPU', measured: true, temp: 78, limit: 89 }, 0).level).toBe('note');
    expect(diagnosePart({ id: 'cpu', label: 'CPU', measured: true, temp: 86, limit: 89 }, 0).level).toBe('warn');
  });
  it('Trend nur mit genug Verlauf', () => {
    expect(trend([{ t: 0, v: 50 }, { t: 10_000, v: 60 }], 10_000)).toBeNull();
    const h = [{ t: 0, v: 50 }, { t: 40_000, v: 60 }];
    expect(trend(h, 40_000)?.delta).toBe(10);
    expect(diagnosePart({ id: 'gpu', label: 'GPU', measured: true, temp: 60, limit: 90, hist: h }, 40_000).level).toBe('note');
  });
  it('Lüfter: fehlende Drehzahl und Stillstand', () => {
    expect(diagnoseFan({ id: 'f', label: 'L', rpm: undefined }).level).toBe('none');
    expect(diagnoseFan({ id: 'f', label: 'L', rpm: 0 }).level).toBe('note');
    expect(diagnoseFan({ id: 'f', label: 'L', rpm: 900, sensor: '/x' }).level).toBe('ok');
    expect(diagnose([], [{ id: 'f', label: 'L', rpm: 900 }]).ok).toBe(1);
  });
});

describe('CPU-Sensor nie als Kühlmittel', () => {
  it('erkennt CPU-Sensoren', () => {
    expect(isCpuSensor({ id: '/amdcpu/0/temperature/2', hardware: 'AMD Ryzen 7 7800X3D', name: 'Core (Tctl/Tdie)' })).toBe(true);
    expect(isCpuSensor({ id: '/lpc/nct6687d/0/temperature/1', hardware: 'Nuvoton', name: 'CPU' })).toBe(true);
    expect(isCpuSensor({ id: '/lpc/nct6687d/0/temperature/5', hardware: 'Nuvoton', name: 'Water' })).toBe(false);
  });
});
