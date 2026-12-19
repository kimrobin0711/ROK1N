import { describe, expect, it } from 'vitest';
import { FAN_PRESETS, fanMin, suggestPreset, validateCurve, type FanKind } from '../src/lib/fanPresets';

const rulesSets = [
  { pumpMin: 50, cpuMin: 20, caseMin: 20, cpuWarn: 85, gpuWarn: 83 },   // 7800X3D / 4070 SUPER typisch
  { pumpMin: 50, cpuMin: 20, caseMin: 20, cpuWarn: 95, gpuWarn: 87 },
  { pumpMin: 50, cpuMin: 20, caseMin: 20, cpuWarn: 70, gpuWarn: 70 },   // sehr niedrige eigene Grenzen
];

describe('Lüfter-Vorschläge', () => {
  for (const r of rulesSets) for (const p of FAN_PRESETS) for (const k of ['cpu', 'pump', 'case'] as FanKind[]) {
    it(`${p.name} / ${k} / Warn ${r.cpuWarn}/${r.gpuWarn} ist gültig`, () => {
      expect(validateCurve(p.curve(k, r), fanMin(k, r), r)).toEqual([]);
    });
  }
  it('Leise ist bei 50 °C leiser als Dauerlast', () => {
    const r = rulesSets[0];
    const at = (pts: { t: number; p: number }[], t: number) => { let v = pts[0].p; for (let i = 1; i < pts.length; i++) if (t >= pts[i - 1].t) v = t >= pts[i].t ? pts[i].p : pts[i - 1].p + (pts[i].p - pts[i - 1].p) * (t - pts[i - 1].t) / (pts[i].t - pts[i - 1].t); return v; };
    expect(at(FAN_PRESETS[0].curve('case', r).points, 50)).toBeLessThan(at(FAN_PRESETS[3].curve('case', r).points, 50));
  });
  it('Empfehlung je Nutzung', () => {
    expect(suggestPreset({ gaming: true, cpuLoad: 90 })).toBe('gaming');
    expect(suggestPreset({ gaming: false, cpuLoad: 80 })).toBe('sustained');
    expect(suggestPreset({ gaming: false, cpuLoad: 5, gpuLoad: 3 })).toBe('quiet');
    expect(suggestPreset({ gaming: false, cpuLoad: 30 })).toBe('balanced');
  });
});
