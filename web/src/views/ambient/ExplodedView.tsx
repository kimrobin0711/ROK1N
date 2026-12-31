// Interaktive Explosionsansicht (Interactive Hardware Disassembly) – EIN Modell für Ambient Studio, Thermal Vision und Cinematic Showcase.
// Jede Bauteilgruppe ist eine eigene gerenderte Ebene (Farbe im Verbund und freigestellt, Tiefe, Normalen, Lüfterlicht).
// Ebenen bewegen sich entlang ihres echten 3D-Versatzes (Kameraprojektion, Maßstab aus der Tiefe), verdecken sich pro Pixel nach
// Tiefe und werden in drei Darstellungen schattiert. Kabel und Schläuche sind echte 3D-Kurven zwischen ihren Anschlüssen.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ambient, type AmbientState } from '../../lib/ambient';
import { fanSlots, segmentColors, type ManFans } from '../../lib/twin';
import { cablePoints, dimsMM, heatRGB, layerRect, layerXf, offsets, projector, separation, sequenceE, spill, DISASSEMBLY, type V3, type XMan } from '../../lib/explode';
import { GLSL_COMMON, glowBuffer, loadBitmap, lut3D, program, texture2D, glTracker, NOCACHE, accentRGB } from './photoGL';

export type XStyle = 'cinematic' | 'holo' | 'blueprint';
export const X_STYLES: [XStyle, string][] = [['cinematic', 'Cinematic'], ['holo', 'Holographic'], ['blueprint', 'Blueprint']];
/** Live-Werte je Bauteil (nur echte Messwerte; fehlt ein Sensor, steht das dabei) */
export interface XTele { rows: [string, string][]; temp?: number; measured: boolean; headline?: string }

export async function hasXManifest(pkg: string) {
  try { const r = await fetch(pkg + 'xmanifest.json', NOCACHE); return r.ok; } catch { return false; }
}

/** true, sobald das Paket eine interaktive Explosion enthält (null = wird geprüft) */
export function useXAvail(pkg: string | null) {
  const [a, setA] = useState<boolean | null>(null);
  useEffect(() => { let al = true; setA(null); if (pkg) void hasXManifest(pkg).then(v => { if (al) setA(v); }); return () => { al = false; }; }, [pkg]);
  return a;
}
export function useXStyle(key: string, def: XStyle): [XStyle, (s: XStyle) => void] {
  const [v, setV] = useState<XStyle>(() => { try { const x = localStorage.getItem(key) as XStyle; return X_STYLES.some(([k]) => k === x) ? x : def; } catch { return def; } });
  return [v, (n: XStyle) => { setV(n); try { localStorage.setItem(key, n); } catch { /* egal */ } }];
}

