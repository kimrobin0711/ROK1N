import { describe, it, expect } from 'vitest';
import { autoFanSlots, applyFanOverrides, fanGroups, fanValue, toTwinFans } from '../src/lib/fanGroups';

describe('Lüftergruppen', () => {
  it('ein aktiver Gehäuseanschluss: alle drei Gehäuselüfter teilen ihn, Radiatorlüfter am CPU-Anschluss', () => {
    const s = autoFanSlots([{ name: 'System Fan #3', rpm: 1115 }], { name: 'CPU Fan', rpm: 1004 });
    expect([0, 1, 3].map(n => s[n]?.rpm)).toEqual([1115, 1115, 1115]);
    expect(s[0]?.group).toBe(3); expect(s[0]?.lead).toBe(true); expect(s[1]?.lead).toBe(false);
    expect(s[4]?.rpm).toBe(1004); expect(s[5]?.group).toBe(2);
    expect(fanGroups(s).map(g => g.slots)).toEqual([[0, 1, 3], [4, 5]]);
    expect(fanValue(s[1])).toContain('gemeinsam');
  });
  it('drei aktive Anschlüsse: je Lüfter ein eigener Sensor', () => {
    const s = autoFanSlots([{ name: 'A', rpm: 900 }, { name: 'B', rpm: 910 }, { name: 'C', rpm: 920 }]);
    expect([0, 1, 3].map(n => s[n]?.group)).toEqual([1, 1, 1]); expect(fanValue(s[3])).toBe('920 U/min');
    expect(s[4]).toBeUndefined();
  });
  it('kein aktiver Anschluss: keine erfundenen Drehzahlen', () => {
    const s = autoFanSlots([], undefined); expect(Object.keys(s)).toHaveLength(0); expect(fanValue(undefined)).toBe('keine Drehzahl');
  });
  it('eigene Zuordnung ersetzt die Annahme und bildet Gruppen neu', () => {
    const a = autoFanSlots([{ name: 'System Fan #3', rpm: 1115 }], { name: 'CPU Fan', rpm: 1004 });
    const s = applyFanOverrides(a, { 3: { rpm: 700, label: 'System Fan #1', key: 'system fan #1' } });
    expect(s[3]?.src).toBe('mine'); expect(s[3]?.group).toBe(1); expect(s[0]?.group).toBe(2);
    expect(toTwinFans(s).rear[0]?.rpm).toBe(700);
  });
});
