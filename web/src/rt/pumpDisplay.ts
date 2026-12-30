/**
 * Pumpendisplay der Systemtreff ITS-240C Phaser LCD, nachgebaut nach Fotos und Videos des Benutzers.
 * Mitte: Temperatur (Sieben-Segment). Außen: FANRPM – Segmente leuchten nur bis zum aktuellen Wert.
 * Innen: PUMP SPEED – ebenso. Unten zwei feste Bögen mit Beschriftung.
 * Es werden nur übergebene Messwerte gezeichnet; fehlt ein Wert, bleiben Segmente dunkel und die Mitte zeigt „--“.
 */
export interface PumpDisplayValues { temp?: number | null; fan?: number | null; pump?: number | null }

const BLUE = '#2f95f0', YEL = '#f3b52f', RED = '#ec4a4a', TXT = '#dfe9f2';
// Skalen nach Foto: Wert, Winkel der Segmentmitte (Grad, mathematisch, 0 = rechts), Farbe
const FAN: [number, number, string][] = [[200, -118, BLUE], [300, -143, BLUE], [400, -168, BLUE], [600, 167, YEL], [800, 142, YEL], [1000, 117, YEL], [1200, 92, YEL], [1400, 67, RED], [1600, 42, RED]];
const PUMP: [number, number, string][] = [[500, -126, BLUE], [700, -148, BLUE], [900, -170, BLUE], [1100, 168, YEL], [1300, 146, YEL], [1500, 124, YEL], [1700, 102, YEL], [1900, 80, RED], [2100, 58, RED], [2300, 36, RED], [2500, 14, RED]];
const rad = (d: number) => (d * Math.PI) / 180;

function band(c: CanvasRenderingContext2D, cx: number, cy: number, r0: number, r1: number, a0: number, a1: number, col: string) {
  // Winkel mathematisch (y nach oben) → Canvas (y nach unten): Vorzeichen tauschen
  c.beginPath(); c.arc(cx, cy, r1, -rad(a0), -rad(a1), a1 > a0); c.arc(cx, cy, r0, -rad(a1), -rad(a0), a1 <= a0); c.closePath();
  c.fillStyle = col; c.fill();
}
function label(c: CanvasRenderingContext2D, cx: number, cy: number, r: number, a: number, t: string, px: number) {
  const x = cx + Math.cos(rad(a)) * r, y = cy - Math.sin(rad(a)) * r;
  c.save(); c.translate(x, y); c.rotate(-rad(a) + Math.PI / 2);   // tangential, Oberkante zur Mitte (wie am Gerät)
  c.font = `500 ${px}px "Segoe UI", Arial, sans-serif`; c.fillStyle = TXT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, 0, 0); c.restore();
}
// Sieben-Segment-Ziffer
const SEG: Record<string, string> = { '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g' };
function digit(c: CanvasRenderingContext2D, ch: string, x: number, y: number, w: number, h: number) {
  const t = w * 0.2, on = SEG[ch] ?? ''; const hh = h / 2;
  const seg: Record<string, [number, number, number, number]> = {
    a: [x + t * 0.6, y, w - t * 1.2, t], g: [x + t * 0.6, y + hh - t / 2, w - t * 1.2, t], d: [x + t * 0.6, y + h - t, w - t * 1.2, t],
    f: [x, y + t * 0.6, t, hh - t * 0.9], b: [x + w - t, y + t * 0.6, t, hh - t * 0.9], e: [x, y + hh + t * 0.3, t, hh - t * 0.9], c: [x + w - t, y + hh + t * 0.3, t, hh - t * 0.9],
  };
  c.fillStyle = '#e9f5ff'; c.shadowColor = 'rgba(150,200,255,.55)'; c.shadowBlur = w * 0.12;
  for (const s of on) { const [a, b, cw, ch2] = seg[s]; c.fillRect(a, b, cw, ch2); }
  c.shadowBlur = 0;
}

export function drawPumpDisplay(c: CanvasRenderingContext2D, v: PumpDisplayValues) {
  const S = c.canvas.width, cx = S / 2, cy = S / 2, R = S / 2;
  c.fillStyle = '#020203'; c.fillRect(0, 0, S, S);
  const ok = (n?: number | null) => n != null && Number.isFinite(n);
  // FANRPM außen: Segmentbreite 22°, Lücke 3°
  for (const [val, a, col] of FAN) { if (!ok(v.fan) || (v.fan as number) < val) break; band(c, cx, cy, R * 0.8, R * 0.92, a + 11, a - 11, col); label(c, cx, cy, R * 0.72, a, String(val), S * 0.042); }
  // PUMP SPEED innen
  for (const [val, a, col] of PUMP) { if (!ok(v.pump) || (v.pump as number) < val) break; band(c, cx, cy, R * 0.6, R * 0.655, a + 10, a - 10, col); label(c, cx, cy, R * 0.54, a, String(val), S * 0.032); }
  // feste Bögen unten mit Beschriftung
  band(c, cx, cy, R * 0.8, R * 0.865, -36, -104, BLUE); band(c, cx, cy, R * 0.6, R * 0.63, -48, -112, BLUE);
  c.font = `600 ${S * 0.05}px "Segoe UI", Arial, sans-serif`; c.fillStyle = TXT; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('FANRPM', cx, cy + R * 0.69);
  c.font = `500 ${S * 0.034}px "Segoe UI", Arial, sans-serif`; c.fillText('PUMP  SPEED', cx + R * 0.05, cy + R * 0.5);
  // Temperatur
  const t = ok(v.temp) ? String(Math.round(Math.max(0, Math.min(99, v.temp as number)))) : '--';
  const w = R * 0.2, h = R * 0.34, gap = R * 0.06, x0 = cx - (t.length * w + (t.length - 1) * gap) / 2 - R * 0.04, y0 = cy - h / 2;
  [...t].forEach((ch, i) => digit(c, ch, x0 + i * (w + gap), y0, w, h));
  c.font = `500 ${S * 0.06}px "Segoe UI", Arial, sans-serif`; c.fillStyle = '#e9f5ff'; c.textAlign = 'left';
  c.fillText('°C', x0 + t.length * (w + gap) - gap + R * 0.04, cy + h * 0.22);
}

/** Werte aus dem Snapshot: CPU-Temperatur und die Mainboard-Anschlüsse „CPU Fan“ (Radiatorlüfter) und „Pump Fan“. */
export function pumpValuesFrom(s: { cpu?: { packageTemp?: number }; board?: { fans: { name: string; rpm?: number }[] } } | null | undefined): PumpDisplayValues {
  const f = s?.board?.fans ?? [];
  const by = (re: RegExp) => { const x = f.find(q => re.test(q.name)); return x?.rpm ?? null; };
  return { temp: s?.cpu?.packageTemp ?? null, fan: by(/^cpu\s*fan/i), pump: by(/pump/i) };
}
