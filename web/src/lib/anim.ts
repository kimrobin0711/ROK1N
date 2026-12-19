import { useEffect, useRef } from 'react';
import { ui } from './ui';
import { store } from './store';
import { cockpit } from './cockpit';

/**
 * Eine einzige requestAnimationFrame-Schleife für alle Instrumente.
 *  • Bildratenbegrenzung (Standard 60 fps – auf 240-Hz-Monitoren spart das ~75 % GPU-Zeit)
 *  • pausiert automatisch, wenn das Fenster verborgen/minimiert ist (rAF + visibilitychange)
 *  • reduziert auf 20 fps während einer Gaming-Session (optional) und im Minimal-Modus
 *  • misst die eigenen Renderkosten (für die Diagnoseanzeige)
 */
type Cb = (t: number, dt: number) => void;
const subs = new Set<Cb>();
let raf = 0, last = 0, lastFrame = 0;
export const renderStats = { fps: 0, frameMs: 0, frames: 0, budgetFps: 60 };
(globalThis as unknown as { __rok1nRender: typeof renderStats }).__rok1nRender = renderStats;
let fpsWindowStart = 0, fpsCount = 0, costAcc = 0;

export function effectiveFpsCap() {
  const u = ui.get();
  if (u.effects === 'minimal') return 15;
  const gaming = !!store.snapshot?.activeSession && u.reduceWhileGaming;
  if (gaming) return 20;
  // Dynamic Cockpit: im Leerlauf ruhiger (30 fps), nachts noch ruhiger (24 fps) → weniger Leistungsaufnahme
  const ck = u.cockpit?.auto ? cockpit.get() : undefined;
  const cap = u.fpsCap || 1000;
  if (ck?.night) return Math.min(cap, 24);
  if (ck?.mode === 'idle') return Math.min(cap, 30);
  return cap;
}

export function effectsLevel(): 0 | 1 | 2 {
  const u = ui.get();
  if (u.effects === 'minimal') return 0;
  if (u.effects === 'reduced' || (u.reduceWhileGaming && store.snapshot?.activeSession)) return 1;
  if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) return 1;
  return 2;
}

function loop(t: number) {
  raf = requestAnimationFrame(loop);
  const cap = effectiveFpsCap();
  renderStats.budgetFps = cap;
  if (t - lastFrame < 1000 / cap - 1) return;
  const dt = Math.min(0.1, (t - (last || t)) / 1000);
  last = t; lastFrame = t;
  const s = performance.now();
  for (const cb of subs) { try { cb(t / 1000, dt); } catch { /* einzelnes Instrument darf nicht alles stoppen */ } }
  costAcc += performance.now() - s; fpsCount++;
  if (t - fpsWindowStart > 1000) {
    renderStats.fps = Math.round(fpsCount * 1000 / (t - fpsWindowStart));
    renderStats.frameMs = +(costAcc / Math.max(1, fpsCount)).toFixed(2);
    fpsWindowStart = t; fpsCount = 0; costAcc = 0; renderStats.frames++;
  }
}

export function onFrame(cb: Cb) {
  subs.add(cb);
  if (!raf) raf = requestAnimationFrame(loop);
  return () => { subs.delete(cb); if (subs.size === 0) { cancelAnimationFrame(raf); raf = 0; last = 0; } };
}

export function useFrame(cb: Cb, enabled = true) {
  const ref = useRef(cb); ref.current = cb;
  useEffect(() => (enabled ? onFrame((t, dt) => ref.current(t, dt)) : undefined), [enabled]);
}

/** Canvas mit devicePixelRatio-Skalierung und ResizeObserver. */
export function setupCanvas(c: HTMLCanvasElement, maxDpr = 2) {
  const dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
  const r = c.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height, dpr };
}

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const size = useRef({ w: 0, h: 0, v: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => { size.current = { w: e.contentRect.width, h: e.contentRect.height, v: size.current.v + 1 }; });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, size };
}
