import { useEffect, useRef, useState } from 'react';
import { GLSL_COMMON, accentRGB, fitRect, fullscreenTri, glowBuffer, loadBitmap, lut3D, program, texture2D, glTracker, NOCACHE } from './photoGL';
import { getPreviewLight } from './KeyboardPhoto';

/*
 * Produktansicht für Geräte mit Beleuchtungszonen (Mauspad, Monitor-Rückseite …) aus dem digitalen Zwilling.
 * Bild = Grundbild (Licht aus) + Σ Zonenlicht (je Zone eigener Cycles-Pass, weiß gerendert) × echte Zonenfarbe
 *        [+ Bildschirminhalt über die gerenderte Bildschirm-UV]; danach Filmkurve, Farbtreue und Glow wie bei der Tastatur.
 */
export interface ZoneDef { key: string; label: string; file: string; scale: number; gain?: number; match?: string[]; side?: 'left' | 'right' | null; controllable?: boolean; strip?: { edge: string; a: number; b: number } }
export interface ZoneManifest { version: number; w: number; h: number; baseScale: number; bbox: number[]; zones: ZoneDef[]; screen?: { uv: string } }

const VS = `#version 300 es
in vec2 p; out vec2 uv; uniform vec4 uRect;
void main(){ vec2 s = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); uv = (s - uRect.xy) / uRect.zw; gl_Position = vec4(p,0.,1.); }`;
const FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D tBase, tZ0, tZ1, tZ2, tZ3, tZ4, tZ5, tZ6, tZ7, tId, tUV, tScr, tBloom; uniform highp sampler3D tTone;
uniform vec3 uZc[8]; uniform float uZs[8]; uniform float uBase, uStudio, uBloomAmt, uScr; uniform int uPass, uSel, uHasScr; uniform vec3 uAcc; uniform vec2 uPx;
${GLSL_COMMON}
vec4 idAt(vec2 p){ return texelFetch(tId, ivec2(clamp(p, 0., 0.9999) * vec2(textureSize(tId, 0))), 0) * 255.; }
void main(){
  if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) { o = vec4(0., 0., 0., 1.); return; }
  vec3 light = vec3(0.);
  float z;
  z = texture(tZ0, uv).r; light += uZc[0] * z*z * uZs[0];
  z = texture(tZ1, uv).r; light += uZc[1] * z*z * uZs[1];
  z = texture(tZ2, uv).r; light += uZc[2] * z*z * uZs[2];
  z = texture(tZ3, uv).r; light += uZc[3] * z*z * uZs[3];
  z = texture(tZ4, uv).r; light += uZc[4] * z*z * uZs[4];
  z = texture(tZ5, uv).r; light += uZc[5] * z*z * uZs[5];
  z = texture(tZ6, uv).r; light += uZc[6] * z*z * uZs[6];
  z = texture(tZ7, uv).r; light += uZc[7] * z*z * uZs[7];
  vec4 id = idAt(uv); vec3 scr = vec3(0.);
  if (uHasScr == 1 && id.g > 127.) {
    vec3 e = texelFetch(tUV, ivec2(uv * vec2(textureSize(tUV, 0))), 0).rgb * 255.;
    float u = (e.r * 16. + floor(e.g / 16.)) / 4095., v = (mod(e.g, 16.) * 256. + e.b) / 4095.;
    scr = lin(texture(tScr, vec2(u, 1. - v)).rgb) * uScr;
  }
  if (uPass == 0) { o = vec4(glowSrc(light + scr * 0.12), 1.); return; }
  vec3 b = texture(tBase, uv).rgb; vec3 col = b*b*uBase*uStudio + light + scr;
  col += texture(tBloom, vec2(uv.x, 1.-uv.y)).rgb * uBloomAmt;
  vec3 outc = vivid(tone(tTone, col), col, light + scr);
  int zi = int(id.r + 0.5);
  if (uSel > 0 && zi == uSel) {
    bool edge = false;
    for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; if (int(idAt(uv + vec2(cos(a), sin(a)) * uPx * 3.).r + 0.5) != zi) edge = true; }
    outc = edge ? mix(outc, uAcc, 0.9) : outc + uAcc * 0.05;
  }
  o = vec4(clamp(outc, 0., 1.) * edgeFade(uv), 1.);
}`;

export function DevicePhoto({ pkg, colors, selected, onZone, screen, compact, label }: {
  pkg: string; colors: (zones: ZoneDef[]) => (number[] | null)[]; selected?: number | null; onZone?: (zone: number | null) => void;
  screen?: { canvas: HTMLCanvasElement; version: number; gain?: number } | null; compact?: boolean; label?: string;
}) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [err, setErr] = useState<string>(); const [ready, setReady] = useState(false); const [hover, setHover] = useState<string | null>(null);
  const colRef = useRef(colors); colRef.current = colors; const selRef = useRef(selected); selRef.current = selected;
  const scrRef = useRef(screen); scrRef.current = screen;
  const pickRef = useRef<((x: number, y: number) => number | null) | null>(null); const manRef = useRef<ZoneManifest | null>(null);
  useEffect(() => {
    const BASE = pkg.endsWith('/') ? pkg : pkg + '/';
    const canvas = cv.current!; let alive = true, raf = 0; setReady(false); setErr(undefined);
    const gl = canvas.getContext('webgl2', { antialias: false });
    if (!gl) { setErr('WebGL 2 ist hier nicht verfügbar.'); return; }
    const release = glTracker(gl);
    let prog: WebGLProgram;
    try { prog = program(gl, VS, FS); } catch (e) { setErr(`Grafikfehler: ${(e as Error).message}`); return; }
    fullscreenTri(gl);
    (async () => {
      const r = await fetch(BASE + 'manifest.json', NOCACHE); if (!r.ok) throw new Error(`HTTP ${r.status}`); const man: ZoneManifest = await r.json(); manRef.current = man;
      const files = ['base.webp', 'zid.png', '../../agx-lut.png', ...man.zones.map(z => z.file), ...(man.screen ? [man.screen.uv] : [])];
      const imgs = await Promise.all(files.map(f => loadBitmap(BASE + f)));
      if (!alive) return;
      const tBase = texture2D(gl, imgs[0], false), tId = texture2D(gl, imgs[1], true), tTone = lut3D(gl, imgs[2]);
      const blank = texture2D(gl, null, true, 1, 1);
      const tZ = [0, 1, 2, 3, 4, 5, 6, 7].map(i => man.zones[i] ? texture2D(gl, imgs[3 + i], false) : blank);
      const tUV = man.screen ? texture2D(gl, imgs[3 + man.zones.length], true) : blank;
      const tScr = texture2D(gl, null, false, 1, 1); let scrVer = -1;
      const idc = new OffscreenCanvas(man.w, man.h).getContext('2d')!; idc.drawImage(imgs[1], 0, 0); const idPix = idc.getImageData(0, 0, man.w, man.h).data;
      const glow = glowBuffer(gl, man.w, man.h);
      const U = (n: string) => gl.getUniformLocation(prog, n);
      let rect = [0, 0, 1, 1]; let lastSig = '';
      pickRef.current = (x, y) => {
        const px = Math.floor(((x / canvas.clientWidth) - rect[0]) / rect[2] * man.w), py = Math.floor(((y / canvas.clientHeight) - rect[1]) / rect[3] * man.h);
        if (px < 0 || py < 0 || px >= man.w || py >= man.h) return null; const z = idPix[(py * man.w + px) * 4]; return z ? z - 1 : null;
      };
      setReady(true);
      const frame = () => {
        if (!alive) return; raf = requestAnimationFrame(frame); if (document.hidden || !canvas.clientWidth) return;
        const cols = colRef.current(man.zones); const s = scrRef.current; const studio = getPreviewLight();
        const W = Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio)), H = Math.round(canvas.clientHeight * Math.min(2, devicePixelRatio));
        const sig = `${W}x${H}|${studio}|${selRef.current ?? ''}|${s ? s.version : -1}|${cols.map(c => c ? c.join(',') : '-').join(';')}`;
        if (sig === lastSig) return; lastSig = sig;
        if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
        if (s && s.version !== scrVer) { scrVer = s.version; gl.bindTexture(gl.TEXTURE_2D, tScr); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s.canvas); }
        gl.useProgram(prog);
        const bind = (u: number, n: string, t: WebGLTexture, three = false) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(three ? gl.TEXTURE_3D : gl.TEXTURE_2D, t); gl.uniform1i(U(n), u); };
        const zc: number[] = [], zs: number[] = [];
        for (let i = 0; i < 8; i++) { const z = man.zones[i]; const c = cols[i]; const lc = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
          zc.push(...(c ? c.map(lc) : [0, 0, 0])); zs.push(z ? z.scale * (z.gain ?? 1) : 0); }
        gl.uniform3fv(U('uZc'), zc); gl.uniform1fv(U('uZs'), zs);
        gl.uniform1f(U('uBase'), man.baseScale); gl.uniform1f(U('uStudio'), studio); gl.uniform1f(U('uBloomAmt'), 0.5);
        gl.uniform1i(U('uHasScr'), man.screen && s ? 1 : 0); gl.uniform1f(U('uScr'), s?.gain ?? 1.0);
        gl.uniform1i(U('uSel'), selRef.current != null ? selRef.current + 1 : 0); gl.uniform3f(U('uAcc'), ...accentRGB(canvas)); gl.uniform2f(U('uPx'), 1 / man.w, 1 / man.h);
        const bindAll = () => { bind(0, 'tBase', tBase); tZ.forEach((t, i) => bind(i < 4 ? 1 + i : 6 + i, `tZ${i}`, t)); bind(5, 'tId', tId); bind(6, 'tUV', tUV); bind(7, 'tScr', tScr); bind(8, 'tTone', tTone, true); };
        bindAll(); bind(9, 'tBloom', blank);   // Glow-Puffer nicht gleichzeitig lesen und beschreiben (Rückkopplung)
        glow.begin(); gl.uniform4f(U('uRect'), 0, 0, 1, 1); gl.uniform1i(U('uPass'), 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
        glow.blur(1.6); gl.useProgram(prog); bindAll(); bind(9, 'tBloom', glow.tex);
        rect = fitRect(W, H, canvas.clientWidth, man, man.bbox, compact);
        gl.viewport(0, 0, W, H); gl.uniform4f(U('uRect'), rect[0], rect[1], rect[2], rect[3]); gl.uniform1i(U('uPass'), 1); gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      raf = requestAnimationFrame(frame);
    })().catch(e => alive && setErr(`Ansicht konnte nicht geladen werden: ${(e as Error).message}`));
    return () => { alive = false; cancelAnimationFrame(raf); release(); pickRef.current = null; };
  }, [pkg, compact]);
  const zoneName = (z: number | null) => z == null ? null : manRef.current?.zones[z]?.label ?? null;
  return (
    <div className="as-photo">
      <canvas ref={cv} role="img" aria-label={label ?? 'Produktansicht'} style={{ opacity: ready ? 1 : 0, cursor: onZone && hover ? 'pointer' : undefined }}
        onPointerMove={e => { if (!onZone) return; const r = e.currentTarget.getBoundingClientRect(); setHover(zoneName(pickRef.current?.(e.clientX - r.left, e.clientY - r.top) ?? null)); }}
        onPointerLeave={() => setHover(null)}
        onClick={e => { if (!onZone) return; const r = e.currentTarget.getBoundingClientRect(); onZone(pickRef.current?.(e.clientX - r.left, e.clientY - r.top) ?? null); }} />
      {!ready && !err && <div className="as-photo-load">Modell wird geladen …</div>}
      {err && <div className="as-photo-load">{err}</div>}
      {hover && <div className="as-photo-hover">Zone {hover}</div>}
    </div>
  );
}
