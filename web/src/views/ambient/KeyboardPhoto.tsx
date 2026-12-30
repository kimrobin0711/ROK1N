import { glTracker, NOCACHE } from './photoGL';
import { useEffect, useRef, useState } from 'react';
import { ambient, type AmbientState, type Device } from '../../lib/ambient';
import { matchTwin, useTwin } from '../../lib/twin';

/*
 * Produktansicht der HyperX Alloy Origins: vorab mit Cycles gerendertes Modell, jede der 107 Tasten live in ihrer echten LED-Farbe.
 * Licht ist additiv: Bild = Grundbild (LEDs aus) + Tastenlicht (alle LEDs weiß gerendert) × Farbe der Taste, zu der das Pixel gehört.
 * Danach dieselbe Bildaufbereitung wie im Renderer (AgX, Look „Punchy“) – so entspricht die App dem gerenderten Prototyp.
 */
export type KbView = 'cinematic' | 'editor';
interface Man { w: number; h: number; keyScale: number; baseScale?: number; legend?: boolean; legendGain?: number; keyGain?: number; keys: { n: string; u: number; v: number }[] }

/* Vorschauhelligkeit: hellt nur Studiolicht und dunkle Materialien der virtuellen Darstellung auf – nie die echten LEDs. */
const PV_KEY = 'rok1n.preview.studio'; const pvSubs = new Set<() => void>();
export function getPreviewLight(): number { try { const v = parseFloat(localStorage.getItem(PV_KEY) ?? ''); return isFinite(v) ? Math.min(3, Math.max(0.3, v)) : 1; } catch { return 1; } }
export function setPreviewLight(v: number) { try { localStorage.setItem(PV_KEY, String(Math.min(3, Math.max(0.3, v)))); } catch { /* Speicher nicht verfügbar */ } pvSubs.forEach(f => f()); }
export function usePreviewLight(): [number, (v: number) => void] {
  const [v, setV] = useState(getPreviewLight);
  useEffect(() => { const f = () => setV(getPreviewLight()); pvSubs.add(f); return () => { pvSubs.delete(f); }; }, []);
  return [v, setPreviewLight];
}
/* Beleuchtungsprofil der Vorschau (nur Darstellung, nie die echte Hardwarehelligkeit) */
export type PvProfile = 'natural' | 'cinematic' | 'immersive';
/** studio gilt nur für Ansichten ohne eigene Lichtsets; sonst bringt jeder Modus sein eigenes gerendertes Raum-/Studiolicht mit */
export const PV_PROFILES: Record<PvProfile, { label: string; hint: string; studio: number; led: number; bloom: number; strip: number; vig: number }> = {
  natural: { label: 'Natural', hint: 'Der echte Arbeitsplatz bei normalem Raumlicht', studio: 1.0, led: 0.9, bloom: 0.55, strip: 1.0, vig: 0 },
  cinematic: { label: 'Cinematic', hint: 'Produktfotografie: Flächenlichter, Lichtkanten, weiche Schatten', studio: 0.62, led: 1.0, bloom: 0.8, strip: 0.8, vig: 0.35 },
  immersive: { label: 'Immersive', hint: 'Dunkler Raum, das RGB-Licht trägt das Bild', studio: 0.25, led: 1.35, bloom: 1.2, strip: 1.7, vig: 0.15 },
};
const PP_KEY = 'rok1n.preview.profile';
export function getPvProfile(): PvProfile { try { const v = localStorage.getItem(PP_KEY); return v === 'cinematic' || v === 'immersive' ? v : 'natural'; } catch { return 'natural'; } }
export function setPvProfile(v: PvProfile) { try { localStorage.setItem(PP_KEY, v); } catch { /* egal */ } pvSubs.forEach(f => f()); }
export function usePvProfile(): PvProfile {
  const [p, setP] = useState(getPvProfile);
  useEffect(() => { const f = () => setP(getPvProfile()); pvSubs.add(f); return () => { pvSubs.delete(f); }; }, []);
  return p;
}
export function PreviewProfilePicker() {
  const p = usePvProfile();
  return (
    <div className="as-pvprofile" role="group" aria-label="Beleuchtungsprofil der Vorschau" title="Verändert nur die Darstellung, nicht die Helligkeit der echten LEDs">
      {(Object.keys(PV_PROFILES) as PvProfile[]).map(k => <button key={k} aria-pressed={p === k} title={PV_PROFILES[k].hint} onClick={() => setPvProfile(k)}>{PV_PROFILES[k].label}</button>)}
    </div>
  );
}

