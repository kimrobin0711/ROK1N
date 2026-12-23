import { describe, expect, it } from 'vitest';
import { cpuLayout } from '../src/components/Hardware';
import type { CpuInfo } from '../src/lib/types';

const cpu = (name: string, cores: number, threads: number): CpuInfo => ({
  name, cores: Array.from({ length: cores }, (_, i) => ({ index: i })), threadLoads: Array(threads).fill(0), ccdTemps: [], logicalProcessors: threads, threadsPerCore: threads / cores,
});

describe('CPU-Schema', () => {
  it('7800X3D: ein CCD mit 3D V-Cache, 8 Kerne / 16 Threads', () => {
    expect(cpuLayout(cpu('AMD Ryzen 7 7800X3D', 8, 16))).toMatchObject({ cores: 8, ccds: 1, vcache: true, tpc: 2, threads: 16 });
  });
  it('16-Kerner: zwei CCDs', () => {
    expect(cpuLayout(cpu('AMD Ryzen 9 7950X', 16, 32)).ccds).toBe(2);
  });
  it('APU und Intel: monolithisch', () => {
    expect(cpuLayout(cpu('AMD Ryzen 7 8700G', 8, 16)).ccds).toBe(0);
    expect(cpuLayout(cpu('Intel Core i7-12700K', 12, 20)).ccds).toBe(0);
  });
});
