// Explosionsansicht aus demselben Premium-Modell: beim Öffnen fahren die separat gerenderten Komponentenebenen aus ihrer
// geschlossenen Lage auseinander (2D-Ebenen, keine vorgetäuschte 3D-Drehung); danach übernimmt der interaktive Zwilling
// (gleiche Masken für Bauteile, Lüfter, RGB und Temperaturen).
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { TwinPhoto } from './TwinPhoto';
import { NOCACHE } from './photoGL';

interface Layer { g: string; file: string; x: number; y: number; w: number; h: number; dx: number; dy: number }
interface Man { w: number; h: number; layers?: Layer[] }

export function ExplodeTwin(props: ComponentProps<typeof TwinPhoto>) {
  const { pkg } = props;
  const wrap = useRef<HTMLDivElement>(null); const cv = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState(false); const [gone, setGone] = useState(false);
  useEffect(() => { if (!done) { setGone(false); return; } const t = setTimeout(() => setGone(true), 500); return () => clearTimeout(t); }, [done]);
  useEffect(() => {
    setDone(false);
    let alive = true, raf = 0;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    (async () => {
      try {
        const man: Man = await (await fetch(pkg + 'manifest.json', NOCACHE)).json();
        if (!man.layers?.length || reduce) { if (alive) setDone(true); return; }
        const imgs = await Promise.all(man.layers.map(l => new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = pkg + l.file; })));
        if (!alive) return;
        let t0 = -1; const HOLD = 350, D = 1400;      // kurz geschlossen zeigen, dann weich auseinanderfahren
        const frame = () => {
          if (!alive) return;
          const c = cv.current, twin = wrap.current?.querySelector<HTMLCanvasElement & { __vp?: () => number[] }>('.as-photo canvas');
          const vp = twin?.__vp?.();
          if (c && vp && twin!.style.opacity === '1') {          // erst wenn der Zwilling eingepasst ist (gleiche Abbildung)
            if (t0 < 0) t0 = performance.now();
            const W = c.clientWidth, H = c.clientHeight, dpr = Math.min(2, devicePixelRatio);
            if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
            const ctx = c.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
            const k = Math.min(1, Math.max(0, performance.now() - t0 - HOLD) / D); const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;   // weich an- und auslaufend
            const sx = vp[2] * W / man.w, sy = vp[3] * H / man.h, ox = vp[0] * W, oy = vp[1] * H;
            man.layers!.forEach((l, i) => {
              const px = l.x + l.dx * (1 - e), py = l.y + l.dy * (1 - e);
              ctx.globalAlpha = 1; ctx.drawImage(imgs[i], ox + px * sx, oy + py * sy, l.w * sx, l.h * sy);
            });
            if (k >= 1) { setDone(true); return; }
          }
          raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
      } catch { if (alive) setDone(true); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [pkg]);
  return (
    <div ref={wrap} className="as-explode">
      <div className="as-explode-twin" style={{ opacity: done ? 1 : 0 }}><TwinPhoto {...props} /></div>
      {!gone && <canvas ref={cv} className="as-explode-anim" aria-hidden="true" />}
    </div>
  );
}
