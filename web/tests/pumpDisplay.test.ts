import { describe, expect, it } from 'vitest';
import { pumpValuesFrom } from '../src/rt/pumpDisplay';

describe('Pumpendisplay – Werte nur aus echten Sensoren', () => {
  it('ordnet CPU-Temperatur, „CPU Fan“ und „Pump Fan“ zu', () => {
    const v = pumpValuesFrom({ cpu: { packageTemp: 60.9 }, board: { fans: [{ name: 'CPU Fan', rpm: 1272 }, { name: 'Pump Fan', rpm: 2591 }, { name: 'System Fan #3', rpm: 1115 }] } });
    expect(v).toEqual({ temp: 60.9, fan: 1272, pump: 2591 });
  });
  it('lässt fehlende Werte leer statt zu schätzen', () => {
    expect(pumpValuesFrom({ cpu: {}, board: { fans: [{ name: 'System Fan #1', rpm: 0 }] } })).toEqual({ temp: null, fan: null, pump: null });
    expect(pumpValuesFrom(null)).toEqual({ temp: null, fan: null, pump: null });
  });
  it('verwechselt System-Lüfter nicht mit dem CPU-Lüfter', () => {
    expect(pumpValuesFrom({ board: { fans: [{ name: 'System Fan #1', rpm: 900 }] } }).fan).toBeNull();
  });
});
