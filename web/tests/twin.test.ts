import { describe, expect, it } from 'vitest';
import { NAMEPLATE } from '../src/lib/nameplate';
import { matchTwin, fanName, type TwinRegistry } from '../src/lib/twin';
import { resolvePkg } from '../src/lib/twinActive';
import variantsRaw from '../public/twin/variants.json';

import raw from '../public/twin/registry.json';
const reg = raw as unknown as TwinRegistry;
const files = new Set(Object.keys(import.meta.glob('../public/photo/**/*.{webp,png,json}')).map(k => k.replace('../public/', '')));

describe('Digitaler Zwilling – Registry', () => {
  it('jede Komponente hat ID, Art, Status und eindeutige ID', () => {
    const ids = new Set<string>();
    for (const c of reg.components) { expect(c.id).toBeTruthy(); expect(c.kind).toBeTruthy(); expect(['ready', 'planned']).toContain(c.status); expect(ids.has(c.id)).toBe(false); ids.add(c.id); }
  });
  it('fertige Modelle verweisen auf vorhandene Asset-Pakete', () => {
    for (const c of reg.components.filter(x => x.status === 'ready')) for (const v of Object.values(c.views ?? {})) {
      for (const f of Object.values(c.layers ?? {})) expect(files.has(`${v}${f}`), `${v}${f}`).toBe(true);
    }
  });
  it('erkennt die HyperX Alloy Origins, aber kein fremdes Gerät', () => {
    expect(matchTwin(reg, 'HyperX Alloy Origins', 'Keyboard')?.id).toBe('kb.hyperx-alloy-origins-de');
    expect(matchTwin(reg, 'Simulierte Tastatur (QWERTZ)', 'Keyboard')).toBeUndefined();
    expect(matchTwin(reg, 'Corsair MM700 RGB', 'Mousemat')?.id).toBe('mat.corsair-mm700');
  });
  it('G9: Beleuchtung als nicht steuerbar gekennzeichnet', () => {
    expect(reg.components.find(c => c.kind === 'Monitor')?.lighting?.type).toBe('none');
  });
});

import { fanSlots, segmentColors, zoneColors } from '../src/lib/twin';
describe('Digitaler Zwilling – Farbzuordnung', () => {
  const fanDev = { id: 'f', type: 'Fan', inCase: true, zones: [{ name: 'JRAINBOW1', start: 0, count: 24 }],
    leds: Array.from({ length: 24 }, (_, i) => [i, `LED ${i}`, 'JRAINBOW1', 0, 0, Math.floor(i / 12), (i % 12) / 12] as [number, string, string, number, number, number, number]) };
  it('Lüfter-Einrichtung: zwei Lüfter vorne → Modell-Lüfter 0 und 1', () => {
    const s = fanSlots({ devices: [fanDev], settings: { fanChannels: [{ deviceId: 'f', zone: 'JRAINBOW1', fanCount: 2, mirrored: false, position: 'front' }] } });
    expect(s[0]?.leds).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]); expect(s[1]?.leds[0]).toBe(12); expect(s[3]?.assumed).toBe(true); expect(s[0]?.assumed).toBeUndefined();
  });
  it('Seitlich und Radiator: seitliche Lüfter 0/1, Radiator 4/5, ohne Einrichtung ohne Platz 2', () => {
    const s = fanSlots({ devices: [fanDev], settings: { fanChannels: [{ deviceId: 'f', zone: 'JRAINBOW1', fanCount: 2, mirrored: false, position: 'radiator' }] } });
    expect(s[4]?.leds[0]).toBe(0); expect(s[5]?.leds[0]).toBe(12); expect(s[0]?.assumed).toBe(true);
    const big = { ...fanDev, leds: Array.from({ length: 72 }, (_, i) => [i, `LED ${i}`, 'JRAINBOW1', 0, 0, Math.floor(i / 12), (i % 12) / 12] as [number, string, string, number, number, number, number]) };
    const auto = fanSlots({ devices: [big], settings: { fanChannels: [] } });
    expect(auto[2]).toBeNull(); expect(auto[3]?.leds[0]).toBe(24);
  });
  it('Segmentfarben folgen der Ringposition', () => {
    const rgb = new Uint8Array(24 * 3); rgb[3 * 3] = 255;                  // LED 3 (Ring 0,25 = rechts) rot
    const s = fanSlots({ devices: [fanDev], settings: { fanChannels: [{ deviceId: 'f', zone: 'JRAINBOW1', fanCount: 2, mirrored: false, position: 'front' }] } });
    const seg = segmentColors(s[0], rgb, 24)!; expect(seg[6][0]).toBe(255); expect(seg[0][0]).toBe(0);
  });
  it('Mauspad-Zonen nach Namen, sonst nach Lage', () => {
    const mat = { leds: [[0, 'L', 'Left', 0.1, 0.5], [1, 'R', 'Right', 0.9, 0.5]] as [number, string, string, number, number][] };
    const rgb = new Uint8Array([10, 20, 30, 200, 100, 0]);
    expect(zoneColors(mat, rgb, [{ match: ['^left$'] }, { match: ['^right$'] }, { match: ['logo'] }])).toEqual([[10, 20, 30], [200, 100, 0], null]);
    const sim = { leds: [[0, 'LED 1', 'Rand', 0.2, 0], [1, 'LED 2', 'Rand', 0.8, 0]] as [number, string, string, number, number][] };
    expect(zoneColors(sim, rgb, [{ match: ['^left$'], side: 'left' }, { match: ['^right$'], side: 'right' }])).toEqual([[10, 20, 30], [200, 100, 0]]);
  });
});


