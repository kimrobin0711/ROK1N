/*
 * Gemeinsame Bausteine der Produktansichten (digitaler Zwilling): Shader-Teile für Filmkurve (Blenders AgX „Punchy“ als 3D-LUT),
 * Farbtreue der LEDs, weicher Glow (Gauß) und Randabblendung sowie WebGL-Hilfen. Tastatur und Zonen-Geräte nutzen dieselben Teile.
 */
export const GLSL_COMMON = `
vec3 lin(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055, vec3(2.4)), step(0.04045, c)); }
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
// Bildaufbereitung exakt wie im Renderer (log2-Eingang der 3D-LUT)
vec3 tone(highp sampler3D lut, vec3 col){ vec3 t = clamp((log2(max(col, vec3(exp2(-12.47393)))) + 12.47393) / 16.499999, 0., 1.); return texture(lut, (t * 32. + 0.5) / 33.).rgb; }
// Farbtreue: wo LED-Licht überwiegt, Farbton und Sättigung der echten Farbe erhalten (die Filmkurve allein bleicht kräftige Farben aus)
vec3 vivid(vec3 outc, vec3 col, vec3 light){
  float f = clamp(dot(light, LUMA) / max(dot(col, LUMA), 1e-5), 0., 1.);
  if (f <= 0.01) return outc;
  vec3 hue = pow(col / max(max(col.r, col.g), max(col.b, 1e-6)), vec3(1. / 2.2));
  float lo = dot(outc, LUMA); vec3 v = hue * (lo / max(dot(hue, LUMA), 1e-4)); v /= max(1., max(v.r, max(v.g, v.b)));
  v = mix(v, outc, smoothstep(0.8, 1.0, lo));
  return mix(outc, v, f * 0.75);
}
// weiche Randabblendung des gerenderten Bildes (das Modell darf größer skaliert werden als das Bild)
float edgeFade(vec2 uv){ vec2 e = smoothstep(vec2(0.), vec2(0.02, 0.07), uv) * smoothstep(vec2(0.), vec2(0.02, 0.07), 1. - uv); return e.x * e.y; }
// Glow-Quelle weich begrenzt
vec3 glowSrc(vec3 l){ float m = max(l.r, max(l.g, l.b)); return l / (1. + m / 1.5); }
`;
export const BLUR_VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }`;
export const BLUR_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D t; uniform vec2 dir;
void main(){ float w[7] = float[7](0.1585, 0.1465, 0.1157, 0.0781, 0.0451, 0.0222, 0.0094); vec3 s = texture(t, uv).rgb * w[0];
  for (int i = 1; i < 7; i++) { s += (texture(t, uv + dir*float(i)).rgb + texture(t, uv - dir*float(i)).rgb) * w[i]; } o = vec4(s, 1.); }`;

export function program(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const mk = (t: number, src: string) => { const s = gl.createShader(t)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? ''); return s; };
  const p = gl.createProgram()!; gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? ''); return p;
}
export function fullscreenTri(gl: WebGL2RenderingContext) {
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}
export function texture2D(gl: WebGL2RenderingContext, src: TexImageSource | null, nearest: boolean, w = 1, h = 1): WebGLTexture {
  const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const f = nearest ? gl.NEAREST : gl.LINEAR; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t;
}
/** Modell-Dateien immer beim Server nachfragen (ETag → meist 304): nach einem Update dürfen keine alten Renderings aus dem Cache kommen. */
export const NOCACHE: RequestInit = { cache: 'no-cache' };
export async function loadBitmap(url: string): Promise<ImageBitmap> {
  const r = await fetch(url, NOCACHE); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}
