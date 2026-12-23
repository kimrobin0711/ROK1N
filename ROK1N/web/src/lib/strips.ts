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
      res[k] = e.edge === 'left' ? { edge: 'left', mx: 0, my: 1 - t } : e.edge === 'right' ? { edge: 'right', mx: 1, my: t } : e.edge === 'bottom' ? { edge: 'bottom', mx: 1 - t, my: 1 } : { edge: 'top', mx: t, my: 0 };
    }
  }
  return res;
}

/** Alle Streifen-LEDs mit Lage und aktueller Farbe (aus dem zuletzt gesendeten Bild) */
export function stripLeds(st: AmbientState, frame?: Record<string, ArrayLike<number>>) {
  const out: { cfg: StripConfig; pt: StripPt; rgb: [number, number, number]; index: number }[] = [];
  for (const c of st.settings.strips ?? []) {
    const d = st.devices.find(x => x.id === c.deviceId); const z = d?.zones.find(q => q.name === c.zone); if (!d || !z) continue;
    const lay = stripLayout(c, z.count); const col = frame?.[d.id];
    lay.forEach((pt, k) => { if (!pt) return; const i = z.start + k; out.push({ cfg: c, pt, index: i, rgb: col && col.length >= i * 3 + 3 ? [col[i * 3], col[i * 3 + 1], col[i * 3 + 2]] : [0, 0, 0] }); });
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