describe('Digitaler Zwilling – zentrale Engine 1.20', () => {
  const dev = (id: string, n: number) => ({ id, name: id, type: 'Fan', inCase: true, zones: [{ name: 'Z', start: 0, count: n * 8 }], leds: Array.from({ length: n * 8 }, (_, i) => [i, 'l', 'Z', 0, 0, Math.floor(i / 8), i % 8]) });
  it('Lüfternamen folgen der Konfiguration', () => {
    expect(fanName(1)).toBe('Lüfter seitlich unten');
    const tower = { 0: { pos: 'front' }, 1: { pos: 'front' }, 2: { pos: 'front' }, 3: { pos: 'rear' }, 4: { pos: 'top' }, 5: { pos: 'top' }, 6: { pos: 'top' } };
    expect(fanName(1, tower)).toBe('Lüfter vorne Mitte'); expect(fanName(6, tower)).toBe('Lüfter oben vorne'); expect(fanName(3, tower)).toBe('Lüfter hinten');
    expect(fanName(6, { 0: { pos: 'front' }, 6: { pos: 'cooler' } })).toBe('CPU-Kühlerlüfter');
  });
  it('ohne Einrichtung werden nur beleuchtete Lüfter des Modells belegt', () => {
    const st = { devices: [dev('a', 4)], settings: { fanChannels: [] } } as never;
    const slots = fanSlots(st, { 0: { pos: 'front' }, 1: { pos: 'front' }, 3: { pos: 'rear', type: 'minimal' }, 6: { pos: 'cooler' } });
    expect(slots.map(x => !!x)).toEqual([true, true, false, false, false, false, true]);
  });
  it('Einrichtung „oben“ landet beim Luftkühler auf dem Kühlerlüfter', () => {
    const st = { devices: [dev('a', 1)], settings: { fanChannels: [{ deviceId: 'a', zone: 'Z', fanCount: 1, mirrored: true, position: 'top' }] } } as never;
    expect(fanSlots(st, { 0: { pos: 'front' }, 6: { pos: 'cooler' } })[6]).not.toBeNull();
  });
  it('aktiver Satz: Standard, Variante, eigener Cache', () => {
    const v = (variantsRaw as { variants: never[] }).variants;
    expect(resolvePkg('default', 'cinematic', v, {}).pkg).toBe('./photo/case-v1/cinematic/');
    expect(resolvePkg('variant:tower-white', 'editor', v, {}).pkg).toBe('./photo/var-tower/editor/');
    expect(resolvePkg('variant:tower-white', 'desk', v, {}).own).toBe(false);
    expect(resolvePkg('cache:abc', 'cinematic', v, { abc: ['cinematic'] }).pkg).toBe('/twin-cache/abc/cinematic/');
    expect(resolvePkg('variant:gibtsnicht', 'cinematic', v, {}).pkg).toBe('./photo/case-v1/cinematic/');
  });
  it('vorgerenderte Varianten haben ihre Pakete', () => {
    for (const x of (variantsRaw as { variants: { pkg: Record<string, string> }[] }).variants)
      for (const p of Object.values(x.pkg)) expect(files.has(`${p.replace('./', '')}manifest.json`), p).toBe(true);
  });
});

