import { drawNameplate, getNameplate } from '../../lib/nameplate';
import { useContext, useEffect, useRef, useState } from 'react';
import { ambient, type AmbientState } from '../../lib/ambient';
import { TwinFpsContext, twinPerf } from '../../lib/twinPerf';
import { stripSegmentColor } from '../../lib/strips';
import { fanSlots, fanName, segmentColors, zoneColors, type ManFans } from '../../lib/twin';
export { fanName };
import { getPreviewLight, getPvProfile, PV_PROFILES, type PvProfile } from './KeyboardPhoto';
import { drawPumpDisplay, type PumpDisplayValues } from '../../rt/pumpDisplay';
import { GLSL_COMMON, accentRGB, fitRect, fullscreenTri, glowBuffer, loadBitmap, lut3D, program, texture2D, glTracker, NOCACHE } from './photoGL';

/*
 * Digital Twin – Mehrkanal-Ansicht (Gehäuse, Gesamtansicht). Jeder Lichtpass ist ein Kanal (bis 12):
 *  keys: Tastenlicht × Farbe der Taste (Licht-ID je Pixel) · zone: Zonenlicht × Zonenfarbe · fan: Lüfterlicht × Farbe des Ringsegments
 *  (am Ring selbst) bzw. Mittelwert des Lüfters (Lichtschein im Gehäuse). Dazu Bildschirminhalt über die gerenderte UV.
 */
interface Light { kind: 'keys' | 'zone' | 'fan' | 'strip'; edge?: string; a?: number; b?: number; name: string; scale: number; gain: number; tex: number; ch: number; fan?: number; device?: string; zone?: { match?: string[]; side?: 'left' | 'right' | null } }
export interface TwinPart { cx: number; cy: number; bbox: number[]; px: number }
export interface TwinMan { kind?: string; /** Ecken des Namensschilds [px, py, Tiefe] im Bild */ nameplate?: [number, number, number][]; /** eigene Grundbilder je Darstellungsmodus (gleiche Kamera, eigenes Lichtset) */ looks?: Record<string, { base: string; scale: number; open?: string }>; open?: string; w: number; h: number; baseScale: number; bbox: number[]; boxes: Record<string, number[]>; lights: Light[]; files: string[]; uv?: string; pid?: string; parts?: Record<string, TwinPart>; fans?: Record<string, { cx: number; cy: number; r: number; pos?: string; dir?: string; type?: string; size?: number }>; keys?: { n: string; u: number; v: number }[]; segments: number }
type Man = TwinMan;
/** Sicht-Ebene (Thermal/Load): je Bauteil-Code Farbe und Status. measured=false → schraffiert, nicht eingefärbt. */
/** profile: 0 Präzise, 1 Cinematic, 2 Holografisch, 3 Blueprint · scan: Position der Scanlinie (0…1 der Bildbreite) oder undefiniert */
export interface Vision { tint: boolean; rgb?: boolean; opacity?: number; profile?: number; scan?: number; reveal?: number; /** Übergang real → holografisch: Lage der Scan-Ebene 0…1 über der Hardware */ morph?: number; parts: Record<number, { color?: number[] | null; measured: boolean; unconfirmed?: boolean; heat?: number }>; selected?: number | null }

