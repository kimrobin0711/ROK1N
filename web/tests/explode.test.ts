import { describe, it, expect } from 'vitest';
import { projector, offsets, cablePoints, sequenceE, layerXf, type XMan } from '../src/lib/explode';
import man from '../public/photo/case-v1/explode/xmanifest.json';
const M = man as unknown as XMan;
describe('Interaktive Explosion', () => {
  it('Projektion stimmt mit Blender überein (≤ 0,5 px)', () => {
    const p = projector(M);
    for (const g of M.groups) { const q = p(g.c); expect(Math.abs(q[0] - g.check[0])).toBeLessThan(0.5); expect(Math.abs(q[1] - g.check[1])).toBeLessThan(0.5); expect(Math.abs(q[2] - g.check[2])).toBeLessThan(0.002); }
  });
  it('Versatz folgt der Montagekette (Grafikkarte bewegt sich mit dem Mainboard)', () => {
    const o = offsets(M, { board: 1, gpu: 0 }); const b = M.groups.find(g => g.g === 'board')!;
    expect(o.gpu).toEqual(o.board); expect(o.board).toEqual(b.d);
    const z = offsets(M, {}); for (const g of M.groups) expect(z[g.g]).toEqual([0, 0, 0]);
  });
  it('geschlossen: jede Ebene liegt exakt an ihrer gerenderten Stelle', () => {
    const x = layerXf(M, projector(M), offsets(M, {}));
    for (const g of M.groups) { expect(x[g.g].s).toBeCloseTo(1, 6); expect(x[g.g].dz).toBeCloseTo(0, 6); expect(x[g.g].p1[0]).toBeCloseTo(x[g.g].p0[0], 6); }
  });
  it('Kabel bleiben an beiden Anschlüssen (keine losen Enden)', () => {
    const e = Object.fromEntries(M.groups.map(g => [g.g, 1])); const o = offsets(M, e);
    for (const c of M.cables) {
      const p = cablePoints(c, o); const a = o[c.a], b = o[c.b];
      for (let k = 0; k < 3; k++) { expect(p[0][k]).toBeCloseTo(c.pts[0][k] + a[k], 6); expect(p[p.length - 1][k]).toBeCloseTo(c.pts[c.pts.length - 1][k] + b[k], 6); }
    }
    expect(M.cables.length).toBeGreaterThan(0);
  });
  it('Demontage-Ablauf: Glas zuerst, Gehäuse bleibt stehen, am Ende alles ausgebaut', () => {
    const e0 = sequenceE(M, 0.12); expect(e0.glass_side).toBeGreaterThan(0); expect(e0.board ?? 0).toBe(0);
    const e1 = sequenceE(M, 1); for (const g of M.groups) if (g.g !== 'shell') expect(e1[g.g]).toBeCloseTo(1, 5); expect(e1.shell).toBe(0);
  });
});