const NM = 14;
const VS = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
const FS = `#version 300 es
precision highp float; precision highp int; out vec4 o;
#define NM ${NM}
uniform sampler2D tCtx, tIso, tGeo, tLid, tL0, tL1, tL2, tFan, tTubeC, tTubeD, tBloom; uniform highp sampler3D tTone;
uniform int uN, uPass, uStyle, uSel, uHot, uTubes, uNL;
uniform vec4 uA[NM], uB[NM], uC[NM], uD[NM], uSp[NM * 2]; uniform vec3 uHeat[NM];
uniform int uLt[7], uLc[7], uLf[7]; uniform float uLs[7];
uniform vec2 uAtlas, uCanvas; uniform vec4 uView; uniform float uBase, uLed, uDpr, uZoom; uniform vec3 uAcc;
${GLSL_COMMON}
float dec(vec4 g){ return (floor(g.r * 255. + .5) * 256. + floor(g.g * 255. + .5)) / 65535.; }
vec2 atl(int i, vec2 l){ return (uD[i].xy + l) / uAtlas; }
ivec2 ati(int i, vec2 l){ return ivec2(uD[i].xy + floor(l)); }
vec3 fanCol(int k){ return lin(texelFetch(tFan, ivec2(k, 0), 0).rgb); }
float edgeAt(int i, vec2 loc, float a){
  vec4 g0 = texelFetch(tGeo, ati(i, loc), 0); float z0 = dec(g0); float e = 0.; float r = 1.2 / max(uZoom, 0.35);
  for (int k = 0; k < 4; k++) {
    vec2 d = k == 0 ? vec2(r, 0.) : k == 1 ? vec2(-r, 0.) : k == 2 ? vec2(0., r) : vec2(0., -r);
    vec2 l2 = clamp(loc + d, vec2(0.5), uC[i].zw - 0.5); vec4 g2 = texelFetch(tGeo, ati(i, l2), 0); float a2 = texture(tCtx, atl(i, l2)).a;
    e = max(e, abs(a2 - a) * 1.4);
    e = max(e, smoothstep(0.0009, 0.004, abs(dec(g2) - z0)) * step(0.4, a2) * step(0.4, a));
    e = max(e, smoothstep(0.10, 0.32, length(g2.ba - g0.ba)) * step(0.4, a2) * step(0.4, a));
  }
  return clamp(e, 0., 1.);
}
float silAt(int i, vec2 loc, float a){   // Umriss (nur Deckung) für Auswahl und Überfahren
  float e = 0.; float r = 2.0 / max(uZoom, 0.35);
  for (int k = 0; k < 8; k++) { float an = float(k) * 0.785398; vec2 l2 = clamp(loc + vec2(cos(an), sin(an)) * r, vec2(0.5), uC[i].zw - 0.5); e = max(e, a - texture(tCtx, atl(i, l2)).a); }
  return clamp(e * 1.6, 0., 1.);
}
vec3 bg(vec2 p){
  vec2 q = gl_FragCoord.xy / uCanvas - 0.5; float v = 1. - smoothstep(0.2, 0.85, length(q * vec2(1.0, 1.25)));
  if (uStyle == 0) return vec3(0.0016, 0.0018, 0.0022) + vec3(0.006, 0.0065, 0.0075) * v;
  if (uStyle == 1) {
    vec2 g = abs(fract(p / 80.) - 0.5) * 80.; float ln = 1. - smoothstep(0., 1.1 / uZoom, min(g.x, g.y));
    return vec3(0.002, 0.006, 0.010) + vec3(0.06, 0.30, 0.42) * ln * 0.05 * v + vec3(0.004, 0.012, 0.02) * v;
  }
  vec2 g1 = abs(fract(p / 25.) - 0.5) * 25., g2 = abs(fract(p / 125.) - 0.5) * 125.;
  float l1 = 1. - smoothstep(0., 0.9 / uZoom, min(g1.x, g1.y)), l2 = 1. - smoothstep(0., 1.3 / uZoom, min(g2.x, g2.y));
  return vec3(0.008, 0.026, 0.062) * (0.7 + 0.3 * v) + vec3(0.25, 0.45, 0.75) * (l1 * 0.012 + l2 * 0.03);
}
void main(){
  vec2 fc = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y);
  vec2 p = (fc - uView.xy) / uView.zw;
  float fz[NM + 1]; int fi[NM + 1]; vec2 fl[NM + 1]; int n = 0;
  for (int i = 0; i < NM; i++) {
    if (i >= uN) break;
    vec2 q = uA[i].xy + (p - uA[i].zw) * uB[i].x; vec2 loc = q - uC[i].xy;
    if (loc.x < 0.5 || loc.y < 0.5 || loc.x > uC[i].z - 0.5 || loc.y > uC[i].w - 0.5) continue;
    float a = texture(tCtx, atl(i, loc)).a; float gm = uD[i].z > 0.5 ? texelFetch(tLid, ati(i, loc), 0).b : 0.; if (a < 0.004 && gm < 0.5) continue;
    fz[n] = dec(texelFetch(tGeo, ati(i, loc), 0)) + uB[i].y; fi[n] = i; fl[n] = loc; n++;
  }
  if (uTubes == 1) { vec4 tc = texelFetch(tTubeC, ivec2(gl_FragCoord.xy), 0); if (tc.a > 0.004) { fz[n] = dec(texelFetch(tTubeD, ivec2(gl_FragCoord.xy), 0)) * 3. - 1.; fi[n] = 99; fl[n] = vec2(0.); n++; } }
  for (int a = 1; a < NM + 1; a++) {            // fern → nah sortieren
    if (a >= n) break;
    float z = fz[a]; int id = fi[a]; vec2 l = fl[a]; int b = a - 1;
    for (int k = 0; k < NM; k++) { if (b < 0 || fz[b] >= z) break; fz[b + 1] = fz[b]; fi[b + 1] = fi[b]; fl[b + 1] = fl[b]; b--; }
    fz[b + 1] = z; fi[b + 1] = id; fl[b + 1] = l;
  }
  if (uPass == 2) {             // Auswahl: vorderstes Bauteil; durch fast klares Glas und Kabel hindurch wählen
    int id = -1;
    for (int k = NM; k >= 0; k--) { if (k >= n) continue; int i = fi[k]; if (i == 99) continue; if (uD[i].z > 0.5 && texture(tCtx, atl(i, fl[k])).a < 0.6) continue; id = i; break; }
    o = vec4(float(id + 1) / 255., 0., 0., 1.); return; }
  vec3 col = bg(p), lsum = vec3(0.); float ln = 0., hid = 0.;
  vec3 ink = vec3(0.62, 0.80, 1.0); vec3 cy = vec3(0.16, 0.78, 1.0);
  for (int k = 0; k < NM + 1; k++) {
    if (k >= n) break;
    int i = fi[k];
    if (i == 99) { vec4 tc = texelFetch(tTubeC, ivec2(gl_FragCoord.xy), 0); float ta = tc.a;
      if (uStyle == 2) { hid += ln * ta * 0.9; ln *= 1. - ta * 0.9; }
      col = col * (1. - ta) + tc.rgb; lsum *= 1. - ta; continue; }
    vec2 loc = fl[k]; vec2 uv = atl(i, loc);
    vec4 cx = texture(tCtx, uv); float gm = uD[i].z > 0.5 ? texelFetch(tLid, ati(i, loc), 0).b : 0.; float a = max(cx.a, gm * 0.10);   // Glas: leicht getönte Scheibe
    vec3 bc = cx.rgb * cx.rgb; vec3 bi = texture(tIso, uv).rgb; vec3 base = mix(bi * bi, bc, uB[i].z) * uBase;
    base += vec3(0.75, 0.8, 0.88) * gm * (0.004 + 0.022 * smoothstep(0.1, 0.9, loc.x / uC[i].z * 0.55 + (1. - loc.y / uC[i].w) * 0.45));   // weicher Glanz auf der Scheibe
    vec3 lid = texelFetch(tLid, ati(i, loc), 0).rgb * 255.; int r = int(lid.r + .5), g = int(lid.g + .5);
    vec3 L0 = texture(tL0, uv).rgb, L1 = texture(tL1, uv).rgb, L2 = texture(tL2, uv).rgb; vec3 light = vec3(0.);
    for (int j = 0; j < 7; j++) {
      if (j >= uNL) break;
      vec3 t = uLt[j] == 0 ? L0 : uLt[j] == 1 ? L1 : L2; float v = uLc[j] == 0 ? t.r : uLc[j] == 1 ? t.g : t.b; v = v * v * uLs[j];
      int f = uLf[j]; vec4 s4 = f < 4 ? uSp[i * 2] : uSp[i * 2 + 1]; int fm = f < 4 ? f : f - 4;
      float sp = fm == 0 ? s4.x : fm == 1 ? s4.y : fm == 2 ? s4.z : s4.w;
      if (r == 10 + f && g == 31) { vec3 dc = fanCol(200 + f); light += dc * v * sp * 0.5; base *= mix(1., 0.12, smoothstep(0.01, 0.15, max(dc.r, max(dc.g, dc.b)) * uLed)); }   // leuchtende Lüfterscheibe
      else light += ((r == 10 + f && g > 0) ? fanCol(f * 24 + g - 1) : fanCol(200 + f)) * v * sp;
    }
    light *= uLed;
    float dim = uB[i].w; bool glass = uD[i].z > 0.5;
    bool selh = (i + 1 == uSel) || (i + 1 == uHot);
    float e = uStyle > 0 ? edgeAt(i, loc, a) : 0.;
    if (uStyle == 0) {
      vec3 rgb = (base + light) * dim;
      col = col * (1. - a) + rgb; lsum = lsum * (1. - a) + light * dim;
    } else if (uStyle == 1) {
      vec4 g0 = texelFetch(tGeo, ati(i, loc), 0); vec2 nxy = g0.ba * 2. - 1.; float nz = sqrt(max(0., 1. - dot(nxy, nxy)));
      float fres = pow(1. - nz, 1.5); vec3 hc = uD[i].w > 0.5 ? uHeat[i] : cy;
      float ah = a * ((0.07 + 0.32 * fres) * (glass ? 0.35 : 1.) + e * 0.85);
      vec3 rgb = (cy * (0.04 + 0.35 * fres) + hc * 0.22 * fres * (uD[i].w > 0.5 ? 1. : 0.) + mix(cy, hc, 0.8) * e * 1.6 + vec3(dot(base, LUMA)) * cy * 0.35 + light * 0.25) * dim;
      col = col * (1. - ah * 0.55) + rgb * ah; lsum = lsum * (1. - ah * 0.55) + (mix(cy, hc, 0.8) * e + light * 0.3) * a * 0.55 * dim;
    } else {
      vec4 g0 = texelFetch(tGeo, ati(i, loc), 0); vec2 nxy = g0.ba * 2. - 1.; float nz = sqrt(max(0., 1. - dot(nxy, nxy)));
      float af = a * (glass ? 0.10 : 0.94);
      vec3 paper = vec3(0.008, 0.026, 0.062); vec3 fill = paper * (1.25 + 0.35 * nz) + vec3(0.006, 0.018, 0.035) * (1. - nz);
      hid += ln * af; ln *= 1. - af;
      col = col * (1. - af) + fill * af;
      ln = max(ln, e * a * dim);
      if (glass) col += ink * 0.05 * a * step(0.5, fract((fc.x + fc.y) / (12. * uDpr)));
    }
    if (selh) col = mix(col, uAcc, silAt(i, loc, a) * (i + 1 == uSel ? 0.95 : 0.5));
  }
  if (uStyle == 2) { float dash = step(0.45, fract((fc.x - fc.y) / (9. * uDpr))); col += ink * ln * 0.92 + ink * min(hid, 1.) * 0.26 * dash; }
  if (uPass == 0) { o = vec4(glowSrc(lsum), 1.); return; }
  if (uStyle == 0) { col += texture(tBloom, gl_FragCoord.xy / uCanvas).rgb * 0.5; o = vec4(vivid(tone(tTone, col), col, lsum), 1.); return; }
  col += texture(tBloom, gl_FragCoord.xy / uCanvas).rgb * (uStyle == 1 ? 0.5 : 0.0);
  o = vec4(pow(col / (1. + col * 0.25), vec3(1. / 2.2)), 1.);
}`;
// Kabel/Schläuche: Bänder in Bildschirmrichtung, schattiert wie runde, geflochtene Leitungen; Tiefe für die Verdeckung
const TVS = `#version 300 es
in vec2 a0; in vec4 a1; uniform vec4 uView; uniform vec2 uCanvas; out vec4 vA;
void main(){ vec2 s = uView.xy + a0 * uView.zw; vA = a1; gl_Position = vec4(s.x / uCanvas.x * 2. - 1., 1. - s.y / uCanvas.y * 2., (a1.x + 1.) / 1.5 - 1., 1.); }`;   // Tiefe −1…2 erlaubt: ausgebaute Teile kommen näher als der gerenderte Bereich
const TFS = `#version 300 es
precision highp float; in vec4 vA; layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oD; uniform int uStyle; uniform float uBase;
void main(){
  float v = vA.y; float fw = max(fwidth(v), 1e-3); float cov = 1. - smoothstep(1. - fw * 1.5, 1., abs(v));
  float nz = sqrt(max(0., 1. - v * v)); vec3 n = normalize(vec3(v * 0.9, 0., nz));
  vec3 L = normalize(vec3(-0.45, 0.35, 0.82)); float dif = max(dot(n, L), 0.); float spec = pow(max(dot(reflect(-L, n), vec3(0., 0., 1.)), 0.), 22.);
  float braid = 0.5 + 0.5 * sin((vA.z / 0.0028 + v * 1.6) * 6.2832) * sin((vA.z / 0.0028 - v * 1.6) * 6.2832);
  vec3 c;
  if (uStyle == 0) { vec3 alb = vec3(0.020, 0.020, 0.024) * (0.75 + 0.5 * braid); c = alb * (0.08 + 1.6 * dif) * 3.0 + vec3(0.5, 0.52, 0.56) * spec * 0.05 * (0.4 + braid) + vec3(0.003);
    c *= 1.0; }
  else if (uStyle == 1) { float rim = smoothstep(0.55, 0.98, abs(v)); c = vec3(0.16, 0.78, 1.0) * (0.10 + 0.9 * rim) * 0.55; cov *= 0.25 + 0.75 * rim; }
  else { float rim = smoothstep(0.7, 0.98, abs(v)); c = mix(vec3(0.008, 0.026, 0.062) * 1.4, vec3(0.6, 0.78, 1.0) * 0.8, rim); }
  oC = vec4(c * cov, cov);
  float z = clamp((vA.x + 1.) / 3., 0., 1.) * 65535.; oD = vec4(floor(z / 256.) / 255., mod(floor(z), 256.) / 255., 0., 1.);
}`;