export function PreviewLightSlider() {
  const [v, set] = usePreviewLight();
  return (
    <label className="as-pvlight" title="Hellt nur die Darstellung auf (Studiolicht, dunkle Materialien). Die echten RGB-Geräte bleiben unverändert.">
      <span>Vorschau-Helligkeit</span>
      <input type="range" min={0.3} max={3} step={0.05} value={v} onChange={e => set(+e.target.value)} aria-label="Helligkeit der Vorschau" />
      <b>{Math.round(v * 100)} %</b>
    </label>
  );
}

const VS = `#version 300 es
in vec2 p; out vec2 uv; uniform vec4 uRect;
void main(){ vec2 s = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); uv = (s - uRect.xy) / uRect.zw; gl_Position = vec4(p,0.,1.); }`;
const FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D tBase, tKey, tId, tLut, tSel, tBloom, tLeg; uniform highp sampler3D tTone; uniform float uKey, uBase, uBloomAmt, uLeg, uStudio, uGain; uniform int uPass; uniform vec3 uAcc; uniform vec2 uPx;
vec3 agxC(vec3 x){ vec3 x2 = x*x, x4 = x2*x2; return 15.5*x4*x2 - 40.14*x4*x + 31.96*x4 - 6.868*x2*x + 0.4298*x2 + 0.1191*x - 0.00232; }
vec3 agx(vec3 v){
  const mat3 m = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  const mat3 mi = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  const float lo = -12.47393, hi = 4.026069;
  v = m * max(v, vec3(1e-10)); v = clamp(log2(v), lo, hi); v = (v - lo) / (hi - lo); v = agxC(v);
  float l = dot(v, vec3(0.2126, 0.7152, 0.0722)); v = pow(max(v, vec3(0.)), vec3(1.35)); v = l + 1.4 * (v - l);   // Look „Punchy“
  return pow(max(mi * v, vec3(0.)), vec3(1./2.2));
}
vec3 lin(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055, vec3(2.4)), step(0.04045, c)); }
vec3 idAt(vec2 p){ return texelFetch(tId, ivec2(p * vec2(textureSize(tId, 0))), 0).rgb * 255.; }
void main(){
  if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) { o = vec4(0., 0., 0., 1.); return; }
  float k = texture(tKey, uv).r; k = k*k*uKey;
  vec3 id = idAt(uv); int key = int(id.g + 0.5);
  vec3 c = id.r > 0.5 ? lin(texelFetch(tLut, ivec2(key, 0), 0).rgb) : vec3(0.);
  // durchleuchtete Beschriftung: selbstleuchtend in der Tastenfarbe (nur auf echten Kappen)
  float lg = lin(vec3(texture(tLeg, uv).r)).r; vec3 leg = id.b > 127. ? c * lg * uLeg : vec3(0.);
  vec3 light = c * k * uGain + leg;
  // Glow-Quelle weich begrenzt: helle LED-Kerne dürfen nicht zu einem großen Schleier verschmieren
  if (uPass == 0) { float m = max(light.r, max(light.g, light.b)); o = vec4(light / (1. + m / 1.5), 1.); return; }
  vec3 b = texture(tBase, uv).rgb; vec3 col = b*b*uBase*uStudio*(1. - 0.85*lg*step(0.02, max(c.r, max(c.g, c.b)))) + light;
  vec2 bu = vec2(uv.x, 1.-uv.y);
  // weicher, lokal begrenzter Glow (nur mittlere Stufen – kein großflächiger Schleier)
  col += texture(tBloom, bu).rgb * uBloomAmt;
  // Bildaufbereitung exakt wie im Renderer: 3D-LUT aus Blenders AgX „Punchy“ (log2-Eingang)
  vec3 t = clamp((log2(max(col, vec3(exp2(-12.47393)))) + 12.47393) / 16.499999, 0., 1.);
  vec3 outc = texture(tTone, (t * 32. + 0.5) / 33.).rgb;
  // Farbtreue der LEDs: wo das Licht der Tasten überwiegt, Farbton und Sättigung der echten LED-Farbe erhalten (die Filmkurve allein bleicht kräftige Farben aus)
  const vec3 Y = vec3(0.2126, 0.7152, 0.0722);
  float f = clamp(dot(light, Y) / max(dot(col, Y), 1e-5), 0., 1.);
  if (f > 0.01) {
    vec3 hue = pow(col / max(max(col.r, col.g), max(col.b, 1e-6)), vec3(1. / 2.2));
    float lo = dot(outc, Y); vec3 vivid = hue * (lo / max(dot(hue, Y), 1e-4)); vivid /= max(1., max(vivid.r, max(vivid.g, vivid.b)));
    vivid = mix(vivid, outc, smoothstep(0.8, 1.0, lo));
    outc = mix(outc, vivid, f * 0.75);
  }
  // Auswahl: klare Kontur um die gewählten Kappen, unabhängig von ihrer Farbe
  float sel = texelFetch(tSel, ivec2(key, 0), 0).r;
  if (id.b > 127. && sel > 0.5) {
    bool edge = false;
    for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; vec3 n = idAt(uv + vec2(cos(a), sin(a)) * uPx * 2.5); if (n.b < 127. || int(n.g + 0.5) != key) edge = true; }
    outc = edge ? mix(outc, uAcc, 0.95) : outc + uAcc * 0.08;
  }
  // Bildränder weich ausblenden: das Modell darf größer als das gerenderte Bild skaliert werden, ohne sichtbare Kante
  vec2 e = smoothstep(vec2(0.), vec2(0.02, 0.07), uv) * smoothstep(vec2(0.), vec2(0.02, 0.07), 1. - uv);
  o = vec4(clamp(outc, 0., 1.) * e.x * e.y, 1.);
}`;

// Weicher Glow: getrennter Gauß-Filter (13 Abgriffe) auf dem Lichtpuffer in Viertelauflösung – keine Blockartefakte
const BVS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }`;
const BFS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D t; uniform vec2 dir;
void main(){ float w[7] = float[7](0.1585, 0.1465, 0.1157, 0.0781, 0.0451, 0.0222, 0.0094); vec3 s = texture(t, uv).rgb * w[0];
  for (int i = 1; i < 7; i++) { s += (texture(t, uv + dir*float(i)).rgb + texture(t, uv - dir*float(i)).rgb) * w[i]; } o = vec4(s, 1.); }`;

export function KeyboardPhoto({ st, view, selected, onKey, compact }: { st: AmbientState; view: KbView; selected?: Set<number>; onKey?: (led: number, add: boolean) => void; compact?: boolean }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [err, setErr] = useState<string>(); const [ready, setReady] = useState(false);
  const stRef = useRef(st); stRef.current = st; const selRef = useRef(selected); selRef.current = selected;
  const pickRef = useRef<((x: number, y: number) => number | null) | null>(null);
  // Modell aus dem digitalen Zwilling: eigenes Modell des Geräts oder (klar gekennzeichnet) das Ersatzmodell
  const reg = useTwin(); const kbDev = st.devices.find(d => d.type === 'Keyboard');
  const own = reg && kbDev ? matchTwin(reg, kbDev.name, 'Keyboard') : undefined;
  const model = own?.views ? own : reg?.components.find(c => c.kind === 'Keyboard' && c.status === 'ready');
  const base = model?.views?.[view] ? `./${model.views[view]}` : `./photo/keyboard-v2/${view}/`;
  const note = own?.views ? `${own.vendor} ${own.model}` : kbDev ? `Ersatzmodell ${model ? `${model.vendor} ${model.model}` : ''} – für „${kbDev.name}“ gibt es noch kein eigenes Modell` : '';
  useEffect(() => {
    const BASE = base;
    const canvas = cv.current!; let alive = true, raf = 0; setReady(false); setErr(undefined);
    const gl = canvas.getContext('webgl2', { antialias: false });
    if (!gl) { setErr('WebGL 2 ist hier nicht verfügbar.'); return; }
    const release = glTracker(gl);
    const half = !!gl.getExtension('EXT_color_buffer_float');
    const mk = (t: number, src: string) => { const s = gl.createShader(t)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? ''); return s; };
    let prog: WebGLProgram;
    try { prog = gl.createProgram()!; gl.attachShader(prog, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, FS)); gl.bindAttribLocation(prog, 0, 'p'); gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? ''); }
    catch (e) { setErr(`Grafikfehler: ${(e as Error).message}`); return; }
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tex = (src: TexImageSource | null, nearest: boolean, w = 1, h = 1) => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const f = nearest ? gl.NEAREST : gl.LINEAR; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    (async () => {
      const man: Man = await (await fetch(BASE + 'manifest.json', NOCACHE)).json();
      const imgs = await Promise.all(['base.webp', 'key.webp', 'kid.png', '../../agx-lut.png', ...(man.legend ? ['legend.webp'] : [])].map(async f => createImageBitmap(await (await fetch(BASE + f, NOCACHE)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })));
      if (!alive) return;
      const tBase = tex(imgs[0], false), tKey = tex(imgs[1], false), tId = tex(imgs[2], true), tLeg = imgs[4] ? tex(imgs[4], false) : tex(null, true, 1, 1), tLut = tex(null, true, 256, 1), tSel = tex(null, true, 256, 1);
      const lut = new Uint8Array(256 * 4), sel = new Uint8Array(256 * 4);
      const lc = new OffscreenCanvas(33 * 33, 33).getContext('2d')!; lc.drawImage(imgs[3], 0, 0); const lp = lc.getImageData(0, 0, 33 * 33, 33).data;
      const tTone = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_3D, tTone); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 33, 33, 33, 0, gl.RGBA, gl.UNSIGNED_BYTE, lp);
      for (const pn of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, pn, gl.LINEAR);
      for (const pn of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, pn, gl.CLAMP_TO_EDGE);
      // Klicks: Tasten-ID auf der CPU nachschlagen (nur echte Kappen)
      const idc = new OffscreenCanvas(man.w, man.h).getContext('2d')!; idc.drawImage(imgs[2], 0, 0); const idPix = idc.getImageData(0, 0, man.w, man.h).data;
      // Umriss der Tastatur im Bild: danach wird sie in die verfügbare Fläche eingepasst (so groß wie möglich)
      const bb = [man.w, man.h, 0, 0]; for (let y = 0; y < man.h; y += 2) for (let x = 0; x < man.w; x += 2) if (idPix[(y * man.w + x) * 4 + 2] > 127) { if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y; }
      const bw = man.w >> 2, bh = man.h >> 2;
      const mkT = () => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, half ? gl.RGBA16F : gl.RGBA8, bw, bh); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
      const tBloom = mkT(), tTmp = mkT(); const tNoBloom = tex(null, true, 1, 1);
      let bprog: WebGLProgram; { bprog = gl.createProgram()!; gl.attachShader(bprog, mk(gl.VERTEX_SHADER, BVS)); gl.attachShader(bprog, mk(gl.FRAGMENT_SHADER, BFS)); gl.bindAttribLocation(bprog, 0, 'p'); gl.linkProgram(bprog); }
      const fbT = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbT); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tTmp, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, tBloom);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tBloom, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const U = (n: string) => gl.getUniformLocation(prog, n);
      let mapKey = ''; let map: (number | null)[] = []; let kbd: Device | undefined; let rect = [0, 0, 1, 1]; let lastSig = '';
      pickRef.current = (x, y) => {
        const px = Math.floor(((x / canvas.clientWidth) - rect[0]) / rect[2] * man.w), py = Math.floor(((y / canvas.clientHeight) - rect[1]) / rect[3] * man.h);
        if (px < 0 || py < 0 || px >= man.w || py >= man.h) return null; const o = (py * man.w + px) * 4;
        if (!idPix[o] || idPix[o + 2] < 127) return null; return map[idPix[o + 1]] ?? null;
      };
      setReady(true);
      const frame = () => {
        if (!alive) return; raf = requestAnimationFrame(frame); if (document.hidden || !canvas.clientWidth) return;
        const s = stRef.current; const k = s.devices.map(d => d.id + d.leds.length).join();
        // Taste im Bild → LED der echten Tastatur (über die Lage im Layout; bei der HyperX identisch)
        if (k !== mapKey) { mapKey = k; kbd = s.devices.find(d => d.type === 'Keyboard'); map = man.keys.map(key => { if (!kbd) return null; let best = -1, bd = 1e9; for (const l of kbd.leds) { if ((l[7] ?? 0) < 0) continue; const dd = (l[3] - key.u) ** 2 + ((l[4] - key.v) * 2.5) ** 2; if (dd < bd) { bd = dd; best = l[0]; } } return bd < 0.004 ? best : null; }); }
        const c = kbd ? ambient.frame?.colors[kbd.id] : undefined; const ss = selRef.current;
        lut.fill(0); sel.fill(0);
        map.forEach((li, i) => { if (li == null) return; if (c && c.length >= li * 3 + 3) { lut[i * 4] = c[li * 3]; lut[i * 4 + 1] = c[li * 3 + 1]; lut[i * 4 + 2] = c[li * 3 + 2]; lut[i * 4 + 3] = 255; } if (ss?.has(li)) sel[i * 4] = 255; });
        // nur neu zeichnen, wenn sich Farben, Auswahl, Größe oder Akzent geändert haben (spart Leistung bei ruhigen Szenen)
        const W0 = Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio)), H0 = Math.round(canvas.clientHeight * Math.min(2, devicePixelRatio));
        const studio = getPreviewLight(); let sig = `${W0}x${H0}|${studio}|`; for (let q = 0; q < 110 * 4; q++) sig += lut[q] + (sel[q] ? 'x' : ',');
        if (sig === lastSig) return; lastSig = sig;
        gl.bindTexture(gl.TEXTURE_2D, tLut); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, lut);
        gl.bindTexture(gl.TEXTURE_2D, tSel); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, sel);
        const W = Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio)), H = Math.round(canvas.clientHeight * Math.min(2, devicePixelRatio)); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
        gl.useProgram(prog);
        const bind = (u: number, n: string, t: WebGLTexture) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(U(n), u); };
        bind(4, 'tBloom', tNoBloom); bind(0, 'tBase', tBase); bind(1, 'tKey', tKey); bind(2, 'tId', tId); bind(3, 'tLut', tLut); bind(5, 'tSel', tSel); bind(7, 'tLeg', tLeg);
        gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_3D, tTone); gl.uniform1i(U('tTone'), 6);
        gl.uniform1f(U('uKey'), man.keyScale); gl.uniform1f(U('uBase'), man.baseScale ?? 1); gl.uniform1f(U('uBloomAmt'), 0.5); gl.uniform1f(U('uLeg'), man.legendGain ?? 16); gl.uniform1f(U('uGain'), man.keyGain ?? 1); gl.uniform1f(U('uStudio'), studio);
        const acc = getComputedStyle(canvas).getPropertyValue('--acc').trim() || '#00e5ff'; const ah = acc.startsWith('#') && acc.length >= 7 ? acc : '#00e5ff';
        gl.uniform3f(U('uAcc'), parseInt(ah.slice(1, 3), 16) / 255, parseInt(ah.slice(3, 5), 16) / 255, parseInt(ah.slice(5, 7), 16) / 255);
        gl.uniform2f(U('uPx'), 1 / man.w, 1 / man.h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, bw, bh); gl.uniform4f(U('uRect'), 0, 0, 1, 1); gl.uniform1i(U('uPass'), 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
        // Glow: horizontal (Licht → Zwischenpuffer), vertikal (→ Glow-Puffer); Abstand 1,6 Texel ≈ 25 px Radius in voller Auflösung
        gl.useProgram(bprog); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(gl.getUniformLocation(bprog, 't'), 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbT); gl.bindTexture(gl.TEXTURE_2D, tBloom); gl.uniform2f(gl.getUniformLocation(bprog, 'dir'), 1.6 / bw, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.bindTexture(gl.TEXTURE_2D, tTmp); gl.uniform2f(gl.getUniformLocation(bprog, 'dir'), 0, 1.6 / bh); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(prog);
        bind(0, 'tBase', tBase); bind(1, 'tKey', tKey); bind(2, 'tId', tId); bind(3, 'tLut', tLut); bind(5, 'tSel', tSel); bind(7, 'tLeg', tLeg); bind(4, 'tBloom', tBloom);
        gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_3D, tTone);
        // freie Fläche ohne die Bedienleisten oben/unten; Tastatur (plus Rand für Licht und Schatten) einpassen
        const dpr = W / Math.max(1, canvas.clientWidth); const pt = (compact ? 8 : 64) * dpr, pb = (compact ? 8 : 60) * dpr, pl = (compact ? 8 : 20) * dpr;
        const aw = W - 2 * pl, aH = H - pt - pb; const bw0 = (bb[2] - bb[0]) * 1.06, bh0 = (bb[3] - bb[1]) * 1.12;
        const kk = Math.max(0.05, Math.min(aw / bw0, aH / bh0)); const vw = man.w * kk, vh = man.h * kk;
        const x0 = pl + aw / 2 - (bb[0] + bb[2]) / 2 * kk, y0 = pt + aH / 2 - (bb[1] + bb[3]) / 2 * kk;
        rect = [x0 / W, y0 / H, vw / W, vh / H];
        gl.viewport(0, 0, W, H); gl.uniform4f(U('uRect'), rect[0], rect[1], rect[2], rect[3]); gl.uniform1i(U('uPass'), 1); gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      raf = requestAnimationFrame(frame);
    })().catch(e => alive && setErr(`Ansicht konnte nicht geladen werden: ${(e as Error).message}`));
    return () => { alive = false; cancelAnimationFrame(raf); release(); pickRef.current = null; };
  }, [base]);
  return (
    <div className="as-photo">
      <canvas ref={cv} role="img" aria-label="Produktansicht der Tastatur mit den aktuellen Tastenfarben" style={{ opacity: ready ? 1 : 0, cursor: onKey ? 'pointer' : undefined }}
        onClick={e => { if (!onKey || compact) return; const r = e.currentTarget.getBoundingClientRect(); const led = pickRef.current?.(e.clientX - r.left, e.clientY - r.top); if (led != null) onKey(led, e.shiftKey || e.ctrlKey || e.metaKey); }} />
      {!ready && !err && <div className="as-photo-load">Tastatur wird geladen …</div>}
      {ready && note && !compact && <div className={`as-photo-model${own?.views ? '' : ' warn'}`}>{note}</div>}
      {err && <div className="as-photo-load">{err}</div>}
    </div>
  );
}
