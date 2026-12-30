// LED-Streifen hinter dem Monitor: Lage jeder LED (gleiche Regeln wie StripGeometry im Server) und Farben je Bildabschnitt.
import type { AmbientState, StripConfig } from './ambient';

export interface StripPt { edge: 'left' | 'top' | 'right' | 'bottom'; mx: number; my: number }

/** LED k der Zone → Lage am Monitor (mx 0 links … 1 rechts, my 0 oben … 1 unten); null ohne Kante */
export function stripLayout(c: StripConfig, count: number): (StripPt | null)[] {
  const res: (StripPt | null)[] = new Array(Math.max(0, count)).fill(null); let k = 0;
  for (const e of c.edges) {
    const n = Math.max(0, e.leds);
    for (let j = 0; j < n && k < res.length; j++, k++) {
      let t = (j + 0.5) / n; if (e.reverse) t = 1 - t;
      const h = (x: number) => mirrorMode(c) === 'lr' ? 0.5 + 0.5 * x : x;   // gespiegelt: oben/unten nur die rechte Hälfte
      res[k] = e.edge === 'left' ? { edge: 'left', mx: 0, my: 1 - t } : e.edge === 'right' ? { edge: 'right', mx: 1, my: t } : e.edge === 'bottom' ? { edge: 'bottom', mx: h(1 - t), my: 1 } : { edge: 'top', mx: h(t), my: 0 };
    }
  }
  return res;
}

/** Spiegelbild (zweiter Streifen am selben Signal) */
export type MirrorMode = '' | 'lr' | 'tb' | 'tb-rev';
export const mirrorMode = (c: StripConfig): MirrorMode => !c.mirror ? '' : c.mirrorMode === 'tb' || c.mirrorMode === 'tb-rev' ? c.mirrorMode : 'lr';
const flipLR = (e: StripPt['edge']): StripPt['edge'] => e === 'left' ? 'right' : e === 'right' ? 'left' : e;
const flipTB = (e: StripPt['edge']): StripPt['edge'] => e === 'top' ? 'bottom' : e === 'bottom' ? 'top' : e;
export const mirrorPt = (p: StripPt, m: MirrorMode = 'lr'): StripPt =>
  m === 'tb' ? { edge: flipTB(p.edge), mx: p.mx, my: 1 - p.my } : m === 'tb-rev' ? { edge: flipLR(flipTB(p.edge)), mx: 1 - p.mx, my: 1 - p.my } : { edge: flipLR(p.edge), mx: 1 - p.mx, my: p.my };
/** Alle sichtbaren Lichtpunkte einer Zone: k = LED in der Zone; bei gespiegelten Streifen jede LED zweimal */
export function stripPoints(c: StripConfig, count: number): { k: number; pt: StripPt }[] {
  const out: { k: number; pt: StripPt }[] = [];
  stripLayout(c, count).forEach((pt, k) => { if (!pt) return; out.push({ k, pt }); const m = mirrorMode(c); if (m) out.push({ k, pt: mirrorPt(pt, m) }); });
  return out;
}

/** Alle Streifen-LEDs mit Lage und aktueller Farbe (aus dem zuletzt gesendeten Bild) */
export function stripLeds(st: AmbientState, frame?: Record<string, ArrayLike<number>>) {
  const out: { cfg: StripConfig; pt: StripPt; rgb: [number, number, number]; index: number }[] = [];
  for (const c of st.settings.strips ?? []) {
    const d = st.devices.find(x => x.id === c.deviceId); const z = d?.zones.find(q => q.name === c.zone); if (!d || !z) continue;
    const col = frame?.[d.id];
    stripPoints(c, z.count).forEach(({ k, pt }) => { const i = z.start + k; out.push({ cfg: c, pt, index: i, rgb: col && col.length >= i * 3 + 3 ? [col[i * 3], col[i * 3 + 1], col[i * 3 + 2]] : [0, 0, 0] }); });
  }
  return out;
}

/** Durchschnittsfarbe der Streifen-LEDs in einem Abschnitt einer Kante (a…b entlang mx bzw. my) – für die gerenderten Lichtpässe */
export function stripSegmentColor(st: AmbientState, frame: Record<string, ArrayLike<number>> | undefined, edge: string, a: number, b: number): number[] | null {
  let n = 0; const s = [0, 0, 0];
  for (const l of stripLeds(st, frame)) {
    if (l.pt.edge !== edge) continue; const u = edge === 'left' || edge === 'right' ? l.pt.my : l.pt.mx;
    if (u < a || u >= b) continue; n++; s[0] += l.rgb[0]; s[1] += l.rgb[1]; s[2] += l.rgb[2];
  }
  return n ? s.map(v => v / n) : null;
}

/** LED-Zählung eines Streifens: adressierbare Positionen (Daten) und physische LEDs (bei paralleler Verkabelung zwei Leisten am selben Signal). */
export function stripLedCounts(c: StripConfig): { addressable: number; physical: number; copies: number; parallel: boolean } {
  const addressable = c.edges.reduce((a, e) => a + Math.max(0, e.leds), 0); const parallel = mirrorMode(c) !== ''; const copies = parallel ? 2 : 1;
  return { addressable, physical: addressable * copies, copies, parallel };
}
/** Anzeigetext, z. B. „160 LEDs physisch · 80 adressierbare Positionen (2 Leisten parallel)“ */
export function stripLedText(c: StripConfig): string {
  const n = stripLedCounts(c);
  return n.parallel ? `${n.physical} LEDs physisch · ${n.addressable} adressierbare Positionen (${n.copies} Leisten parallel)` : `${n.addressable} LEDs`;
}
