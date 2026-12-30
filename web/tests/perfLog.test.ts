import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/lib/store', () => ({ store: { snapshot: undefined } }));
import { summarize } from '../src/lib/perfLog';

describe('Leistungsmessung', () => {
  it('fasst je Ansicht zusammen und lässt fehlende Werte leer', () => {
    const rows = summarize([
      { route: '/thermal', fps: 60, twinMs: 2, twinPerSec: 30, agentCpu: 1, cpuLoad: 10, gpuLoad: 20 },
      { route: '/thermal', fps: 50, twinMs: 4, twinPerSec: 20, agentCpu: 3, cpuLoad: 12, gpuLoad: undefined },
      { route: '/', fps: 60, twinPerSec: 0 },
    ]);
    const t = rows.find(r => r.route === '/thermal')!;
    expect(t.secs).toBe(2); expect(t.fps).toBe(55); expect(t.twinMs).toBe(3); expect(t.agentCpu).toBe(2); expect(t.gpuLoad).toBe(20); expect(t.fpsMin).toBe(50);
    expect(rows.find(r => r.route === '/')!.twinMs).toBeUndefined();
  });
});
