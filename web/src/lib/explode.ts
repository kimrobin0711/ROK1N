// Interaktive Explosion: Geometrie aus dem gerenderten Modell (Kamera, Bauteilgruppen, Montagepunkte, Kabelkurven).
// Jede Bauteilgruppe ist eine eigene Ebene mit Farbe, Tiefe und Normalen. Bewegt wird sie entlang ihres echten 3D-Versatzes:
// Bildlage und Maßstab folgen aus der Kameraprojektion, die Tiefe pro Pixel verschiebt sich mit – keine Bildüberblendung.
export type V3 = [number, number, number];
export interface XGroup {
  g: string; label: string; parent: string | null; d: V3; c: V3; lo: V3; hi: V3; mount: V3[]; near: string[]; fans: number[];
  crop: [number, number, number, number]; at: [number, number]; check: [number, number, number]; hasLight: number[];
}
export interface XCable { n: string; a: string; b: string; r: number; mat: string; pts: V3[]; s: number[] }
export interface XMan {
  version: number; w: number; h: number; aw: number; ah: number; baseScale: number; zmin: number; zmax: number;
  cam: { mw: number[][]; lens: number; sensor: number; fit: string; shift: [number, number] };
  config: { style: string; aio: boolean; radPos: string; radiator: number; ram: number; gpuMount: string };
  files: { ctx: string; iso: string; geo: string; lid: string; L: string[] };
  lights: { fan: number; tex: number; ch: number; scale: number }[];
  groups: XGroup[]; cables: XCable[];
}

/** Projektion wie in Blender: Kamera blickt entlang −Z, Brennweite relativ zur Sensorbreite (Querformat). */
export function projector(man: XMan) {
  const m = man.cam.mw; const t: V3 = [m[0][3], m[1][3], m[2][3]];
  const W = man.w, H = man.h; const horiz = man.cam.fit === 'VERTICAL' ? false : man.cam.fit === 'HORIZONTAL' ? true : W >= H;
  const f = man.cam.lens / man.cam.sensor * (horiz ? W : H); const big = horiz ? W : H;
  return (p: V3): V3 => {
    const d = [p[0] - t[0], p[1] - t[1], p[2] - t[2]];
    const x = m[0][0] * d[0] + m[1][0] * d[1] + m[2][0] * d[2], y = m[0][1] * d[0] + m[1][1] * d[1] + m[2][1] * d[2], z = m[0][2] * d[0] + m[1][2] * d[1] + m[2][2] * d[2];
    const depth = -z;
    return [W / 2 + man.cam.shift[0] * big + f * x / depth, H / 2 - man.cam.shift[1] * big - f * y / depth, depth];
  };
}
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale3 = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dist3 = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Gesamtversatz je Gruppe: eigener Versatz × eigener Grad + Versatz der übergeordneten Gruppen (Montagekette). */
export function offsets(man: XMan, e: Record<string, number>): Record<string, V3> {
  const by = Object.fromEntries(man.groups.map(g => [g.g, g])); const out: Record<string, V3> = {};
  const get = (g: string): V3 => {
    if (out[g]) return out[g]; const q = by[g]; if (!q) return [0, 0, 0];
    const own = scale3(q.d, Math.max(0, Math.min(1, e[g] ?? 0))); return (out[g] = q.parent ? add(get(q.parent), own) : own);
  };
  for (const g of man.groups) get(g.g);
  return out;
}