const VS = `#version 300 es
in vec2 p; out vec2 uv; uniform vec4 uRect;
void main(){ vec2 s = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); uv = (s - uRect.xy) / uRect.zw; gl_Position = vec4(p,0.,1.); }`;
const FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D tBase, tL0, tL1, tL2, tL3, tL4, tLid, tUV, tScr, tBloom, tLut, tPid, tOpen, tShadow; uniform highp sampler3D tTone; uniform int uVision, uSel, uHotPart; uniform sampler2D tPart; uniform vec3 uAcc; uniform vec2 uPx; uniform float uOpac;
uniform int uN, uKind[15], uFan[15], uTex[15], uCh[15], uHasScr, uPass, uHasOpen, uSelFan, uHotFan; uniform float uS[15]; uniform vec3 uCol[15];
uniform float uBase, uStudio, uBloomAmt, uLed, uScr, uOpen, uRgbKeep, uPlatOn, uVig; uniform int uHot; uniform vec4 uPlatC, uPlatB; uniform vec2 uImg; uniform int uProfile; uniform float uScan, uReveal, uMorph; uniform vec2 uScanBox;
${GLSL_COMMON}
vec3 lutAt(int i){ return lin(texelFetch(tLut, ivec2(i, 0), 0).rgb); }
int pidAt(vec2 q){ return clamp(int(texelFetch(tPid, ivec2(clamp(q, 0., 0.9999) * vec2(textureSize(tPid, 0))), 0).r * 255. + 0.5), 0, 15); }
// Anteil Lüfterscheibe in der Umgebung (weiche Kante zwischen Scheibe und Leuchtring)
float discAt(vec2 q, int r){
  ivec2 sz = textureSize(tLid, 0), p = ivec2(q * vec2(sz)); float n = 0.;
  for (int i = 0; i < 9; i++) { vec2 l = texelFetch(tLid, clamp(p + ivec2(i % 3 - 1, i / 3 - 1) * 2, ivec2(0), sz - 1), 0).rg * 255.; n += (int(l.r + .5) == r && l.g > 24.5) ? 1. : 0.; }
  return n / 9.;
}
void main(){
  // außerhalb des Bildes: nur Plattform/Spiegelung (ohne Sprung, Werte werden mit 'ins' ausgeblendet)
  float ins = step(0., uv.x) * step(0., uv.y) * step(uv.x, 1.) * step(uv.y, 1.);
  vec2 cuv = clamp(uv, 0., 0.9999);
  // Übergang real ↔ holografisch: links der wandernden Ebene holografisch, rechts reales Material
  float mfx = mix(uScanBox.x, uScanBox.y, clamp(uMorph, 0., 1.)) + (uv.y - 0.5) * 0.10;
  float mm = uMorph < 0. ? 1. : (uMorph >= 0.999 ? 1. : (uMorph <= 0.001 ? 0. : 1. - smoothstep(mfx - 0.006, mfx + 0.006, uv.x)));
  vec3 L0 = texture(tL0, cuv).rgb, L1 = texture(tL1, cuv).rgb, L2 = texture(tL2, cuv).rgb, L3 = texture(tL3, cuv).rgb, L4 = texture(tL4, cuv).rgb;
  vec3 lid = texelFetch(tLid, ivec2(cuv * vec2(textureSize(tLid, 0))), 0).rgb * 255. * ins; int r = int(lid.r + 0.5), g = int(lid.g + 0.5), dev = int(lid.b + 0.5);
  vec3 light = vec3(0.); float disc = 0., df = r >= 10 ? discAt(cuv, r) : 0.;
  for (int i = 0; i < 15; i++) {
    if (i < uN) {
      int tx = uTex[i], ch = uCh[i], kd = uKind[i], fn = uFan[i];
      vec3 t = tx == 0 ? L0 : tx == 1 ? L1 : tx == 2 ? L2 : tx == 3 ? L3 : L4; float v = ch == 0 ? t.r : ch == 1 ? t.g : t.b; v = v * v * uS[i];
      vec3 c = uCol[i];
      if (kd == 2 && r == 10 + fn) v *= mix(1., 0.5, df);   // satte LED-Farbe statt ausgebleichter Fläche
      if (kd == 0) c = r == 1 ? lutAt((g - 1) / 2) : vec3(0.);
      else if (kd == 2 && r == 10 + fn && g >= 25) {   // Lüfterscheibe: Winkel in 192 Stufen → weicher Verlauf zwischen den LED-Segmenten
        float sg = (float(g - 25) + 0.5) / 8. - 0.5; float s0 = floor(sg); c = mix(lutAt(256 + fn * 24 + int(mod(s0, 24.))), lutAt(256 + fn * 24 + int(mod(s0 + 1., 24.))), sg - s0);
        c = mix(c, uCol[i], 0.15);   // milchiges Blatt streut: Farben laufen etwas ineinander
        disc = smoothstep(0.01, 0.15, max(c.r, max(c.g, c.b)) * uLed) * df;
      }
      else if (kd == 2 && r == 10 + fn && g > 0) c = lutAt(256 + fn * 24 + g - 1);
      light += c * v;
    }
  }
  light *= ins * uLed;
  vec3 scr = vec3(0.);
  if (uHasScr == 1 && dev == 5) {
    vec3 e = texelFetch(tUV, ivec2(cuv * vec2(textureSize(tUV, 0))), 0).rgb * 255.;
    float u = (e.r * 16. + floor(e.g / 16.)) / 4095., vv = (mod(e.g, 16.) * 256. + e.b) / 4095.;
    scr = lin(texture(tScr, vec2(u, 1. - vv)).rgb) * uScr;
  }
  if (uVision > 0) light *= mix(1., mix(0.12, 1.0, uRgbKeep), mm);   // Thermal/Load: RGB tritt zurück; Hybrid: echte Farben bleiben
  if (uPass == 0) {
    if (uVision == 2 && uProfile == 1) {   // Cinematic: gemessene Bauteile leuchten leicht nach (Gestaltung, keine Wärmeverteilung)
      int pc0 = pidAt(cuv); vec4 P0 = texelFetch(tPart, ivec2(pc0, 0), 0); float h0 = texelFetch(tPart, ivec2(pc0, 1), 0).r;
      light += P0.rgb * step(0.9, P0.a) * step(0.5, float(pc0)) * ins * 0.22 * (0.4 + h0);
    }
    if (uVision == 2 && (uProfile == 2 || uProfile == 3)) {   // Holografisch/Blueprint: Konturen erzeugen einen feinen Lichtsaum (räumliche Tiefe)
      int pc1 = pidAt(cuv); float e1 = 0.;
      for (int i = 0; i < 4; i++) { float a = float(i) * 1.5708; e1 += pidAt(cuv + vec2(cos(a), sin(a)) * uPx * 2.) != pc1 ? 0.25 : 0.; }
      vec4 P1 = texelFetch(tPart, ivec2(pc1, 0), 0); vec3 cc = step(0.9, P1.a) > 0.5 ? P1.rgb : vec3(0.05, 0.45, 0.75);
      light += cc * e1 * step(0.5, float(pc1)) * ins * 0.35;
    }
    o = vec4(glowSrc(light + scr * 0.1), 1.); return;
  }
  vec3 b = texture(tBase, cuv).rgb;
  if (uHasOpen == 1) {
    // Glas-Seitenwand: Differenz (mit Glas − ohne Glas) wird als Scheibe seitlich herausgeschoben und ausgeblendet
    vec3 ob = texture(tOpen, cuv).rgb; vec2 sh = vec2(-0.34, 0.03) * uOpen; vec2 q = cuv - sh;
    float qin = step(0., q.x) * step(q.x, 1.) * step(0., q.y) * step(q.y, 1.); q = clamp(q, 0., 0.9999);
    vec3 gls = (texture(tBase, q).rgb - texture(tOpen, q).rgb) * qin;
    b = max(ob + gls * (1. - uOpen) * (1. - 0.4 * uOpen), vec3(0.));
  }
  vec3 col = b*b*uBase*uStudio * mix(1., 0.12, disc * ins) * (dev == 0 && uPlatOn > 0.5 ? 0.15 : 1.) + light + scr;   // leuchtende Scheibe: kein weißes Raumlicht darüber
  col += texture(tBloom, vec2(cuv.x, 1.-cuv.y)).rgb * uBloomAmt * ins;
  vec3 outc = vivid(tone(tTone, col), col, light + scr);
  if (uHot > 0 && (dev == uHot || (uHot == 4 && dev == 5))) outc += vec3(0.035);   // dezente Hervorhebung beim Überfahren
  // Lüfter: Auswahl/Überfahren am Leuchtring
  float fsel = (uSelFan >= 0 && r == 10 + uSelFan) ? 1. : 0.; float fhot = (uHotFan >= 0 && r == 10 + uHotFan) ? 1. : 0.;
  outc += uAcc * (0.32 * fsel + 0.12 * fhot * (1. - fsel));
  if (uVision > 0) {
    int pc = pidAt(cuv);
    // weiche Kante: Anteil gleicher Bauteil-Pixel auf zwei Ringen (12 Proben, ohne verzweigte Sprünge)
    float cov = 1.;
    for (int i = 0; i < 12; i++) { float a = float(i) * 0.5235988; float rr = (i - 2 * (i / 2)) == 0 ? 1.3 : 2.6; cov += pidAt(cuv + vec2(cos(a), sin(a)) * uPx * rr) == pc ? 1. : 0.; }
    cov /= 13.;
    vec4 P = texelFetch(tPart, ivec2(pc, 0), 0); float heat = texelFetch(tPart, ivec2(pc, 1), 0).r;
    float isP = step(0.5, float(pc)) * ins; float tint = (uVision == 2) ? 1. : 0.;
    float meas = step(0.9, P.a) * isP, unconf = step(0.7, P.a) * (1. - step(0.9, P.a)) * isP, none = step(0.25, P.a) * (1. - step(0.7, P.a)) * isP;
    float lv = dot(outc, LUMA);
    float inner = smoothstep(0.3, 0.9, cov);
    float edge = (1. - smoothstep(0.55, 0.97, cov)) * isP;
    float dash = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 10.));
    float st = step(0.5, fract((gl_FragCoord.x - gl_FragCoord.y) / 12.));
    // Linien des Fotos (Helligkeitskanten) für Holografisch/Blueprint
    vec2 dx = vec2(uPx.x * 1.5, 0.), dy = vec2(0., uPx.y * 1.5);
    float gx = dot(texture(tBase, cuv + dx).rgb - texture(tBase, cuv - dx).rgb, LUMA), gy = dot(texture(tBase, cuv + dy).rgb - texture(tBase, cuv - dy).rgb, LUMA);
    float ln = smoothstep(0.035, 0.15, length(vec2(gx, gy))) * ins;
    vec3 amber = vec3(1.0, 0.72, 0.25); vec3 t;
    if (uProfile == 2) {
      // Holografisch 2.0: echtes Material bleibt, kühles Grundlicht hebt das Gehäuse aus dem Schwarz;
      // feine Konturen (Bauteilgrenzen) in Cyan bzw. in der Messfarbe, Linien des Modells nur angedeutet, keine Farbflächen.
      vec3 cy = vec3(0.16, 0.78, 1.0);
      vec3 mat = pow(max(outc, vec3(0.)), vec3(0.82)) * 0.78 + vec3(0.010, 0.020, 0.030) + cy * 0.035 * (1. - smoothstep(0., 0.3, lv)) * ins;
      mat = mix(vec3(dot(mat, LUMA)), mat, 0.55) * vec3(0.92, 1.0, 1.08) * (dev > 0 ? 1. : 0.22);   // Hintergrund des Renders tritt zurück
      float rim = (1. - smoothstep(0.62, 0.98, cov)) * isP;                       // schmale, weich auslaufende Kontur
      float rimIn = (1. - smoothstep(0.4, 0.9, cov)) * isP * 0.35;               // leichter Innen-Fresnel für Tiefe
      vec3 cc = mix(cy, P.rgb, meas);
      t = mat + cc * (rim * (0.75 + 0.6 * heat * meas) + rimIn) + cy * ln * 0.10 * (0.4 + isP * 0.6) * (dev > 0 ? 1. : 0.) + P.rgb * 0.05 * inner * meas;
      t *= 0.97 + 0.03 * sin(gl_FragCoord.y * 1.6);                              // dezente Scanlines
      t += cy * 0.02 * st * (none + unconf) * inner;
    } else if (uProfile == 3) {
      // Blueprint: tiefschwarz, perspektivisches Bodenraster, transparente Cyan-Strukturen – keine Hintergrundfläche
      vec3 ink = vec3(0.30, 0.82, 1.0);
      float hz = 0.42;
      float grid = 0.;
      if (uv.y > hz) { float z = 0.22 / max(uv.y - hz, 0.004); float gx = (uv.x - 0.5) * z * 22.; float gz = z * 12.;
        float w = clamp(0.05 * z, 0.06, 0.4); float lx = smoothstep(1. - w, 1., abs(fract(gx) - 0.5) * 2.), lz = smoothstep(1. - w, 1., abs(fract(gz) - 0.5) * 2.);
        grid = max(lx, lz) * exp(-z * 0.45) * smoothstep(hz, hz + 0.08, uv.y); }
      float vig = 1. - smoothstep(0.25, 0.62, length((uv - vec2(0.5, 0.55)) * vec2(1.0, 1.3)));
      float hwm = dev > 0 ? 1. : 0.;
      t = ink * grid * 0.45 * vig * (1. - hwm);
      t += ink * (ln * 0.42 + lv * 0.06) * hwm + ink * edge * 0.55 + P.rgb * edge * meas * 0.85;
      t += ink * 0.035 * inner * isP;
        } else {
      vec3 base = mix(outc, vec3(lv), 0.5) * (uProfile == 1 ? 0.36 : 0.85);   // Foto bleibt sichtbar, nur leicht entsättigt
      vec3 warm = (P.rgb * (0.07 + 2.3 * lv) + P.rgb * 0.05 * (0.4 + heat)) * (uProfile == 1 ? 1.3 : 1.);
      t = mix(base, warm, uOpac * inner * meas);
      t += P.rgb * edge * meas * (0.18 + 0.7 * heat) * (0.4 + 0.6 * uOpac) * (uProfile == 1 ? 1.8 : 1.);
      if (uProfile == 1) { vec2 vq = uv - 0.5; t *= 1. - 0.55 * smoothstep(0.25, 0.75, length(vq * vec2(1.2, 1.))); t = pow(t, vec3(1.08)); }   // Cinematic: Vignette, satter Kontrast
      t += vec3(0.03) * st * (none + unconf) * inner;                        // ohne Messwert: feine Schraffur
    }
    t = mix(t, amber, edge * unconf * dash * 0.95);                          // unbestätigt: gestrichelte Bernstein-Kontur
    // Bauteilfokus (Cinematic/Holografisch/Blueprint): alles außer dem gewählten Bauteil tritt zurück
    if (uSel > 0 && uProfile > 0) t *= (pc == uSel ? 1. : 0.32);
    outc = mix(outc, t, tint * mm);
    if (uMorph > 0.001 && uMorph < 0.999) { float dm = (uv.x - mfx) * uImg.x; vec3 mc = vec3(0.2, 0.85, 1.0);
      outc += mc * (exp(-abs(dm) / 2.5) * 0.5 + exp(-abs(dm) / 30.) * 0.12) * ins + mc * ln * exp(-abs(dm) / 22.) * 0.4 * ins; }
    outc += vec3(0.05) * isP * (pc == uHotPart ? 1. : 0.);
    if (uSel > 0) {
      float e = 0.;
      for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; e = max(e, pidAt(cuv + vec2(cos(a), sin(a)) * uPx * 2.5) != pc ? 1. : 0.); }
      outc = mix(outc, uAcc, 0.9 * e * (pc == uSel ? 1. : 0.) * ins);
    }
    // Diagnose-Scan: weiche Scanlinie läuft einmal über das Modell (keine Messung, nur Darstellung des Ablaufs)
    if (uScan >= 0.) {
      float fx = mix(uScanBox.x, uScanBox.y, uScan) + (uv.y - 0.5) * 0.10;            // leicht geneigte Scan-Ebene
      float d = (uv.x - fx) * uImg.x; float passed = step(d, 0.);
      outc *= mix(0.55, 1.0, passed * 0.85 + 0.15 * smoothstep(-30., 0., -d));            // noch nicht erfasste Bereiche gedämpft
      float band = exp(-abs(d) / 3.) * 0.6 + exp(-abs(d) / 26.) * 0.18;
      float gridS = step(0.5, fract(uv.y * uImg.y / 9.)) * exp(-abs(d) / 14.) * 0.12;
      vec3 sc = vec3(0.2, 0.85, 1.0);
      outc += sc * (band + gridS) * ins + mix(sc, P.rgb, meas) * edge * passed * exp(-max(-d, 0.) / 160.) * 0.9;
    }
  }
  // Holographic Reveal: von unten nach oben setzt sich das Foto aus den Linien des Modells zusammen
  if (uReveal >= 0.) {
    vec2 rx = vec2(uPx.x * 1.5, 0.), ry = vec2(0., uPx.y * 1.5);
    float rgx = dot(texture(tBase, cuv + rx).rgb - texture(tBase, cuv - rx).rgb, LUMA), rgy = dot(texture(tBase, cuv + ry).rgb - texture(tBase, cuv - ry).rgb, LUMA);
    float rl = smoothstep(0.03, 0.14, length(vec2(rgx, rgy))) * ins; vec3 cyr = vec3(0.12, 0.75, 1.0);
    vec3 holo = cyr * (rl * 0.75 + dot(outc, LUMA) * 0.18) * (0.85 + 0.15 * sin(gl_FragCoord.y * 1.3));
    float yy = 1. - uv.y; float fr = uReveal * 1.3 - 0.15; float k = 1. - smoothstep(fr - 0.05, fr + 0.01, yy);
    outc = mix(holo * smoothstep(0., 0.25, uReveal), outc, k) + uAcc * exp(-abs(yy - fr) * uImg.y / 5.) * 0.6 * ins * (1. - smoothstep(0.92, 1., uReveal));
  }
  if (uVig > 0. && uVision == 0) { vec2 vg = (uv - vec2(0.52, 0.48)) * vec2(1.05, 0.9); outc *= 1. - uVig * smoothstep(0.28, 0.72, length(vg)); }   // dezenter Randabfall wie bei einer Produktaufnahme
  outc = clamp(outc, 0., 1.) * edgeFade(cuv) * ins;
  // ---------- dunkle Plattform: Oberfläche, Vorderkante, Seitenfläche, Kontaktschatten, gespiegeltes RGB ----------
  vec2 Pp = uv * uImg;
  vec2 q1 = (Pp - uPlatC.xy) / uPlatC.zw; float d1 = length(q1);
  float top = (1. - smoothstep(0.985, 1.0, d1)) * uPlatOn;
  vec2 q2 = (Pp - uPlatC.xy - vec2(0., uPlatB.x)) / uPlatC.zw; float d2 = length(q2);
  float side = (1. - smoothstep(0.985, 1.0, d2)) * (1. - top) * step(uPlatC.y, Pp.y) * uPlatOn;
  float rim = smoothstep(0.955, 0.985, d1) * (1. - smoothstep(0.985, 1.0, d1)) * smoothstep(0.05, 0.85, q1.y) * uPlatOn;
  float occ = texture(tShadow, cuv).r * ins;                                       // weich gezeichnete Grundfläche der Hardware
  float hw = dev > 0 ? 1. : 0.;
  vec3 plat = vec3(0.030 + 0.034 * smoothstep(-0.9, 0.9, q1.y)) * top * (1. - 0.85 * occ) + vec3(0.012, 0.013, 0.015) * side * (0.6 + 0.4 * smoothstep(-1., 1., q1.x)) + vec3(0.16, 0.17, 0.19) * rim;
  plat *= 1. - hw;
  float yb = uPlatB.y / uImg.y; vec2 m = vec2(uv.x, 2. * yb - uv.y);
  float mOk = step(0., m.y) * step(m.y, 1.) * step(0., m.x) * step(m.x, 1.) * step(yb, uv.y);
  vec3 refl = texture(tBloom, vec2(clamp(m.x, 0., 1.), 1. - clamp(m.y, 0., 1.))).rgb * mOk * top * (1. - hw) * exp(-max(uv.y - yb, 0.) * uImg.y / (0.09 * uImg.y)) * 0.45;
  outc = max(outc, plat) + (vec3(1.) - exp(-refl));
  o = vec4(clamp(outc, 0., 1.), 1.);
}`;


export const DEV_NAMES: Record<number, string> = { 1: 'Tastatur', 2: 'Mauspad', 3: 'PC-Gehäuse', 4: 'Monitor', 5: 'Monitor' };

/** Plattform unter der Hardware: Halbachsen und Lage relativ zur Hardware-Box (Breite/Höhe), Dicke als Anteil der Höhe. */
export interface Platform { rx: number; ry: number; dy: number; t: number; box?: string }
export interface Focus { key: string; bbox?: number[]; part?: number; fan?: number; fans?: number[] }

export function TwinPhoto({ st, pkg, onPick, screen, label, compact, vision, onPart, onHoverPart, overlay, overlayLive, zoomKey, onOverlayClick, platform, focus, open, onFan, selFan, ledGain, camera, studio: studioProp, fill, frame, onDrawn, maxFps, pumpDisplay }: {
  st: AmbientState; pkg: string; onPick?: (code: number | null) => void; label: string; compact?: boolean;
  screen?: { canvas: HTMLCanvasElement; version: number; gain?: number } | null;
  vision?: Vision | null; onPart?: (code: number | null) => void; onHoverPart?: (code: number | null) => void;
  /** wird jedes Bild aufgerufen: zeichnet Beschriftungen/Luftstrom; map wandelt Bildpixel in Bildschirmpunkte */
  overlay?: (ctx: CanvasRenderingContext2D, map: (x: number, y: number) => [number, number], man: TwinMan, t: number, scale: number) => void;
  /** 2D-Ebene ist animiert (z. B. Luftstrom) → jedes Bild neu zeichnen; sonst nur bei Änderungen und ca. 5× pro Sekunde */
  overlayLive?: boolean;
  /** Zoom/Verschieben aktivieren; der Ausschnitt wird unter diesem Schlüssel gespeichert */
  zoomKey?: string;
  /** Klick auf die 2D-Ebene (Beschriftungen) – true = verarbeitet */
  onOverlayClick?: (x: number, y: number) => boolean;
  /** dunkle Plattform mit Kontaktschatten und gespiegeltem RGB */
  platform?: Platform;
  /** Bild füllt die Fläche (ganze Szene mit Wand und Tisch statt freigestellter Hardware); die Hardware bleibt dabei vollständig sichtbar */
  fill?: boolean;
  /** höchstens so viele neue Bilder pro Sekunde (z. B. Präsentationsmodus); ohne Angabe nur durch Änderungen begrenzt */ maxFps?: number;
  /** feste LED-Farben statt der Live-Ausgabe (Galerie-Vorschau – die Hardware bleibt unberührt) */
  frame?: Record<string, Uint8Array> | null;
  /** nach jedem gezeichneten Bild (z. B. für Vorschaubilder) */
  onDrawn?: (canvas: HTMLCanvasElement) => void;
  /** Kamerafokus: Ausschnitt fährt weich auf diesen Bildbereich (Bildpixel); null = zurück */
  focus?: Focus | null;
  /** Helligkeit der LED-Beleuchtung 0…1 (z. B. Einblenden im Showcase); die Hardware bleibt sichtbar */
  ledGain?: number;
  /** Showcase: langsame Kamerafahrt im gerenderten Bild – Ausschnitt [Vergrößerung, Mitte x, Mitte y] (Bildkoordinaten 0…1), cover = Bild füllt die Fläche */
  camera?: { key: string; from: number[]; to: number[]; dur: number; cover?: boolean; studio?: number[]; led?: number[]; lightDur?: number } | null;
  /** Studiolicht-Stärke (überschreibt die Vorschau-Helligkeit), z. B. für Lichtstimmungen im Showcase */
  studio?: number;
  /** Glas-Seitenwand geöffnet (nur mit gerendertem Grundbild ohne Glas) */
  open?: boolean;
  /** Klick auf einen Lüfter (Index der Lüfter-Einrichtung 0..5) */
  onFan?: (fan: number | null) => void;
  selFan?: number | null;
  /** Pumpendisplay mit echten Messwerten (nur Gehäuse-Paket mit Displaylage im Manifest) */
  pumpDisplay?: PumpDisplayValues | null;
}) {
  // Ausschnitt: Rechteck = a · eingepasstes Rechteck + (bx, by)  (Anteile der Leinwand)
  const zoomRef = useRef<number[]>((() => { try { const z = zoomKey ? JSON.parse(localStorage.getItem(`rok1n.zoom.${zoomKey}`) ?? 'null') : null; return Array.isArray(z) && z.length === 3 ? z : [1, 0, 0]; } catch { return [1, 0, 0]; } })());
  const saveZoom = () => { if (zoomKey) try { localStorage.setItem(`rok1n.zoom.${zoomKey}`, JSON.stringify(zoomRef.current)); } catch { /* egal */ } };
  const zoomBy = (f: number, u = 0.5, v = 0.5) => { const [a, bx, by] = zoomRef.current; const na = Math.min(4, Math.max(1, a * f)); const g = na / a; zoomRef.current = na === 1 ? [1, 0, 0] : [na, g * bx + (1 - g) * u, g * by + (1 - g) * v]; saveZoom(); };
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const visRef = useRef(vision); visRef.current = vision; const ovRef = useRef(overlay); ovRef.current = overlay; const ovLive = useRef(!!overlayLive); ovLive.current = !!overlayLive; const ov = useRef<HTMLCanvasElement>(null); const pdRef = useRef(pumpDisplay); pdRef.current = pumpDisplay;
  const [hoverPart, setHoverPart] = useState<number | null>(null); const hpRef = useRef<number | null>(null); hpRef.current = hoverPart;
  const hovCb = useRef(onHoverPart); hovCb.current = onHoverPart; useEffect(() => { hovCb.current?.(hoverPart); }, [hoverPart]);
  const partPickRef = useRef<((x: number, y: number) => number | null) | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [err, setErr] = useState<string>(); const [ready, setReady] = useState(false); const [hover, setHover] = useState<number | null>(null);
  const stRef = useRef(st); stRef.current = st; const scrRef = useRef(screen); scrRef.current = screen; const hotRef = useRef<number | null>(null); hotRef.current = hover;
  const pickRef = useRef<((x: number, y: number) => number | null) | null>(null);
  const fanPickRef = useRef<((x: number, y: number) => number | null) | null>(null); const [hoverFan, setHoverFan] = useState<number | null>(null);
  const hfRef = useRef<number | null>(null); hfRef.current = hoverFan; const sfRef = useRef<number | null>(null); sfRef.current = selFan ?? null; const ledRef = useRef(1); ledRef.current = ledGain ?? 1;
  const camRef = useRef<{ cam: NonNullable<typeof camera> | null; t0: number }>({ cam: null, t0: 0 }); const studioRef = useRef<number | undefined>(undefined); studioRef.current = studioProp;
  const camKey = camera?.key ?? '';
  useEffect(() => { camRef.current = { cam: camera ?? null, t0: performance.now() }; }, [camKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const platRef = useRef(platform); platRef.current = platform; const fillRef = useRef(!!fill); fillRef.current = !!fill; const frameRef = useRef(frame); frameRef.current = frame; const ctxFps = useContext(TwinFpsContext); const fpsRef = useRef(maxFps); fpsRef.current = maxFps ?? ctxFps; const lastDrawAt = useRef(0); const drawnRef = useRef(onDrawn); drawnRef.current = onDrawn;
  const openRef = useRef({ target: open ? 1 : 0, v: open ? 1 : 0, t: 0 }); openRef.current.target = open ? 1 : 0;
  // Kamerafokus: weiche Fahrt zwischen Ausschnitten (Ease-in-out), vorherigen Ausschnitt merken
  const fitRef = useRef<number[]>([0, 0, 1, 1]); const manRef = useRef<TwinMan | null>(null);
  const anim = useRef<{ from: number[]; to: number[]; t0: number; dur: number } | null>(null); const preFocus = useRef<number[] | null>(null);
  const [visible, setVisible] = useState(true); const visRef2 = useRef(true); visRef2.current = visible;
  const focusKey = focus ? focus.key : '';
  useEffect(() => {
    const go = (to: number[]) => { anim.current = { from: [...zoomRef.current], to, t0: performance.now(), dur: 650 }; };
    const man = manRef.current;
    const fb = !focus || !man ? null : focus.bbox ?? (focus.part != null && man.parts?.[focus.part] ? man.parts[focus.part].bbox
      : focus.fan != null && man.fans?.[focus.fan] ? (({ cx, cy, r }) => [cx - r * 2.4, cy - r * 2.4, cx + r * 2.4, cy + r * 2.4])(man.fans[focus.fan])
      : focus.fans?.length && man.fans ? focus.fans.map(i => man.fans![String(i)]).filter(Boolean).reduce((u, { cx, cy, r }) => [Math.min(u[0], cx - r * 1.25), Math.min(u[1], cy - r * 1.25), Math.max(u[2], cx + r * 1.25), Math.max(u[3], cy + r * 1.25)], [1e9, 1e9, -1e9, -1e9])
      : null);
    if (focus && man && fb) {
      if (!preFocus.current) preFocus.current = [...zoomRef.current];
      const f = fitRef.current; const [x0, y0, x1, y1] = fb;
      const bw = (x1 - x0) / man.w * f[2], bh = (y1 - y0) / man.h * f[3];
      const a = Math.min(2.1, Math.max(1, Math.min(0.34 / Math.max(bw, 1e-3), 0.46 / Math.max(bh, 1e-3))));
      const cx = (x0 + x1) / 2 / man.w, cy = (y0 + y1) / 2 / man.h;
      go([a, 0.42 - a * f[0] - cx * a * f[2], 0.5 - a * f[1] - cy * a * f[3]]);
    } else if (!focus && preFocus.current) { go(preFocus.current); preFocus.current = null; }
  }, [focusKey, ready]);
  useEffect(() => {
    const el = cv.current; if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(es => setVisible(es.some(e => e.isIntersecting)), { threshold: 0.01 }); io.observe(el); return () => io.disconnect();
  }, []);
  useEffect(() => {
    const BASE = pkg.endsWith('/') ? pkg : pkg + '/';
    const canvas = cv.current!; let alive = true, raf = 0; let perfRel = () => { /* noch nicht registriert */ }; setReady(false); setErr(undefined);
    const gl = canvas.getContext('webgl2', { antialias: false });
    if (!gl) { setErr('WebGL 2 ist hier nicht verfügbar.'); return; }
    const release = glTracker(gl);
    let prog: WebGLProgram;
    try { prog = program(gl, VS, FS); } catch (e) { setErr(`Grafikfehler: ${(e as Error).message}`); return; }
    fullscreenTri(gl);
    const onLost = (e: Event) => { e.preventDefault(); setErr('Die Grafikkarte hat die Ansicht zurückgesetzt – bitte Ansicht neu öffnen.'); };
    canvas.addEventListener('webglcontextlost', onLost);
    const onWheel = (e: WheelEvent) => { if (!zoomKey) return; e.preventDefault(); const r = canvas.getBoundingClientRect(); zoomBy(Math.exp(-e.deltaY * 0.0015), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    (async () => {
      const r = await fetch(BASE + 'manifest.json', NOCACHE); if (!r.ok) throw new Error(`HTTP ${r.status}`); const man: Man = await r.json();
      manRef.current = man;
      const names = ['base.webp', 'lid.png', '../../agx-lut.png', ...man.files, ...(man.uv ? [man.uv] : []), ...(man.pid ? [man.pid] : []), ...(man.open ? [man.open] : [])]; const lookKeys = Object.keys(man.looks ?? {});
      const [imgs, lookImgs] = await Promise.all([Promise.all(names.map(f => loadBitmap(BASE + f))), Promise.all(lookKeys.map(async k => { const l = man.looks![k]; return [await loadBitmap(BASE + l.base), l.open ? await loadBitmap(BASE + l.open) : null] as const; }))]);
      if (!alive) return;
      const blank = texture2D(gl, null, true, 1, 1);
      const tBase = texture2D(gl, imgs[0], false), tLid = texture2D(gl, imgs[1], true), tTone = lut3D(gl, imgs[2]);
      const tL = [0, 1, 2, 3, 4].map(i => man.files[i] ? texture2D(gl, imgs[3 + i], false) : blank);
      const tUV = man.uv ? texture2D(gl, imgs[3 + man.files.length], true) : blank;
      const pidImg = man.pid ? imgs[3 + man.files.length + (man.uv ? 1 : 0)] : null; const tPid = pidImg ? texture2D(gl, pidImg, true) : blank;
      let pidPix: Uint8ClampedArray | null = null;
      if (pidImg) { const pc = new OffscreenCanvas(man.w, man.h).getContext('2d')!; pc.drawImage(pidImg, 0, 0); pidPix = pc.getImageData(0, 0, man.w, man.h).data; }
      const tScr = texture2D(gl, null, false, 1, 1);
      const tPart = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, tPart); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 16, 2, 0, gl.RGBA, gl.FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); const tLut = texture2D(gl, null, true, 512, 1); const lut = new Uint8Array(512 * 4); let scrVer = -1;
      const lc = new OffscreenCanvas(man.w, man.h).getContext('2d')!; lc.drawImage(imgs[1], 0, 0); const lidPix = lc.getImageData(0, 0, man.w, man.h).data;
      const tOpen = man.open ? texture2D(gl, imgs[imgs.length - 1], false) : blank;
      // Darstellungsmodi: jedes Lichtset bringt sein eigenes Grundbild mit (Natural = Standard)
      interface Look { base: WebGLTexture; open: WebGLTexture; hasOpen: boolean; scale: number; own: boolean }
      const natural: Look = { base: tBase, open: tOpen, hasOpen: !!man.open, scale: man.baseScale, own: lookKeys.length > 0 };
      const looks: Record<string, Look> = {}; lookKeys.forEach((k, i) => { const [b, o] = lookImgs[i]; looks[k] = { base: texture2D(gl, b, false), open: o ? texture2D(gl, o, false) : blank, hasOpen: !!o, scale: man.looks![k].scale, own: true }; });
      const lookOf = (p: PvProfile) => looks[p] ?? natural; let curProf = getPvProfile(), prevProf = curProf, lookT0 = -1e9;
      // Kontaktschatten: Grundfläche der Hardware (Licht-ID) weich gezeichnet, in Viertelauflösung
      const SW = Math.max(1, man.w >> 2), SH2 = Math.max(1, man.h >> 2);
      const mk = new OffscreenCanvas(SW, SH2); const mc = mk.getContext('2d')!; const md = mc.createImageData(SW, SH2);
      for (let y = 0; y < SH2; y++) for (let x = 0; x < SW; x++) { const on = lidPix[((y * 4) * man.w + x * 4) * 4 + 2] > 0; const k = (y * SW + x) * 4; md.data[k] = md.data[k + 1] = md.data[k + 2] = on ? 255 : 0; md.data[k + 3] = 255; }
      mc.putImageData(md, 0, 0);
      const sk = new OffscreenCanvas(SW, SH2); const sc2 = sk.getContext('2d')!; sc2.fillStyle = '#000'; sc2.fillRect(0, 0, SW, SH2);
      sc2.filter = `blur(${Math.max(3, Math.round(SW / 110))}px)`; sc2.drawImage(mk, 0, Math.max(1, Math.round(SH2 / 220))); sc2.filter = 'none';
      const tShadow = texture2D(gl, sk.transferToImageBitmap(), false);
      // Plattform: Hardware-Box (Gerätecode oder gesamt)
      const platBox = (p: Platform) => man.boxes?.[p.box ?? ''] ?? man.bbox;
      const glow = glowBuffer(gl, man.w, man.h); const U = (n: string) => gl.getUniformLocation(prog, n);
      (canvas as unknown as { __twin: unknown }).__twin = { man };
      // Namensschild auf dem Monitorfuß: eigenes Viereck in der Perspektive der Aufnahme. Es färbt das Licht der Fußplatte ein
      // (Ergebnis = Hintergrund × Schildfarbe) und folgt damit Raumlicht, Modus und RGB, ohne eigenes Rendering.
      const plate = man.nameplate ? (() => {
        const pr = gl.createProgram()!; const sh = (t: number, src: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, src); gl.compileShader(o); gl.attachShader(pr, o); };
        sh(gl.VERTEX_SHADER, `#version 300 es