interface Props {
  pkg: string; st: AmbientState; label: string;
  style: XStyle; onStyle?: (s: XStyle) => void;
  tele?: (g: string) => XTele | null;
  /** Steuerleiste ausblenden (Showcase) */
  bare?: boolean;
  /** von außen gesteuerter Ablauf (Showcase): 'disassemble' | 'assemble' bei jeder Änderung von playKey */
  play?: { kind: 'disassemble' | 'assemble'; key: number; dur?: number } | null;
  initial?: number;
  onSelect?: (g: string | null) => void;
}

export function ExplodedView({ pkg, st, label, style, onStyle, tele, bare, play, initial, onSelect }: Props) {
  const cv = useRef<HTMLCanvasElement>(null); const ov = useRef<HTMLCanvasElement>(null); const wrap = useRef<HTMLDivElement>(null);
  const [man, setMan] = useState<XMan | null>(null); const [err, setErr] = useState<string>(); const [ready, setReady] = useState(false);
  const [deg, setDeg] = useState(initial ?? 0.55); const [removed, setRemoved] = useState<string[]>([]);
  const [sel, setSel] = useState<string | null>(null); const [hot, setHot] = useState<string | null>(null);
  const [labels, setLabels] = useState(!bare || style !== 'cinematic'); const [mounts, setMounts] = useState(style === 'blueprint'); const [cables, setCables] = useState(true);
  const [playing, setPlaying] = useState<null | 'disassemble' | 'assemble'>(null);
  const reduce = useMemo(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const R = useRef({ deg, removed, sel, hot, labels, mounts, cables, style, st, tele, playT: -1 as number, playKind: null as null | 'disassemble' | 'assemble', playT0: 0, playDur: 4200 });
  Object.assign(R.current, { deg, removed, sel, hot, labels, mounts, cables, style, st, tele });
  const selCb = useRef(onSelect); selCb.current = onSelect;
  useEffect(() => { selCb.current?.(sel); }, [sel]);
  useEffect(() => { setMounts(style === 'blueprint'); }, [style]);
  const startPlay = (kind: 'disassemble' | 'assemble', dur = 4200) => {
    setRemoved([]); setSel(null);
    if (reduce) { setDeg(kind === 'disassemble' ? 1 : 0); return; }
    Object.assign(R.current, { playKind: kind, playT0: performance.now(), playDur: dur, playT: 0 }); setPlaying(kind);
  };
  const playKey = play?.key;
  useEffect(() => { if (play) startPlay(play.kind, play.dur); }, [playKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true; setReady(false); setErr(undefined);
    fetch(pkg + 'xmanifest.json', NOCACHE).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then(m => { if (alive) setMan(m); }).catch(e => alive && setErr(String(e?.message ?? e)));
    return () => { alive = false; };
  }, [pkg]);

  useEffect(() => {
    if (!man) return; const c = cv.current!; const gl = c.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) { setErr('WebGL 2 nicht verfügbar'); return; }
    const release = glTracker(gl); let alive = true, raf = 0;
    (async () => {
      try {
        const names = [man.files.ctx, man.files.iso, man.files.geo, man.files.lid, ...man.files.L, '../../agx-lut.png'];
        const imgs = await Promise.all(names.map(n => loadBitmap(pkg + n)));
        if (!alive) return;
        const [tCtx, tIso] = [texture2D(gl, imgs[0], false), texture2D(gl, imgs[1], false)];
        const tGeo = texture2D(gl, imgs[2], true), tLid = texture2D(gl, imgs[3], true);
        const tL = [0, 1, 2].map(k => k < man.files.L.length ? texture2D(gl, imgs[4 + k], false) : texture2D(gl, null, false));
        const tTone = lut3D(gl, imgs[4 + man.files.L.length]);
        const tFan = texture2D(gl, null, true, 256, 1); const fanLut = new Uint8Array(256 * 4);
        const prog = program(gl, VS, FS); const tprog = program(gl, TVS, TFS);
        gl.bindAttribLocation(tprog, 0, 'a0'); gl.bindAttribLocation(tprog, 1, 'a1'); gl.linkProgram(tprog);
        const tri = gl.createBuffer(); const triVao = gl.createVertexArray(); gl.bindVertexArray(triVao); gl.bindBuffer(gl.ARRAY_BUFFER, tri);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const tbuf = gl.createBuffer(); const tVao = gl.createVertexArray(); gl.bindVertexArray(tVao); gl.bindBuffer(gl.ARRAY_BUFFER, tbuf);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 8); gl.bindVertexArray(null);
        const U = (n: string) => gl.getUniformLocation(prog, n); const TU = (n: string) => gl.getUniformLocation(tprog, n);
        const proj = projector(man); const blank = texture2D(gl, null, false);
        const isGlass = (g: string) => g.startsWith('glass');
        const fansMan: ManFans = {}; for (const g of man.groups) for (const f of g.fans) fansMan[String(f)] = { pos: f <= 2 ? (man.config.style === 'panorama' ? 'side' : 'front') : f === 3 ? 'rear' : 'top', type: 'infinity' };
        // Puffer in Leinwandgröße (Kabel, Auswahl, Glow)
        let fb: { w: number; h: number; tc: WebGLTexture; td: WebGLTexture; f: WebGLFramebuffer; rb: WebGLRenderbuffer; pick: WebGLFramebuffer; pt: WebGLTexture; glow: ReturnType<typeof glowBuffer> } | null = null;
        const mkFb = (w: number, h: number) => {
          const tc = texture2D(gl, null, true, w, h), td = texture2D(gl, null, true, w, h), pt = texture2D(gl, null, true, w, h);
          const f = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tc, 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, td, 0);
          const rb = gl.createRenderbuffer()!; gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
          const pick = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, pick); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pt, 0);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          return { w, h, tc, td, f, rb, pick, pt, glow: glowBuffer(gl, w, h) };
        };
        // Zustand
        const gs = man.groups.slice(0, NM); const N = gs.length; const eCur: Record<string, number> = {}; for (const g of gs) eCur[g.g] = R.current.deg;
        const view = { x: 0, y: 0, k: 0, init: false };
        let last = performance.now(); let pickReq: { x: number; y: number; click: boolean } | null = null; let fence: WebGLSync | null = null; let lastSig = '';
        (c as HTMLCanvasElement & { __pick?: (x: number, y: number, click: boolean) => void }).__pick = (x, y, click) => { pickReq = { x, y, click }; };
        const frame = () => {
          if (!alive) return; raf = requestAnimationFrame(frame);
          // nur zeichnen, wenn die Grafikkarte das letzte Bild fertig hat (langsame Geräte bleiben bedienbar)
          if (fence) { if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) return; gl.deleteSync(fence); fence = null; }
          const now = performance.now(); const dt = Math.min(0.1, (now - last) / 1000); last = now;
          const W = Math.max(2, Math.round(c.clientWidth * Math.min(2, devicePixelRatio))), H = Math.max(2, Math.round(c.clientHeight * Math.min(2, devicePixelRatio)));
          const dpr = W / Math.max(1, c.clientWidth);
          if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
          if (!fb || fb.w !== W || fb.h !== H) fb = mkFb(W, H);
          const S = R.current;
          // Explosionsgrad je Gruppe: Ablauf (Demontage/Zusammenbau) oder Regler + einzeln ausgebaute Bauteile
          let target: Record<string, number>;
          if (S.playKind) {
            const T = Math.min(1, (now - S.playT0) / S.playDur); const k = S.playKind === 'disassemble' ? T : 1 - T; target = sequenceE(man, k);
            if (T >= 1) { const kind = S.playKind; S.playKind = null; setPlaying(null); setDeg(kind === 'disassemble' ? 1 : 0); }
            for (const g of gs) eCur[g.g] = target[g.g] ?? 0;
          } else {
            target = {}; for (const g of gs) target[g.g] = g.g === 'shell' ? 0 : Math.max(S.deg, S.removed.includes(g.g) ? 1 : 0);
            const a = reduce ? 1 : 1 - Math.exp(-dt * 7);
            for (const g of gs) eCur[g.g] += (target[g.g] - eCur[g.g]) * a;
          }
          const off = offsets(man, eCur); const xf = layerXf(man, proj, off);
          (c as HTMLCanvasElement & { __center?: (g: string) => number[] | null }).__center = g => { const q = gs.find(x => x.g === g); if (!q) return null; const p = proj(add3(q.c, off[g])); return [(view.x + p[0] * view.k) / dpr, (view.y + p[1] * view.k) / dpr]; };   // für Tests: Bildschirmlage eines Bauteils
          // Kamera: sichtbare Bauteile (bzw. das gewählte) einpassen, weich nachgeführt
          const focusG = S.sel ? gs.find(g => g.g === S.sel) : null;
          let u = [1e9, 1e9, -1e9, -1e9];
          for (const g of focusG ? [focusG] : gs) { const r = layerRect(g, xf[g.g]); u = [Math.min(u[0], r[0]), Math.min(u[1], r[1]), Math.max(u[2], r[2]), Math.max(u[3], r[3])]; }
          const padT = (bare ? 96 : 70) * dpr, padB = (bare ? 170 : 110) * dpr, padX = (S.labels && !focusG ? (W / dpr > 900 ? 170 : 40) : 28) * dpr;
          const kFit = Math.min((W - 2 * padX) / Math.max(1, u[2] - u[0]), (H - padT - padB) / Math.max(1, u[3] - u[1])) * (focusG ? 0.5 : 1);
          const kMax = 1.6 * dpr;   // höchstens 1,6 Bildschirmpixel je gerendertem Pixel (sonst unscharf)
          const k = Math.min(kFit, Math.max(kMax, 0.2)); const tx = (W - (u[0] + u[2]) * k) / 2 + (focusG && !bare ? -W * 0.12 : 0), ty = padT + (H - padT - padB - (u[1] + u[3]) * k) / 2;
          if (!view.init || reduce) { view.x = tx; view.y = ty; view.k = k; view.init = true; }
          else { const a = 1 - Math.exp(-dt * 4.5); view.x += (tx - view.x) * a; view.y += (ty - view.y) * a; view.k += (k - view.k) * a; }
          // Farben der Lüfter (echte Ausgabefarben der Szene)
          fanLut.fill(0); const fr = ambient.frame?.colors; const slots = fanSlots(S.st, fansMan);
          for (let f = 0; f < 7; f++) {
            const sl = slots[f]; const seg = segmentColors(sl, sl ? fr?.[sl.dev.id] : undefined, 24); const av = [0, 0, 0];
            seg?.forEach((cc, q) => { const o = (f * 24 + q) * 4; fanLut[o] = cc[0]; fanLut[o + 1] = cc[1]; fanLut[o + 2] = cc[2]; fanLut[o + 3] = 255; av[0] += cc[0]; av[1] += cc[1]; av[2] += cc[2]; });
            if (seg) { const o = (200 + f) * 4; fanLut[o] = av[0] / seg.length; fanLut[o + 1] = av[1] / seg.length; fanLut[o + 2] = av[2] / seg.length; fanLut[o + 3] = 255; }
          }
          gl.bindTexture(gl.TEXTURE_2D, tFan); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, fanLut);
          const zr = man.zmax - man.zmin; const vw = [view.x, view.y, view.k, view.k];
          let sig = `${W}x${H}|${S.style}|${S.sel}|${S.hot}|${S.labels}|${S.mounts}|${S.cables}|${pickReq ? 1 : 0}|${vw.map(v => v.toFixed(2)).join(',')}|${gs.map(g => eCur[g.g].toFixed(4)).join(',')}|`;
          for (let q = 0; q < 207 * 4; q += 4) sig += fanLut[q] + fanLut[q + 1] * 3 + fanLut[q + 2] * 7 + ',';
          if (S.tele) sig += gs.map(g => S.tele!(g.g)?.headline ?? '').join('|');
          if (sig === lastSig && readyRef.current) return; lastSig = sig;
          const styleI = S.style === 'cinematic' ? 0 : S.style === 'holo' ? 1 : 2;
          // 1) Kabel und Schläuche
          const useT = S.cables && man.cables.length > 0;
          gl.bindFramebuffer(gl.FRAMEBUFFER, fb.f); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.viewport(0, 0, W, H);
          gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          if (useT) {
            const fpx = man.cam.lens / man.cam.sensor * man.w; const verts: number[] = [];
            for (const cb of man.cables) {
              const pts = cablePoints(cb, off).map(proj); let len = 0; let prev: V3 | null = null;
              const cpts = cablePoints(cb, off);
              for (let i = 0; i < pts.length; i++) {
                const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let tx2 = b[0] - a[0], ty2 = b[1] - a[1]; const tl = Math.hypot(tx2, ty2) || 1; tx2 /= tl; ty2 /= tl;
                if (prev) len += Math.hypot(cpts[i][0] - prev[0], cpts[i][1] - prev[1], cpts[i][2] - prev[2]); prev = cpts[i];
                const rp = Math.max(0.6, cb.r * fpx / pts[i][2]); const z = (pts[i][2] - man.zmin) / zr;
                const nx = -ty2 * rp, ny = tx2 * rp;
                if (i === 0 && verts.length) { const lx = verts.length - 6; verts.push(...verts.slice(lx, lx + 6)); verts.push(pts[i][0] + nx, pts[i][1] + ny, z, 1, len, 0); }   // getrennte Streifen
                verts.push(pts[i][0] + nx, pts[i][1] + ny, z, 1, len, 0, pts[i][0] - nx, pts[i][1] - ny, z, -1, len, 0);
              }
            }
            gl.useProgram(tprog); gl.bindVertexArray(tVao); gl.bindBuffer(gl.ARRAY_BUFFER, tbuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.DYNAMIC_DRAW);
            gl.uniform4fv(TU('uView'), vw); gl.uniform2f(TU('uCanvas'), W, H); gl.uniform1i(TU('uStyle'), styleI);
            gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.drawArrays(gl.TRIANGLE_STRIP, 0, verts.length / 6); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(null);
          }
          gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
          // 2) Ebenen zusammensetzen
          gl.useProgram(prog); gl.bindVertexArray(triVao);
          const A: number[] = [], Bv: number[] = [], C: number[] = [], D: number[] = [], Sp: number[] = [], Ht: number[] = [];
          const selI = S.sel ? gs.findIndex(g => g.g === S.sel) + 1 : 0, hotI = S.hot ? gs.findIndex(g => g.g === S.hot) + 1 : 0;
          for (const g of gs) {
            const x = xf[g.g]; const sep = separation(off, g); const t = S.tele?.(g.g);
            A.push(x.p0[0], x.p0[1], x.p1[0], x.p1[1]);
            Bv.push(1 / x.s, x.dz / zr, Math.exp(-sep / 0.02), selI && selI !== gs.indexOf(g) + 1 ? 0.28 : 1);
            C.push(...g.crop); D.push(g.at[0], g.at[1], isGlass(g.g) ? 1 : 0, t?.measured && t.temp != null ? 1 : 0);
            for (let f = 0; f < 8; f++) Sp.push(f < 7 ? spill(man, off, g.g, f) : 0);
            Ht.push(...(t?.measured && t.temp != null ? heatRGB(t.temp) : [0, 0, 0]));
          }
          gl.uniform1i(U('uN'), N); gl.uniform4fv(U('uA'), A); gl.uniform4fv(U('uB'), Bv); gl.uniform4fv(U('uC'), C); gl.uniform4fv(U('uD'), D); gl.uniform4fv(U('uSp'), Sp); gl.uniform3fv(U('uHeat'), Ht);
          const lt = man.lights.slice(0, 7); gl.uniform1i(U('uNL'), lt.length);
          gl.uniform1iv(U('uLt'), [...lt.map(l => l.tex), 0, 0, 0, 0, 0, 0, 0].slice(0, 7)); gl.uniform1iv(U('uLc'), [...lt.map(l => l.ch), 0, 0, 0, 0, 0, 0, 0].slice(0, 7));
          gl.uniform1iv(U('uLf'), [...lt.map(l => l.fan), 0, 0, 0, 0, 0, 0, 0].slice(0, 7)); gl.uniform1fv(U('uLs'), [...lt.map(l => l.scale), 0, 0, 0, 0, 0, 0, 0].slice(0, 7));
          gl.uniform2f(U('uAtlas'), man.aw, man.ah); gl.uniform2f(U('uCanvas'), W, H); gl.uniform4fv(U('uView'), vw);
          gl.uniform1f(U('uBase'), man.baseScale); gl.uniform1f(U('uLed'), 1); gl.uniform1f(U('uDpr'), dpr); gl.uniform1f(U('uZoom'), view.k);
          gl.uniform1i(U('uStyle'), styleI); gl.uniform1i(U('uSel'), selI); gl.uniform1i(U('uHot'), hotI); gl.uniform1i(U('uTubes'), useT ? 1 : 0);
          gl.uniform3fv(U('uAcc'), accentRGB(c));
          const bind = (u: number, n: string, t: WebGLTexture, three = false) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(three ? gl.TEXTURE_3D : gl.TEXTURE_2D, t); gl.uniform1i(U(n), u); };
          const bindAll = (bloom: WebGLTexture) => {
            bind(0, 'tCtx', tCtx); bind(1, 'tIso', tIso); bind(2, 'tGeo', tGeo); bind(3, 'tLid', tLid); bind(4, 'tL0', tL[0]); bind(5, 'tL1', tL[1]); bind(6, 'tL2', tL[2]);
            bind(7, 'tFan', tFan); bind(8, 'tTubeC', fb!.tc); bind(9, 'tTubeD', fb!.td); bind(10, 'tBloom', bloom); bind(11, 'tTone', tTone, true);
          };
          if (pickReq) {
            const pr = pickReq; pickReq = null; bindAll(blank); gl.bindFramebuffer(gl.FRAMEBUFFER, fb.pick); gl.viewport(0, 0, W, H);
            const px = Math.round(pr.x * dpr), py = H - 1 - Math.round(pr.y * dpr);
            gl.enable(gl.SCISSOR_TEST); gl.scissor(px, py, 1, 1); gl.uniform1i(U('uPass'), 2); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
            const pxl = new Uint8Array(4); gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pxl);
            const id = pxl[0]; const g = id > 0 && id <= N ? gs[id - 1].g : null; const pick = g === 'shell' && !pr.click ? null : g;
            if (pr.click) setSel(s => (g && s !== g ? g : null)); else setHot(pick);
          }
          fb.glow.begin(); bindAll(blank); gl.uniform1i(U('uPass'), 0); gl.uniform2f(U('uCanvas'), fb.glow.bw, fb.glow.bh);
          gl.uniform4fv(U('uView'), [view.x * fb.glow.bw / W, view.y * fb.glow.bh / H, view.k * fb.glow.bw / W, view.k * fb.glow.bh / H]); gl.uniform1i(U('uTubes'), 0);
          gl.drawArrays(gl.TRIANGLES, 0, 3); fb.glow.blur(1.8);
          gl.useProgram(prog); gl.bindVertexArray(triVao); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
          gl.uniform2f(U('uCanvas'), W, H); gl.uniform4fv(U('uView'), vw); gl.uniform1i(U('uTubes'), useT ? 1 : 0); bindAll(fb.glow.tex); gl.uniform1i(U('uPass'), 1);
          gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
          // 3) Beschriftungen, Montagelinien, Live-Werte (2D)
          const o = ov.current; if (o) {
            if (o.width !== W || o.height !== H) { o.width = W; o.height = H; }
            const x2 = o.getContext('2d')!; x2.setTransform(1, 0, 0, 1, 0, 0); x2.clearRect(0, 0, W, H);
            const toS = (p: V3): [number, number] => { const q = proj(p); return [view.x + q[0] * view.k, view.y + q[1] * view.k]; };
            const ink = S.style === 'blueprint' ? 'rgba(190,225,255,' : S.style === 'holo' ? 'rgba(90,210,255,' : 'rgba(225,232,240,';
            if (S.mounts) {
              x2.lineWidth = 1 * dpr; x2.setLineDash([4 * dpr, 4 * dpr]);
              for (const g of gs) {
                if (!g.parent || (eCur[g.g] ?? 0) < 0.04) continue;
                for (const m of g.mount) {
                  const a = toS(add3(m, off[g.parent] ?? [0, 0, 0])), b = toS(add3(m, off[g.g])); if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 8 * dpr) continue;
                  x2.strokeStyle = ink + '0.55)'; x2.beginPath(); x2.moveTo(a[0], a[1]); x2.lineTo(b[0], b[1]); x2.stroke();
                  x2.setLineDash([]); x2.beginPath(); x2.arc(a[0], a[1], 4 * dpr, 0, Math.PI * 2); x2.stroke(); x2.beginPath(); x2.moveTo(a[0] - 7 * dpr, a[1]); x2.lineTo(a[0] + 7 * dpr, a[1]); x2.moveTo(a[0], a[1] - 7 * dpr); x2.lineTo(a[0], a[1] + 7 * dpr); x2.stroke();
                  x2.fillStyle = ink + '0.85)'; x2.beginPath(); x2.arc(b[0], b[1], 2.2 * dpr, 0, Math.PI * 2); x2.fill(); x2.setLineDash([4 * dpr, 4 * dpr]);
                }
              }
              x2.setLineDash([]);
            }
            if (S.labels) {
              // Beschriftungen als ruhige Spalten links und rechts des Modells mit feinen Führungslinien
              let ux0 = 1e9, ux1 = -1e9; for (const g of gs) { const r = layerRect(g, xf[g.g]); ux0 = Math.min(ux0, view.x + r[0] * view.k); ux1 = Math.max(ux1, view.x + r[2] * view.k); }
              const mid = (ux0 + ux1) / 2;
              const items: { g: string; ax: number; ay: number; side: number; y: number; t1: string; t2: string }[] = [];
              for (const g of gs) {
                if (g.g === 'shell' || S.sel) continue;   // im Fokus zeigt die Karte die Werte
                const a = toS(add3(g.c, off[g.g])); const t = S.tele?.(g.g); const dm = dimsMM(g);
                const t2 = S.style === 'blueprint' ? `${dm[0]} × ${dm[1]} × ${dm[2]} mm` : t?.headline ?? '';
                items.push({ g: g.g, ax: a[0], ay: a[1], side: a[0] < mid ? -1 : 1, y: a[1], t1: g.label, t2 });
              }
              const gap = 34 * dpr, top = (bare ? 110 : 64) * dpr, bot = H - (bare ? 180 : 96) * dpr;
              for (const side of [-1, 1]) {
                const col = items.filter(i => i.side === side).sort((p, q) => p.ay - q.ay);
                for (let i = 0; i < col.length; i++) col[i].y = Math.max(col[i].ay, i ? col[i - 1].y + gap : top);
                for (let i = col.length - 1; i >= 0; i--) col[i].y = Math.min(col[i].y, i < col.length - 1 ? col[i + 1].y - gap : bot);
              }
              const xl = Math.max(150 * dpr, ux0 - 30 * dpr), xr = Math.min(W - 150 * dpr, ux1 + 30 * dpr);
              for (const it of items) {
                const x = it.side < 0 ? xl : xr; const on = it.g === S.hot || it.g === S.sel;
                x2.strokeStyle = ink + (on ? '0.75)' : '0.32)'); x2.lineWidth = dpr; x2.beginPath(); x2.moveTo(it.ax, it.ay); x2.lineTo(x + (it.side < 0 ? 10 : -10) * dpr, it.y); x2.lineTo(x, it.y); x2.stroke();
                x2.fillStyle = ink + (on ? '1)' : '0.75)'); x2.beginPath(); x2.arc(it.ax, it.ay, 2 * dpr, 0, Math.PI * 2); x2.fill();
                x2.textAlign = it.side < 0 ? 'right' : 'left'; const tx = x + (it.side < 0 ? -6 : 6) * dpr;
                x2.font = `500 ${12 * dpr}px 'Saira Semi Condensed', system-ui, sans-serif`; x2.fillStyle = ink + (on ? '1)' : '0.85)'); x2.fillText(it.t1, tx, it.y + (it.t2 ? -2 : 4) * dpr);
                if (it.t2) { x2.font = `500 ${11 * dpr}px 'Chakra Petch', system-ui, sans-serif`; x2.fillStyle = ink + '0.6)'; x2.fillText(it.t2, tx, it.y + 12 * dpr); }
              }
            }
          }
          fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
          if (!readyRef.current) { readyRef.current = true; setReady(true); }
        };
        raf = requestAnimationFrame(frame);
      } catch (e) { if (alive) setErr(String((e as Error)?.message ?? e)); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); release(); };
  }, [man, pkg, bare, reduce]);
  const readyRef = useRef(false);
  const pick = (ev: React.MouseEvent, click: boolean) => {
    const c = cv.current as (HTMLCanvasElement & { __pick?: (x: number, y: number, click: boolean) => void }) | null; if (!c?.__pick) return;
    const r = c.getBoundingClientRect(); c.__pick(ev.clientX - r.left, ev.clientY - r.top, click);
  };
  const lastMove = useRef(0);
  const groups = man?.groups ?? [];
  const selG = groups.find(g => g.g === sel); const selT = sel ? tele?.(sel) : null;
  const toggleRemoved = (g: string) => setRemoved(r => r.includes(g) ? r.filter(x => x !== g) : [...r, g]);
  if (err) return <div className="xv xv-err" role="img" aria-label={label}><p className="dim small">Explosionsansicht nicht verfügbar: {err}</p></div>;
  return (
    <div ref={wrap} className={`xv xv-${style}${bare ? ' bare' : ''}`}>
      <canvas ref={cv} className="xv-gl" role="img" aria-label={label} style={{ opacity: ready ? 1 : 0 }}
        onMouseMove={e => { const n = performance.now(); if (n - lastMove.current > 50) { lastMove.current = n; pick(e, false); } }}
        onMouseLeave={() => setHot(null)} onClick={e => pick(e, true)} onDoubleClick={() => setSel(null)} />
      <canvas ref={ov} className="xv-ov" aria-hidden="true" />
      {!ready && <div className="xv-load dim small">Explosionsansicht wird geladen …</div>}
      {!bare && <>
        <div className="xv-top">
          <div className="seg" role="group" aria-label="Darstellung der Explosionsansicht">
            {X_STYLES.map(([k, l]) => <button key={k} className={style === k ? 'on' : ''} aria-pressed={style === k} onClick={() => onStyle?.(k)}>{l}</button>)}
          </div>
        </div>
        <div className="xv-bar">
          <label className="xv-deg"><span>Explosionsgrad</span>
            <input type="range" min={0} max={100} value={Math.round(deg * 100)} aria-label="Explosionsgrad in Prozent" disabled={!!playing}
              onChange={e => { setDeg(+e.target.value / 100); }} />
            <b className="num">{Math.round(deg * 100)} %</b></label>
          <button className="xv-btn" disabled={!!playing} onClick={() => startPlay('disassemble')}>Demontage abspielen</button>
          <button className="xv-btn" disabled={!!playing} onClick={() => startPlay('assemble')}>Zusammenbau abspielen</button>
          <div className="xv-tg">
            <label className="as-chk"><input type="checkbox" checked={labels} onChange={e => setLabels(e.target.checked)} /> Beschriftungen</label>
            <label className="as-chk"><input type="checkbox" checked={mounts} onChange={e => setMounts(e.target.checked)} /> Montagelinien</label>
            <label className="as-chk"><input type="checkbox" checked={cables} onChange={e => setCables(e.target.checked)} /> Kabel und Schläuche</label>
          </div>
          <div className="xv-parts" role="group" aria-label="Bauteile einzeln ausbauen">
            {DISASSEMBLY.filter(g => groups.some(q => q.g === g)).map(g => { const q = groups.find(x => x.g === g)!; const on = removed.includes(g);
              return <button key={g} className={`xv-chip${on ? ' on' : ''}${sel === g ? ' sel' : ''}`} aria-pressed={on} title={on ? 'wieder einbauen' : 'einzeln ausbauen'} onClick={() => toggleRemoved(g)}>{q.label}</button>; })}
          </div>
        </div>
        {selG && <aside className="xv-card" aria-live="polite">
          <div className="xv-card-h"><h3>{selG.label}</h3><button className="btn sm ghost" onClick={() => setSel(null)} aria-label="Fokus lösen">×</button></div>
          {selT?.rows.length ? <table className="xv-rows"><tbody>{selT.rows.map(([k, v]) => <tr key={k}><th>{k}</th><td className="num">{v}</td></tr>)}</tbody></table>
            : <p className="dim small">Für dieses Bauteil gibt es keinen Sensor – keine Live-Werte.</p>}
          <p className="dim small">Hüllquader des Modells: {dimsMM(selG).join(' × ')} mm{selG.parent ? ` · montiert an: ${groups.find(g => g.g === selG.parent)?.label ?? selG.parent}` : ''}</p>
          {selG.g !== 'shell' && <button className="btn sm" onClick={() => toggleRemoved(selG.g)}>{removed.includes(selG.g) ? 'Wieder einbauen' : 'Einzeln ausbauen'}</button>}
        </aside>}
      </>}
    </div>
  );
}
const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