/** Bildtransformation je Ebene: P0 geschlossen, P1 aktuell, Maßstab aus der Tiefe, Tiefenversatz. */
export interface LayerXf { p0: [number, number]; p1: [number, number]; s: number; dz: number; depth: number }
export function layerXf(man: XMan, proj: ReturnType<typeof projector>, off: Record<string, V3>): Record<string, LayerXf> {
  const out: Record<string, LayerXf> = {};
  for (const g of man.groups) {
    const a = proj(g.c), b = proj(add(g.c, off[g.g] ?? [0, 0, 0]));
    out[g.g] = { p0: [a[0], a[1]], p1: [b[0], b[1]], s: a[2] / b[2], dz: b[2] - a[2], depth: b[2] };
  }
  return out;
}
/** Bildrechteck einer Ebene in ihrer aktuellen Lage (Bildpixel) */
export function layerRect(g: XGroup, x: LayerXf): [number, number, number, number] {
  const [cx, cy, cw, ch] = g.crop; const k = x.s;
  const X = (u: number) => x.p1[0] + (u - x.p0[0]) * k, Y = (v: number) => x.p1[1] + (v - x.p0[1]) * k;
  return [X(cx), Y(cy), X(cx + cw), Y(cy + ch)];
}

/** Abstand einer Gruppe zu ihren Nachbarn (m): bestimmt, wie viel Verbund-Licht (Schatten, Lichtschein) noch gilt. */
export function separation(off: Record<string, V3>, g: XGroup) {
  let m = Infinity;
  for (const n of g.near) if (off[n]) m = Math.min(m, dist3(off[g.g], off[n]));
  return m === Infinity ? 1 : m;
}
/** Licht eines Lüfters auf einer fremden Gruppe nimmt mit dem Abstand der beiden Gruppen ab. */
export function spill(man: XMan, off: Record<string, V3>, g: string, fan: number) {
  const owner = man.groups.find(q => q.fans.includes(fan)); if (!owner || owner.g === g) return 1;
  return Math.exp(-dist3(off[g] ?? [0, 0, 0], off[owner.g] ?? [0, 0, 0]) / 0.03);
}

/** Kabel/Schlauch: Endpunkte folgen ihren Anschlüssen, dazwischen weich verteilt (Tangenten an den Steckern bleiben erhalten). */
export function cablePoints(c: XCable, off: Record<string, V3>): V3[] {
  const A = off[c.a] ?? [0, 0, 0], B = off[c.b] ?? [0, 0, 0];
  return c.pts.map((p, i) => { const s = c.s[i]; const w = s * s * (3 - 2 * s); return [p[0] + A[0] * (1 - w) + B[0] * w, p[1] + A[1] * (1 - w) + B[1] * w, p[2] + A[2] * (1 - w) + B[2] * w]; });
}

/** Reihenfolge der Demontage (Zusammenbau rückwärts) und Zeitfenster je Bauteil */
export const DISASSEMBLY = ['glass_side', 'glass_front', 'intake', 'rear', 'radfans', 'radiator', 'gpu', 'ram', 'cpu', 'board', 'psu'];
export function sequenceE(man: XMan, T: number): Record<string, number> {
  const seq = DISASSEMBLY.filter(g => man.groups.some(q => q.g === g)); const n = seq.length; const dur = 0.28; const st = n > 1 ? (1 - dur) / (n - 1) : 0;
  const e: Record<string, number> = { shell: 0 };
  seq.forEach((g, i) => { const k = Math.max(0, Math.min(1, (T - i * st) / dur)); e[g] = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2; });
  return e;
}

/** Hüllquader in mm (Modell) – als Bauteilinformation im Blueprint */
export function dimsMM(g: XGroup) { return [g.hi[0] - g.lo[0], g.hi[1] - g.lo[1], g.hi[2] - g.lo[2]].map(v => Math.round(v * 1000)); }

/** Wärmefarbe nur aus einem echten Messwert (30 °C kühl … 90 °C heiß) */
export function heatRGB(t: number): [number, number, number] {
  const k = Math.max(0, Math.min(1, (t - 30) / 60));
  const stops: [number, number, number, number][] = [[0, 0.15, 0.55, 1.0], [0.35, 0.1, 0.9, 0.75], [0.6, 1.0, 0.82, 0.2], [0.8, 1.0, 0.45, 0.1], [1, 1.0, 0.12, 0.1]];
  for (let i = 1; i < stops.length; i++) if (k <= stops[i][0]) { const a = stops[i - 1], b = stops[i]; const u = (k - a[0]) / (b[0] - a[0]); return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u]; }
  return [1, 0.12, 0.1];
}
