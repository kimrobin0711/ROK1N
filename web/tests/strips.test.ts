import { describe, expect, it } from 'vitest';
import { stripLayout, stripPoints, stripSegmentColor } from '../src/lib/strips';
import type { AmbientState, StripConfig } from '../src/lib/ambient';

const cfg: StripConfig = { deviceId: 'mb', zone: 'JRAINBOW1', name: 'Streifen', location: 'monitor', edges: [{ edge: 'left', leds: 2, reverse: false }, { edge: 'top', leds: 4, reverse: false }, { edge: 'right', leds: 2, reverse: false }] };

describe('LED-Streifen hinter dem Monitor', () => {
  it('folgt derselben Reihenfolge wie der Server', () => {
    const l = stripLayout(cfg, 10);
    expect(l[0]!.edge).toBe('left'); expect(l[0]!.my).toBeGreaterThan(l[1]!.my);
    expect(l[2]!.edge).toBe('top'); expect(l[2]!.mx).toBeLessThan(l[5]!.mx);
    expect(l[6]!.edge).toBe('right'); expect(l[6]!.my).toBeLessThan(l[7]!.my);
    expect(l[8]).toBeNull();
  });
  it('mittelt die Farben eines Abschnitts', () => {
    const st = { settings: { strips: [cfg] }, devices: [{ id: 'mb', zones: [{ name: 'Onboard', start: 0, count: 2 }, { name: 'JRAINBOW1', start: 2, count: 8 }] }] } as unknown as AmbientState;
    const col = new Array(30).fill(0); for (let k = 4; k < 8; k++) col[k * 3] = 200;   // obere vier LEDs rot
    expect(stripSegmentColor(st, { mb: col }, 'top', 0, 1)).toEqual([200, 0, 0]);
    expect(stripSegmentColor(st, { mb: col }, 'left', 0, 1)).toEqual([0, 0, 0]);
    expect(stripSegmentColor(st, { mb: col }, 'bottom', 0, 1)).toBeNull();
  });
  it('oben und unten am selben Signal', () => {
    const c: StripConfig = { ...cfg, edges: [{ edge: 'top', leds: 4, reverse: false }], mirror: true, mirrorMode: 'tb' };
    const p = stripPoints(c, 4); expect(p).toHaveLength(8);
    expect(p[1].pt.edge).toBe('bottom'); expect(p[1].pt.mx).toBeCloseTo(p[0].pt.mx);
    const r = stripPoints({ ...c, mirrorMode: 'tb-rev' }, 4); expect(r[1].pt.mx).toBeCloseTo(1 - r[0].pt.mx);
  });
});

import { stripLedCounts, stripLedText } from '../src/lib/strips';
describe('LED-Zählung bei paralleler Verkabelung', () => {
  it('unterscheidet physische LEDs und adressierbare Positionen', () => {
    const c = { deviceId: 'd', zone: 'JRAINBOW1', name: 'G9', location: 'monitor' as const, edges: [{ edge: 'top' as const, leds: 80, reverse: true }], mirror: true, mirrorMode: 'tb' as const };
    expect(stripLedCounts(c)).toEqual({ addressable: 80, physical: 160, copies: 2, parallel: true });
    expect(stripLedText(c)).toBe('160 LEDs physisch · 80 adressierbare Positionen (2 Leisten parallel)');
    expect(stripLedCounts({ ...c, mirror: false }).physical).toBe(80);
  });
});
