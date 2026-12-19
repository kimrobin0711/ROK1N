import { describe, expect, it } from 'vitest';
import { pcieState } from '../src/lib/pcie';
import type { GpuInfo } from '../src/lib/types';

const gpu = (gen: number, width: number, power: number, clock: number): GpuInfo => ({ id: 'g', fans: [], power, powerLimit: 220, coreClock: clock, pcie: { generation: gen, width, maxGeneration: 4, maxWidth: 16 } });

describe('PCIe-Verbindung', () => {
  it('Leerlauf mit x1 (echter Fall RTX 4070 SUPER: 30 W, 630 MHz, 31 % Desktop-Last) = Stromsparmodus', () => {
    expect(pcieState({ ...gpu(4, 1, 30, 630), load: 31 })).toBe('saving');
  });
  it('Leerlauf mit Gen1 = Stromsparmodus', () => expect(pcieState(gpu(1, 16, 25, 210))).toBe('saving'));
  it('unter Last reduziert = Hinweis', () => expect(pcieState(gpu(4, 4, 200, 2700))).toBe('reduced'));
  it('volle Verbindung', () => expect(pcieState(gpu(4, 16, 200, 2700))).toBe('full'));
});