describe('Darstellungsmodi', () => {
  it('Schreibtisch und PC bringen je Modus ein eigenes Lichtset mit', async () => {
    // @ts-expect-error Node-Modul nur im Testlauf vorhanden
    const fs = await import('node:fs');
    for (const p of ['desk-v2/cinematic', 'case-v1/cinematic', 'case-v1/editor']) {
      const man = JSON.parse(fs.readFileSync(`public/photo/${p}/manifest.json`, 'utf8'));
      expect(Object.keys(man.looks).sort()).toEqual(['cinematic', 'immersive']);
      for (const l of Object.values(man.looks) as { base: string; scale: number; open?: string }[]) {
        expect(l.scale).toBeGreaterThan(0); expect(fs.existsSync(`public/photo/${p}/${l.base}`)).toBe(true);
        if (man.open) expect(fs.existsSync(`public/photo/${p}/${l.open}`)).toBe(true);
      }
    }
  });
});

describe('Kühlschläuche', () => {
  it('laufen vor dem RAM vorbei, nicht hindurch', async () => {
    // @ts-expect-error Node-Modul nur im Testlauf vorhanden
    const fs = await import('node:fs');
    const d = JSON.parse(fs.readFileSync('public/photo/rt/case-v1/case.json', 'utf8')) as { cables: { n: string; r: number; pts: number[][] }[]; groups: Record<string, { lo: number[]; hi: number[] }> };
    const { lo, hi } = d.groups.ram; const tubes = d.cables.filter(c => c.n.startsWith('tube')); expect(tubes).toHaveLength(2);
    for (const t of tubes) for (const p of t.pts) {
      const dist = Math.hypot(...[0, 1, 2].map(k => Math.max(lo[k] - p[k], 0, p[k] - hi[k])));
      expect(dist, `${t.n} ${p}`).toBeGreaterThan(t.r + 0.003);   // mindestens 3 mm Luft
    }
  });
});

describe('Explosionsansicht', () => {
  it('hat einen endlichen Tiefenbereich (sonst ist die Verdeckung der Teile und Schläuche zufällig)', async () => {
    // @ts-expect-error Node-Modul nur im Testlauf vorhanden
    const fs = await import('node:fs');
    const d = JSON.parse(fs.readFileSync('public/photo/case-v1/explode/xmanifest.json', 'utf8')); expect(d.zmax - d.zmin).toBeGreaterThan(0.1); expect(d.zmax).toBeLessThan(10);
  });
});

describe('Namensschild', () => {
  it('liegt vollständig auf der Fußplatte und passt perspektivisch ins Schreibtischfoto', async () => {
    // @ts-expect-error Node-Modul nur im Testlauf vorhanden
    const fs = await import('node:fs');
    const N = NAMEPLATE; expect(N.x + N.w / 2).toBeLessThan(0.158); expect(N.y - N.h / 2).toBeGreaterThan(-0.096); expect(N.z).toBeGreaterThan(0.011);
    const man = JSON.parse(fs.readFileSync('public/photo/desk-v2/cinematic/manifest.json', 'utf8')) as { nameplate: number[][]; boxes: Record<string, number[]> }; const q = man.nameplate; expect(q).toHaveLength(4);
    const b = man.boxes['4']; for (const [x, y, d] of q) { expect(x).toBeGreaterThan(b[0]); expect(x).toBeLessThan(b[2]); expect(y).toBeGreaterThan(b[1]); expect(y).toBeLessThan(b[3]); expect(d).toBeGreaterThan(1); }
    expect(q[1][0]).toBeGreaterThan(q[0][0]); expect(q[3][1]).toBeGreaterThan(q[0][1]); expect(q[3][2]).toBeLessThan(q[0][2]);   // lesbar von vorn, Vorderkante näher
  });
});
