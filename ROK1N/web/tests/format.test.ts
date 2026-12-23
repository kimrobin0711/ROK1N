import { describe, expect, it } from 'vitest';
import { bytes, bytesRate, duration, has, mhz, num, tempState } from '../src/lib/format';
import { Ring } from '../src/lib/store';
import { mix, rgba } from '../src/lib/themes';
import { thermalColor } from '../src/views/Thermal';
import { normalize, type Snapshot } from '../src/lib/types';

describe('Formatierung', () => {
  it('zeigt fehlende Werte als Gedankenstrich statt 0', () => {
    expect(num(undefined)).toBe('—');
    expect(num(null)).toBe('—');
    expect(num(NaN)).toBe('—');
    expect(has(0)).toBe(true);
  });
  it('formatiert deutsch', () => {
    expect(num(1234.5, 1)).toBe('1.234,5');
    expect(mhz(4950)).toEqual({ v: '4,95', u: 'GHz' });
    expect(bytesRate(125_000)).toEqual({ v: '1,0', u: 'Mbit/s' });
    expect(bytes(1536)).toBe('1,5 kB');
    expect(duration(3725)).toBe('1 h 02 min');
  });
  it('bewertet Temperaturen relativ zu den Grenzwerten', () => {
    expect(tempState(undefined, 80, 90)).toBe('none');
    expect(tempState(70, 80, 90)).toBe('ok');
    expect(tempState(85, 80, 90)).toBe('warn');
    expect(tempState(95, 80, 90)).toBe('crit');
  });
});

describe('Ringpuffer', () => {
  it('behält nur die letzten n Werte und liefert Statistik', () => {
    const r = new Ring(3);
    [1, 2, 3, 4].forEach((v, i) => r.push(i, v));
    expect(r.size).toBe(3);
    expect(r.at(0).v).toBe(2);
    expect(r.last()?.v).toBe(4);
    expect(r.stats()).toMatchObject({ min: 2, max: 4, avg: 3 });
  });
});

describe('Farben', () => {
  it('mischt und konvertiert Farben', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(rgba('#00e5ff', 0.5)).toBe('rgba(0,229,255,0.5)');
    expect(thermalColor(20)).toBe('rgb(40,70,255)');
    expect(thermalColor(200)).toBe('rgb(255,0,170)');
  });
});

describe('Snapshot-Normalisierung', () => {
  it('ergänzt fehlende Listen ohne Werte zu erfinden', () => {
    const s = normalize({ systemId: 'a', systemName: 'b', timestamp: '', isDemo: false, sequence: 1, cpu: { name: 'x' } } as unknown as Snapshot);
    expect(s.gpus).toEqual([]);
    expect(s.cpu?.cores).toEqual([]);
    expect(s.cpu?.load).toBeUndefined();
  });
});