export function lut3D(gl: WebGL2RenderingContext, img: ImageBitmap): WebGLTexture {
  const lc = new OffscreenCanvas(33 * 33, 33).getContext('2d')!; lc.drawImage(img, 0, 0); const lp = lc.getImageData(0, 0, 33 * 33, 33).data;
  const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_3D, t); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 33, 33, 33, 0, gl.RGBA, gl.UNSIGNED_BYTE, lp);
  for (const pn of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, pn, gl.LINEAR);
  for (const pn of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, pn, gl.CLAMP_TO_EDGE);
  return t;
}
/** Glow-Puffer in Viertelauflösung mit getrenntem Gauß-Filter. render() zeichnet die Lichtquelle hinein, blur() weicht sie auf. */
export function glowBuffer(gl: WebGL2RenderingContext, w: number, h: number) {
  const half = !!gl.getExtension('EXT_color_buffer_float'); const bw = Math.max(1, w >> 2), bh = Math.max(1, h >> 2);
  const mkT = () => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, half ? gl.RGBA16F : gl.RGBA8, bw, bh); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  const tex = mkT(), tmp = mkT(); const fbs = [tex, tmp].map(t => { const f = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return f; });
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const bp = program(gl, BLUR_VS, BLUR_FS);
  return {
    tex, bw, bh,
    begin() { gl.bindFramebuffer(gl.FRAMEBUFFER, fbs[0]); gl.viewport(0, 0, bw, bh); },
    blur(spread = 1.6) {
      gl.useProgram(bp); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(gl.getUniformLocation(bp, 't'), 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbs[1]); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform2f(gl.getUniformLocation(bp, 'dir'), spread / bw, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbs[0]); gl.bindTexture(gl.TEXTURE_2D, tmp); gl.uniform2f(gl.getUniformLocation(bp, 'dir'), 0, spread / bh); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
  };
}
/** Modell möglichst groß in die freie Fläche einpassen (bbox in Bildpixeln). Liefert das Zeichenrechteck in Anteilen der Leinwand. */
export function fitRect(W: number, H: number, cssW: number, man: { w: number; h: number }, bb: number[], compact = false, mx = 1.06, my = 1.12): number[] {
  const dpr = W / Math.max(1, cssW); const pt = (compact ? 8 : 64) * dpr, pb = (compact ? 8 : 60) * dpr, pl = (compact ? 8 : 20) * dpr;
  const aw = W - 2 * pl, aH = H - pt - pb; const bw0 = (bb[2] - bb[0]) * mx, bh0 = (bb[3] - bb[1]) * my;
  const k = Math.max(0.05, Math.min(aw / bw0, aH / bh0)); const vw = man.w * k, vh = man.h * k;
  const x0 = pl + aw / 2 - (bb[0] + bb[2]) / 2 * k, y0 = pt + aH / 2 - (bb[1] + bb[3]) / 2 * k;
  return [x0 / W, y0 / H, vw / W, vh / H];
}
export function accentRGB(el: Element): [number, number, number] {
  const acc = getComputedStyle(el).getPropertyValue('--acc').trim() || '#00e5ff'; const ah = acc.startsWith('#') && acc.length >= 7 ? acc : '#00e5ff';
  return [parseInt(ah.slice(1, 3), 16) / 255, parseInt(ah.slice(3, 5), 16) / 255, parseInt(ah.slice(5, 7), 16) / 255];
}
/** Merkt sich alle angelegten GL-Objekte; release() gibt die seit dem Aufruf angelegten wieder frei (Wechsel der Ansicht ohne Speicherleck). */
export function glTracker(gl: WebGL2RenderingContext): () => void {
  type G = WebGL2RenderingContext & { __trk?: [string, unknown][] } & Record<string, unknown>;
  const g = gl as G;
  if (!g.__trk) {
    g.__trk = [];
    for (const [m, d] of [['createTexture', 'deleteTexture'], ['createFramebuffer', 'deleteFramebuffer'], ['createBuffer', 'deleteBuffer'], ['createProgram', 'deleteProgram'], ['createShader', 'deleteShader']]) {
      const o = (g[m] as (...a: unknown[]) => unknown).bind(gl);
      g[m] = (...a: unknown[]) => { const r = o(...a); g.__trk!.push([d, r]); return r; };
    }
  }
  const start = g.__trk.length;
  return () => { for (const [d, r] of g.__trk!.splice(start)) (g[d] as (x: unknown) => void).call(gl, r); };
}