uniform vec3 uC[4]; uniform vec4 uRect; uniform vec2 uImg; out vec2 uv;
void main(){ int i = int[6](0, 1, 2, 0, 2, 3)[gl_VertexID]; vec2 s = uC[i].xy / uImg * uRect.zw + uRect.xy; uv = vec2(i == 1 || i == 2 ? 1. : 0., i > 1 ? 1. : 0.); gl_Position = vec4(vec2(s.x * 2. - 1., 1. - s.y * 2.) * uC[i].z, 0., uC[i].z); }`);
        sh(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D t;
void main(){ vec4 c = texture(t, uv); vec3 k = c.rgb / max(c.a, 0.01); vec3 f = mix(vec3(1.), k * k * 1.8, c.a); float a = min(min(min(f.r, f.g), f.b), 1.); o = vec4(f - a, a); }`);
        gl.linkProgram(pr); const tex = texture2D(gl, drawNameplate() as never, false); gl.bindTexture(gl.TEXTURE_2D, tex); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 16);
        const vao = gl.createVertexArray(); const L = (n: string) => gl.getUniformLocation(pr, n); const c = new Float32Array(man.nameplate!.flat());
        return (r: number[]) => {
          const old = gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null; gl.useProgram(pr); gl.bindVertexArray(vao); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.uniform1i(L('t'), 0); gl.uniform3fv(L('uC'), c); gl.uniform4f(L('uRect'), r[0], r[1], r[2], r[3]); gl.uniform2f(L('uImg'), man.w, man.h);
          gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.DST_COLOR, gl.SRC_ALPHA, gl.ZERO, gl.ONE); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.disable(gl.BLEND); gl.bindVertexArray(old); gl.useProgram(prog);
        };
      })() : null;
      let rect = [0, 0, 1, 1]; let lastSig = ''; let keyMapKey = ''; let keyMap: (number | null)[] = [];
      pickRef.current = (x, y) => {
        const px = Math.floor(((x / canvas.clientWidth) - rect[0]) / rect[2] * man.w), py = Math.floor(((y / canvas.clientHeight) - rect[1]) / rect[3] * man.h);
        if (px < 0 || py < 0 || px >= man.w || py >= man.h) return null;
        // genau getroffen oder in der Nähe (schmale Teile)
        for (let rr = 0; rr <= 12; rr += 3) for (let dy = -rr; dy <= rr; dy += 3) for (let dx = -rr; dx <= rr; dx += 3) {
          const xx = px + dx, yy = py + dy; if (xx < 0 || yy < 0 || xx >= man.w || yy >= man.h) continue; const d = lidPix[(yy * man.w + xx) * 4 + 2]; if (d) return d === 5 ? 4 : d;
        }
        return null;
      };
      (canvas as unknown as { __vp: () => number[] }).__vp = () => rect;
      fanPickRef.current = (x, y) => {
        const px = Math.floor(((x / canvas.clientWidth) - rect[0]) / rect[2] * man.w), py = Math.floor(((y / canvas.clientHeight) - rect[1]) / rect[3] * man.h);
        // Leuchtring direkt getroffen …
        for (let rr = 0; rr <= 6; rr += 2) for (let dy = -rr; dy <= rr; dy += 2) for (let dx = -rr; dx <= rr; dx += 2) {
          const xx = px + dx, yy = py + dy; if (xx < 0 || yy < 0 || xx >= man.w || yy >= man.h) continue; const r = lidPix[(yy * man.w + xx) * 4]; if (r >= 10 && r < 17) return r - 10;
        }
        // … oder innerhalb des Lüfterkreises – aber nur, wo kein Bauteil liegt (Bauteile vor dem Lüfter gewinnen)
        if (partPickRef.current?.(x, y) != null) return null;
        if (man.fans) for (const [k, f] of Object.entries(man.fans)) if (Math.hypot(px - f.cx, py - f.cy) <= f.r * 0.95) return +k;
        return null;
      };
      (canvas as unknown as { __fan: unknown }).__fan = fanPickRef.current;
      partPickRef.current = (x, y) => {
        if (!pidPix) return null; const px = Math.floor(((x / canvas.clientWidth) - rect[0]) / rect[2] * man.w), py = Math.floor(((y / canvas.clientHeight) - rect[1]) / rect[3] * man.h);
        for (let rr = 0; rr <= 8; rr += 2) for (let dy = -rr; dy <= rr; dy += 2) for (let dx = -rr; dx <= rr; dx += 2) {
          const xx = px + dx, yy = py + dy; if (xx < 0 || yy < 0 || xx >= man.w || yy >= man.h) continue; const c = pidPix[(yy * man.w + xx) * 4]; if (c) return c;
        }
        return null;
      };
      (canvas as unknown as { __pick: unknown }).__pick = pickRef.current;   // für automatische Tests
      (canvas as unknown as { __part: unknown }).__part = partPickRef.current;
      setReady(true);
      const nTex = 4 + man.files.length + (man.uv ? 1 : 0) + (man.pid ? 1 : 0) + (man.open ? 1 : 0) + lookImgs.reduce((n, l) => n + 1 + (l[1] ? 1 : 0), 0);
      const perfId = twinPerf.register(pkg, man.w * man.h * 4 * nTex + 33 * 33 * 33 * 4); perfRel = () => twinPerf.unregister(perfId);
      const t0 = performance.now(); let lastOvKey = '', lastOv = 0; let fitted = false; let pdCanvas: HTMLCanvasElement | null = null; let pdDrawn = '';
      const lc8 = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
      const frame = () => {
        if (!alive) return; raf = requestAnimationFrame(frame); if (document.hidden || !canvas.clientWidth || !visRef2.current) return;
        const now = performance.now();
        const an = anim.current; if (an) { const k = Math.min(1, (now - an.t0) / an.dur); const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2; zoomRef.current = an.from.map((v, i) => v + (an.to[i] - v) * e); if (k >= 1) anim.current = null; }
        const cr = camRef.current;
        if (cr.cam && fitted) {   // Kamerafahrt: weich (Sinus) von „from“ nach „to“, danach ruhig stehen
          const c = cr.cam, k = Math.min(1, (now - cr.t0) / Math.max(1, c.dur)), e = 0.5 - 0.5 * Math.cos(Math.PI * k);
          const f = fitRef.current; const base = c.cover ? Math.max(1 / f[2], 1 / f[3]) : 1;
          const a = base * (c.from[0] + (c.to[0] - c.from[0]) * e), cx = c.from[1] + (c.to[1] - c.from[1]) * e, cy = c.from[2] + (c.to[2] - c.from[2]) * e;
          let bx = 0.5 - a * f[0] - cx * a * f[2], by = 0.5 - a * f[1] - cy * a * f[3];
          if (c.cover) {          // Bild deckt die Fläche immer vollständig ab
            const x0 = a * f[0] + bx, y0 = a * f[1] + by; const w = a * f[2], h = a * f[3];
            if (x0 > 0) bx -= x0; if (x0 + w < 1) bx += 1 - (x0 + w); if (y0 > 0) by -= y0; if (y0 + h < 1) by += 1 - (y0 + h);
          }
          zoomRef.current = [a, bx, by];
          const kl = Math.min(1, (now - cr.t0) / Math.max(1, c.lightDur ?? c.dur)), el = 0.5 - 0.5 * Math.cos(Math.PI * kl);   // Lichtstimmung, eigener Takt
          if (c.studio) studioRef.current = c.studio[0] + (c.studio[1] - c.studio[0]) * el;
          if (c.led) ledRef.current = c.led[0] + (c.led[1] - c.led[0]) * el;
        }
        const op = openRef.current; { const dt = op.t ? Math.min(0.05, (now - op.t) / 1000) : 0; op.t = now; const d = op.target - op.v; op.v = Math.abs(d) < 0.002 ? op.target : op.v + Math.sign(d) * Math.min(Math.abs(d), dt * 1.6); }
        // Beschriftung/Luftstrom (2D) – unabhängig vom WebGL-Bild, nur wenn gewünscht
        const oc = ov.current, of = ovRef.current;
        const pdv = pdRef.current; const pdKey = pdv ? `${Math.round(pdv.temp ?? -1)}|${Math.round(pdv.fan ?? -1)}|${Math.round(pdv.pump ?? -1)}` : '';
        const ovKey = `${zoomRef.current.join(',')}|${oc?.clientWidth}x${oc?.clientHeight}|${hfRef.current}|${sfRef.current}|${pdKey}`;
        if (oc && (ovLive.current || ovKey !== lastOvKey || now - lastOv > 200)) {
          lastOvKey = ovKey; lastOv = now;
          const dpr = Math.min(2, devicePixelRatio); const OW = Math.round(oc.clientWidth * dpr), OH = Math.round(oc.clientHeight * dpr);
          if (oc.width !== OW || oc.height !== OH) { oc.width = OW; oc.height = OH; }
          const ctx = oc.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, oc.clientWidth, oc.clientHeight);
          const proj = (x: number, y: number): [number, number] => [(rect[0] + x / man.w * rect[2]) * oc.clientWidth, (rect[1] + y / man.h * rect[3]) * oc.clientHeight];
          const md = (man as { display?: { c: number[]; u: number[]; v: number[] } }).display;
          if (pdv && md) {                      // Pumpendisplay: echte Werte, affin auf die Displayfläche im Foto gelegt
            const S = 384; if (!pdCanvas) { pdCanvas = document.createElement('canvas'); pdCanvas.width = pdCanvas.height = S; }
            if (pdKey !== pdDrawn) { drawPumpDisplay(pdCanvas.getContext('2d')!, pdv); pdDrawn = pdKey; }
            const [cx, cy] = proj(md.c[0], md.c[1]), [ux, uy] = proj(md.u[0], md.u[1]), [vx, vy] = proj(md.v[0], md.v[1]);
            const Ux = ux - cx, Uy = uy - cy, Vx = vx - cx, Vy = vy - cy;
            ctx.save(); ctx.transform(2 * Ux / S, 2 * Uy / S, -2 * Vx / S, -2 * Vy / S, cx - Ux + Vx, cy - Uy + Vy);
            ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(pdCanvas, 0, 0); ctx.restore();
          }
          if (of) of(ctx, proj, man, (performance.now() - t0) / 1000, rect[2] * oc.clientWidth / man.w);
        }
        const s = stRef.current; const fr = frameRef.current ?? ambient.frame?.colors; const pn = getPvProfile(); if (pn !== curProf) { prevProf = curProf; curProf = pn; lookT0 = now; }
        const lk = Math.min(1, (now - lookT0) / 420), lookMix = lk * lk * (3 - 2 * lk);   // weiche Überblendung beim Wechsel des Modus
        const prof = PV_PROFILES[curProf]; const studioRaw = studioRef.current ?? getPreviewLight(); const studioOf = (p: PvProfile) => studioRaw * (lookOf(p).own ? 1 : PV_PROFILES[p].studio); const studio = studioOf(curProf); const sc = scrRef.current;
        // Farben: Tasten (Lage im Layout), Zonen, Lüftersegmente
        lut.fill(0);
        const kbd = s.devices.find(d => d.type === 'Keyboard');
        if (man.keys) {
          const k = kbd ? kbd.id + kbd.leds.length : '';
          if (k !== keyMapKey) { keyMapKey = k; keyMap = man.keys.map(key => { if (!kbd) return null; let best = -1, bd = 1e9; for (const l of kbd.leds) { if ((l[7] ?? 0) < 0) continue; const dd = (l[3] - key.u) ** 2 + ((l[4] - key.v) * 2.5) ** 2; if (dd < bd) { bd = dd; best = l[0]; } } return bd < 0.004 ? best : null; }); }
          const c = kbd ? fr?.[kbd.id] : undefined;
          if (c) keyMap.forEach((li, i) => { if (li == null || li * 3 + 2 >= c.length) return; lut[i * 4] = c[li * 3]; lut[i * 4 + 1] = c[li * 3 + 1]; lut[i * 4 + 2] = c[li * 3 + 2]; lut[i * 4 + 3] = 255; });
        }
        const slots = fanSlots(s, man.fans as ManFans); const fanAvg: number[][] = [];
        slots.forEach((sl, f) => {
          const seg = segmentColors(sl, sl ? fr?.[sl.dev.id] : undefined, man.segments || 24); const a = [0, 0, 0];
          seg?.forEach((c, k) => { const o = (256 + f * 24 + k) * 4; lut[o] = c[0]; lut[o + 1] = c[1]; lut[o + 2] = c[2]; lut[o + 3] = 255; a[0] += c[0]; a[1] += c[1]; a[2] += c[2]; });
          fanAvg.push(seg ? a.map(v => v / seg.length) : [0, 0, 0]);
        });
        const kinds: number[] = [], fans: number[] = [], texs: number[] = [], chs: number[] = [], ss: number[] = [], strips: boolean[] = [], cols: number[] = [];
        for (const l of man.lights.slice(0, 15)) {
          kinds.push(l.kind === 'keys' ? 0 : l.kind === 'zone' ? 1 : 2); fans.push(l.fan ?? 0); texs.push(l.tex); chs.push(l.ch); ss.push(l.scale * l.gain); strips.push(l.kind === 'strip');
          let c: number[] = [0, 0, 0];
          if (l.kind === 'zone' && l.zone) { const d = s.devices.find(x => x.type === l.device); const z = zoneColors(d, d ? fr?.[d.id] : undefined, [l.zone])[0]; if (z) c = z; }
          if (l.kind === 'fan') c = fanAvg[l.fan ?? 0] ?? c;
          if (l.kind === 'strip' && l.edge) c = stripSegmentColor(s, fr, l.edge, l.a ?? 0, l.b ?? 1) ?? [0, 0, 0];   // Streifen hinter dem Monitor (Leuchten an der Wand)
          cols.push(...c.map(lc8));
        }
        while (kinds.length < 15) { kinds.push(1); fans.push(0); texs.push(0); chs.push(0); ss.push(0); cols.push(0, 0, 0); }
        const DPR = Math.min(1.5, devicePixelRatio); const W = Math.round(canvas.clientWidth * DPR), H = Math.round(canvas.clientHeight * DPR);   // höher als 1,5 bringt bei der Asset-Auflösung keinen Gewinn
        const vis = visRef.current; const pv: number[] = new Array(128).fill(0);   // Zeile 0: Farbe + Status, Zeile 1: Wärmegrad (Anteil am Grenzwert)
        if (vis) for (const [k, v] of Object.entries(vis.parts)) { const i = +k; if (i <= 0 || i > 15) continue; const c = v.color;
          if (v.measured && c) { pv[i * 4] = lc8(c[0]); pv[i * 4 + 1] = lc8(c[1]); pv[i * 4 + 2] = lc8(c[2]); pv[i * 4 + 3] = 1; } else pv[i * 4 + 3] = v.unconfirmed ? 0.8 : 0.5;
          pv[64 + i * 4] = Math.max(0, Math.min(1, v.heat ?? 0)); }
        const pf = platRef.current;
        const np = !!plate && !vis && getNameplate(); let sig = `${W}x${H}|${np ? 1 : 0}|${studio}|${prof.label}|${lookMix.toFixed(3)}|${ledRef.current.toFixed(3)}|${hotRef.current}|${hpRef.current}|${hfRef.current}|${sfRef.current}|${op.v.toFixed(3)}|${pf ? JSON.stringify(pf) : '-'}|${vis?.rgb ? 1 : 0}|${sc ? sc.version : -1}|${vis ? `${vis.tint}|${vis.opacity}|${vis.selected}|${vis.profile ?? 0}|${vis.scan ?? -1}|${vis.reveal ?? -1}|${vis.morph ?? -1}|${pv.map(v => v.toFixed(3)).join(',')}` : '-'}|${zoomRef.current.join(',')}|`; for (let q = 0; q < 512 * 4; q += 4) sig += lut[q] + lut[q + 1] * 3 + lut[q + 2] * 7 + ','; sig += cols.map(v => v.toFixed(3)).join(',');
        if (sig === lastSig || !twinPerf.allow(perfId, !!(stRef.current as { currentGame?: string | null }).currentGame)) return;
        if (fpsRef.current && now - lastDrawAt.current < 1000 / fpsRef.current - 2) return; lastDrawAt.current = now;
        lastSig = sig; const tDraw = performance.now();
        if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
        if (sc && sc.version !== scrVer) { scrVer = sc.version; gl.bindTexture(gl.TEXTURE_2D, tScr); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sc.canvas); }
        gl.bindTexture(gl.TEXTURE_2D, tLut); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 512, 1, gl.RGBA, gl.UNSIGNED_BYTE, lut);
        gl.useProgram(prog);
        const bind = (u: number, n: string, t: WebGLTexture, three = false) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(three ? gl.TEXTURE_3D : gl.TEXTURE_2D, t); gl.uniform1i(U(n), u); };
        let look = lookOf(curProf);
        const setLook = (p: PvProfile) => { look = lookOf(p); const q = PV_PROFILES[p];
          gl.uniform1f(U('uBase'), look.scale); gl.uniform1f(U('uStudio'), studioOf(p)); gl.uniform1f(U('uBloomAmt'), 0.5 * ledRef.current * q.bloom); gl.uniform1f(U('uLed'), ledRef.current * q.led); gl.uniform1f(U('uVig'), look.own ? q.vig : 0);
          gl.uniform1i(U('uHasOpen'), look.hasOpen ? 1 : 0); gl.uniform1fv(U('uS'), ss.map((v, i) => strips[i] ? v * q.strip : v)); };
        const bindAll = () => { bind(0, 'tBase', look.base); tL.forEach((t, i) => bind(1 + i, `tL${i}`, t)); bind(15, 'tLid', tLid); bind(6, 'tUV', tUV); bind(7, 'tScr', tScr); bind(8, 'tLut', tLut); bind(9, 'tTone', tTone, true); };
        gl.uniform1i(U('uN'), Math.min(15, man.lights.length)); gl.uniform1iv(U('uKind'), kinds); gl.uniform1iv(U('uFan'), fans); gl.uniform1iv(U('uTex'), texs); gl.uniform1iv(U('uCh'), chs);
        gl.uniform3fv(U('uCol'), cols);
        
        gl.uniform1i(U('uHasScr'), man.uv && sc ? 1 : 0); gl.uniform1f(U('uScr'), sc?.gain ?? 1); gl.uniform1i(U('uHot'), hotRef.current ?? 0);
        gl.uniform1i(U('uVision'), vis ? (vis.tint ? 2 : 1) : 0); gl.bindTexture(gl.TEXTURE_2D, tPart); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 16, 2, gl.RGBA, gl.FLOAT, new Float32Array(pv)); gl.uniform1f(U('uOpac'), vis?.opacity ?? 0.65); gl.uniform1i(U('uProfile'), vis?.profile ?? 0); gl.uniform1f(U('uScan'), vis?.scan ?? -1); gl.uniform2f(U('uScanBox'), man.bbox[0] / man.w, man.bbox[2] / man.w); gl.uniform1f(U('uReveal'), vis?.reveal ?? -1); gl.uniform1f(U('uMorph'), vis?.morph ?? -1); gl.uniform1i(U('uSel'), vis?.selected ?? 0); gl.uniform1i(U('uHotPart'), hpRef.current ?? 0);
        gl.uniform3f(U('uAcc'), ...accentRGB(canvas)); gl.uniform2f(U('uPx'), 1 / man.w, 1 / man.h);
        gl.uniform1f(U('uOpen'), op.v); gl.uniform1f(U('uRgbKeep'), vis?.rgb ? 1 : 0);
        gl.uniform1i(U('uSelFan'), sfRef.current ?? -1); gl.uniform1i(U('uHotFan'), hfRef.current ?? -1); gl.uniform2f(U('uImg'), man.w, man.h);
        if (pf) { const bb = platBox(pf); const bw = bb[2] - bb[0], bh = bb[3] - bb[1];
          gl.uniform4f(U('uPlatC'), (bb[0] + bb[2]) / 2, bb[3] - pf.dy * bh, pf.rx * bw, pf.ry * bw); gl.uniform4f(U('uPlatB'), pf.t * bh, bb[3], bb[0], bb[2]); gl.uniform1f(U('uPlatOn'), 1); }
        else { gl.uniform4f(U('uPlatC'), 0, 0, 1, 1); gl.uniform4f(U('uPlatB'), 0, 0, 0, 0); gl.uniform1f(U('uPlatOn'), 0); }
        const bindX = () => { bind(13, 'tOpen', look.open); bind(14, 'tShadow', tShadow); };
        const glowPass = () => { gl.useProgram(prog); bindAll(); bindX(); bind(10, 'tBloom', blank); bind(11, 'tPid', tPid); bind(12, 'tPart', tPart);
          glow.begin(); gl.uniform4f(U('uRect'), 0, 0, 1, 1); gl.uniform1i(U('uPass'), 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
          glow.blur(1.6); gl.useProgram(prog); bindAll(); bindX(); bind(10, 'tBloom', glow.tex); bind(11, 'tPid', tPid); bind(12, 'tPart', tPart); };
        { let fb = man.bbox; if (pf) { const bb = platBox(pf); const bw = bb[2] - bb[0], bh = bb[3] - bb[1]; const cy = bb[3] - pf.dy * bh;
            fb = [Math.min(fb[0], (bb[0] + bb[2]) / 2 - pf.rx * bw * 0.9), fb[1], Math.max(fb[2], (bb[0] + bb[2]) / 2 + pf.rx * bw * 0.9), Math.max(fb[3], cy + pf.ry * bw + pf.t * bh)]; }
          let f = fitRect(W, H, canvas.clientWidth, man, fb, compact, 1.02, 1.03);
          if (fillRef.current) {   // so weit vergrößern, dass das Bild die Fläche deckt – aber nie so weit, dass Hardware abgeschnitten wird
            const kFit = f[2] * W / man.w, kCover = Math.max(W / man.w, H / man.h), k = Math.min(kCover, kFit);
            const vw = man.w * k, vh = man.h * k; const cx = (fb[0] + fb[2]) / 2 * k, cy = (fb[1] + fb[3]) / 2 * k;
            const x0 = vw <= W ? (W - vw) / 2 : Math.min(0, Math.max(W - vw, W / 2 - cx)), y0 = vh <= H ? (H - vh) / 2 : Math.min(0, Math.max(H - vh, H * 0.5 - cy));
            f = [x0 / W, y0 / H, vw / W, vh / H];
          }
          fitRef.current = f; fitted = true; const [a, bx, by] = zoomRef.current; rect = [a * f[0] + bx, a * f[1] + by, a * f[2], a * f[3]]; }
        const main = () => { gl.viewport(0, 0, W, H); gl.uniform4f(U('uRect'), rect[0], rect[1], rect[2], rect[3]); gl.uniform1i(U('uPass'), 1); gl.drawArrays(gl.TRIANGLES, 0, 3); };
        if (lookMix < 1) { setLook(prevProf); glowPass(); main(); setLook(curProf); glowPass(); gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, lookMix); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); main(); gl.disable(gl.BLEND); }
        else { setLook(curProf); glowPass(); main(); }
        if (np) plate!(rect);
        twinPerf.draw(perfId, performance.now() - tDraw); drawnRef.current?.(canvas);
      };
      raf = requestAnimationFrame(frame);
    })().catch(e => alive && setErr(`Ansicht konnte nicht geladen werden: ${(e as Error).message}`));
    return () => { alive = false; cancelAnimationFrame(raf); release(); perfRel(); pickRef.current = null; canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('wheel', onWheel); };
  }, [pkg, compact]);
  return (
    <div className="as-photo">
      <canvas ref={cv} role="img" aria-label={label} style={{ opacity: ready ? 1 : 0, cursor: (onPick && hover) || (onPart && hoverPart) || (onFan && hoverFan != null) ? 'pointer' : undefined }}
        onPointerDown={e => { if (zoomKey && zoomRef.current[0] > 1) { drag.current = { x: e.clientX, y: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); } }}
        onPointerMove={e => { const r = e.currentTarget.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
          const d = drag.current; if (d && e.buttons) { const dx = e.clientX - d.x, dy = e.clientY - d.y; if (d.moved || Math.hypot(dx, dy) > 4) { d.moved = true; d.x = e.clientX; d.y = e.clientY; const z = zoomRef.current; zoomRef.current = [z[0], z[1] + dx / r.width, z[2] + dy / r.height]; } return; }
          const fh = onFan ? fanPickRef.current?.(x, y) ?? null : null; setHoverFan(fh);
          if (onPick) setHover(pickRef.current?.(x, y) ?? null); if (onPart) setHoverPart(fh != null ? null : partPickRef.current?.(x, y) ?? null); }}
        onPointerUp={() => { if (drag.current?.moved) saveZoom(); setTimeout(() => { drag.current = null; }, 0); }}
        onPointerLeave={() => { setHover(null); setHoverPart(null); setHoverFan(null); }}
        onDoubleClick={() => { if (zoomKey) { zoomRef.current = [1, 0, 0]; saveZoom(); } }}
        onClick={e => { if (drag.current?.moved) return; const r = e.currentTarget.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
          if (onOverlayClick?.(x, y)) return;
          if (onFan) { const fi = fanPickRef.current?.(x, y) ?? null; if (fi != null) { onFan(fi); return; } }
          if (onPart) { onPart(partPickRef.current?.(x, y) ?? null); return; } if (onPick) onPick(pickRef.current?.(x, y) ?? null); }} />
      {zoomKey && ready && <div className="as-tzoom" role="group" aria-label="Ausschnitt">
        <button className="as-btn sm" aria-label="Vergrößern" onClick={() => zoomBy(1.25)}>+</button>
        <button className="as-btn sm" aria-label="Verkleinern" onClick={() => zoomBy(0.8)}>−</button>
        <button className="as-btn sm" aria-label="Ausschnitt zurücksetzen" title="Ausschnitt zurücksetzen (Doppelklick)" onClick={() => { zoomRef.current = [1, 0, 0]; saveZoom(); }}>Einpassen</button>
      </div>}
      {(overlay || pumpDisplay) && <canvas ref={ov} className="as-photo-ov" aria-hidden="true" />}
      {!ready && !err && <div className="as-photo-load">Modell wird geladen …</div>}
      {err && <div className="as-photo-load">{err}</div>}
      {hover && onPick && <div className="as-photo-hover">{DEV_NAMES[hover]} – klicken für die Detailansicht</div>}
      {hoverFan != null && onFan && <div className="as-photo-hover">{fanName(hoverFan, manRef.current?.fans as ManFans)} – klicken für Details</div>}
    </div>
  );
}
