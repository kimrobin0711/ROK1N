import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useSnapshot } from '../lib/store';
import { useUi } from '../lib/ui';
import { useThresholds } from '../lib/metrics';
import { has, num, DASH } from '../lib/format';
import { desktop } from '../lib/desktop';

/** Gaming-Overlay: transparente Seite, die von der Desktop-App als klick-durchlässiges Fenster dargestellt wird. */
export function OverlayView() {
  const s = useSnapshot();
  const u = useUi();
  const th = useThresholds();
  const box = useRef<HTMLDivElement>(null);
  const [clickThrough, setClickThrough] = useState(true);
  // Fenstergröße an den Inhalt anpassen und Klick-Modus von der Desktop-App übernehmen
  useEffect(() => {
    if (!desktop.available || !box.current) return;
    const ro = new ResizeObserver(() => { const r = box.current!.getBoundingClientRect(); desktop.send('overlaySize', { w: Math.ceil(r.width + 16), h: Math.ceil(r.height + 16) }); });
    ro.observe(box.current);
    const wv = (globalThis as unknown as { chrome?: { webview?: { addEventListener(t: string, f: (e: { data: { type?: string; clickThrough?: boolean } }) => void): void } } }).chrome?.webview;
    wv?.addEventListener('message', e => { if (e.data?.type === 'overlayMode') setClickThrough(!!e.data.clickThrough); });
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    document.documentElement.classList.add('transparent');
    return () => document.documentElement.classList.remove('transparent');
  }, []);
  const f = s?.frames, c = s?.cpu, g = s?.gpus[0], m = s?.memory;
  const items: Record<string, [string, string, boolean?]> = {
    fps: ['FPS', f?.available ? num(f.fps) : DASH],
    low1: ['1% LOW', f?.available ? num(f.low1) : DASH],
    frametime: ['FT', f?.available ? `${num(f.frameTimeMs, 1)} ms` : DASH],
    cpu: ['CPU', `${num(c?.load)}%`],
    gpu: ['GPU', `${num(g?.load)}%`],
    cpuTemp: ['CPU', has(c?.packageTemp) ? `${num(c!.packageTemp)}°C` : DASH, has(c?.packageTemp) && c!.packageTemp! >= th.cpuTempWarn],
    gpuTemp: ['GPU', has(g?.temp) ? `${num(g!.temp)}°C` : DASH, has(g?.temp) && g!.temp! >= th.gpuTempWarn],
    ram: ['RAM', has(m?.usedMb) ? `${num(m!.usedMb! / 1024, 1)} GB` : DASH],
    vram: ['VRAM', has(g?.memoryUsedMb) ? `${num(g!.memoryUsedMb! / 1024, 1)} GB` : DASH],
    power: ['PWR', has(s?.power?.estimatedTotalW) ? `≈${num(s!.power!.estimatedTotalW)} W` : DASH],
  };
  const style = { '--ov-scale': u.overlay.scale, '--ov-opacity': u.overlay.opacity } as CSSProperties;
  return (
    <div className={`overlay ov-${u.overlay.style}`} style={style}>
      <div className={`ov-box ${desktop.available && !clickThrough ? 'drag' : ''}`} ref={box} title={desktop.available && !clickThrough ? 'Zum Verschieben ziehen' : undefined}>
        {u.overlay.items.filter(k => items[k]).map(k => {
          const [l, v, hot] = items[k];
          return <div key={k} className={`ov-item ${k === 'fps' ? 'fps' : ''} ${hot ? 'hot' : ''}`}><span>{l}</span><b className="num">{v}</b></div>;
        })}
      </div>
      {!desktop.available && <p className="ov-hint">Vorschau. In der Desktop-App erscheint das Overlay transparent über dem Spiel.</p>}
    </div>
  );
}
