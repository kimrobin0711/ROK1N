import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useSnapshot } from '../lib/store';
import { useUi } from '../lib/ui';
import { themeById } from '../lib/themes';
import { useCockpit, thermalCause, MODE_LABEL, type CockpitMode } from '../lib/cockpit';
import { clock, has, num, DASH } from '../lib/format';
import { SystemCore } from '../components/SystemCore';
import { CockpitLinks } from '../components/CockpitLinks';
import { DetailDrawer } from '../components/DetailDrawer';
import { LiveChart } from '../components/LiveChart';
import { widgetDef } from '../widgets/registry';
import { sfx } from '../lib/sound';

/** Layout nach Seitenverhältnis: 32:9 nutzt fünf Spalten, 16:9 drei Spalten mit Flügeln als untere Reihe. */
function useLayout(ref: React.RefObject<HTMLDivElement | null>) {
  const [lay, setLay] = useState<'wide' | 'std' | 'narrow'>('wide');
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => {
      const a = e.contentRect.width / Math.max(1, e.contentRect.height);
      setLay(a >= 2.6 ? 'wide' : a >= 1.25 ? 'std' : 'narrow');
    });
    ro.observe(ref.current); return () => ro.disconnect();
  }, [ref]);
  return lay;
}

function Module({ type, onOpen }: { type: string; onOpen: (t: string) => void }) {
  const s = useSnapshot();
  const def = widgetDef(type);
  if (!def) return null;
  const detail = ['cpu', 'gpu', 'ram', 'storage', 'network', 'power', 'fans'].includes(type) ? type : null;
  return (
    <div className={`ck-mod ${detail ? 'clickable' : ''}`} data-widget={type} style={{ flexGrow: def.minH }} onClick={detail ? () => onOpen(detail) : undefined}>
      <div className="cell-in">{def.render({ s, config: type === 'chart' ? { metrics: ['cpu.temp', 'gpu.temp'], window: 300 } : {}, w: 0, h: 0 })}</div>
    </div>
  );
}

/** Mitte: Modus, Kennzahl im Zentrum (Health bzw. FPS beim Spielen), Ursache bei Thermal Alert. */
function CenterReadout({ mode, onOpen }: { mode: CockpitMode; onOpen: (t: string) => void }) {
  const s = useSnapshot();
  const ck = useCockpit();
  const h = s?.health; const f = s?.frames; const g = s?.activeSession;
  const showFps = mode === 'gaming' && f?.available;
  const hot = ck.hot[0];
  return (
    <>
      <div className="ck-mode" data-mode={mode}>
        <i />{MODE_LABEL[mode]}{ck.night && <span className="dim"> · NACHT</span>}
        {g && <span className="ck-game">{g.game}<b className="num">{clock(g.durationSeconds)}</b></span>}
      </div>
      <button className="ck-readout" onClick={() => onOpen(showFps ? 'core' : 'health')} aria-label="System-Health im Detail">
        {showFps ? <>
          <span className="ck-big num">{num(f.fps)}</span>
          <span className="ck-cap">FPS</span>
          <span className="ck-sub num">1% Low {num(f.low1)}{f.low1Preliminary ? '*' : ''} · {num(f.frameTimeMs, 1)} ms</span>
        </> : <>
          <span className="ck-big num" data-grade={h?.grade}>{h ? h.score : DASH}</span>
          <span className="ck-cap">{h ? h.grade : 'Keine Daten'}</span>
          {h?.coverage && <span className="ck-sub">Sensorabdeckung <b className="num">{h.coverage.score} %</b>{h.capReason ? ' · eingeschränkt' : ''}</span>}
        </>}
      </button>
      {mode === 'gaming' && !f?.available && <div className="ck-note dim">FPS-Messung nicht aktiv – PresentMon prüfen (Optionen → Gaming)</div>}
      {mode === 'thermal' && hot && (
        <div className="ck-alert" role="status">
          <b title={hot.source}>{thermalCause(hot)}</b>
          {ck.hot.length > 1 && <span className="dim"> Weitere: {ck.hot.slice(1, 3).map(x => `${x.label} ${num(x.value)} °C`).join(' · ')}</span>}
          <button className="btn sm" onClick={() => onOpen(hot.target === 'board' ? 'fans' : hot.target)}>Sensorwerte</button>
        </div>
      )}
    </>
  );
}

/**
 * Cockpit: System-Core in der Mitte, CPU links, GPU rechts, Datenleitungen dazwischen,
 * außen konfigurierbare Flügel, unten ein Telemetrie-Band über die volle Breite.
 * Inhalte und Betonung folgen dem Zustand der Dynamic Cockpit Engine.
 */
export function CockpitView({ immersive = false }: { immersive?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const lay = useLayout(root);
  const u = useUi();
  const ck = useCockpit();
  const theme = themeById(u.theme);
  const [detail, setDetail] = useState<string | null>(null);
  const open = useCallback((t: string) => { setDetail(t); sfx.nav(); }, []);
  const close = useCallback(() => setDetail(null), []);
  const mode = ck.mode;
  const preset = u.cockpit.adaptWidgets && (mode === 'gaming' || mode === 'workload') ? mode : 'idle';
  const [left, right] = u.wings[preset];
  const hotTargets = new Set(mode === 'thermal' ? ck.hot.map(h => h.target) : []);
  const s = useSnapshot();

  return (
    <div ref={root} className={`ck ${immersive ? 'immersive' : ''}`} data-layout={lay} data-mode={mode} style={{ '--ck-acc': mode === 'gaming' ? theme.c.a3 : theme.c.a1 } as CSSProperties}>
      <CockpitLinks root={root} />
      <div className="ck-wing ck-l">{left.map(t => <Module key={t} type={t} onOpen={open} />)}</div>
      <div className={`ck-bay ck-cpu ${hotTargets.has('cpu') ? 'hot' : ''} ${mode === 'workload' ? 'focus' : ''}`} data-link="cpu" onClick={() => open('cpu')}>
        <div className="cell-in">{widgetDef('cpu')!.render({ s, config: {}, w: 0, h: 0 })}</div>
      </div>
      <div className="ck-center">
        <div className="ck-core" data-link="core"><SystemCore hero /></div>
        <CenterReadout mode={mode} onOpen={open} />
      </div>
      <div className={`ck-bay ck-gpu ${hotTargets.has('gpu') ? 'hot' : ''} ${mode === 'gaming' ? 'focus' : ''}`} data-link="gpu" onClick={() => open('gpu')}>
        <div className="cell-in">{widgetDef('gpu')!.render({ s, config: {}, w: 0, h: 0 })}</div>
      </div>
      <div className="ck-wing ck-r">{right.map(t => <Module key={t} type={t} onOpen={open} />)}</div>
      <div className="ck-ribbon">
        <div className="ck-rib"><span className="ck-rib-l">Auslastung %</span><div className="ck-rib-c"><LiveChart series={[{ key: 'cpu.load', color: theme.c.a1 }, { key: 'gpu.load', color: theme.c.a3, fill: false }, { key: 'ram.load', color: theme.c.a2, fill: false }]} windowSec={300} min={0} max={100} axes={false} /></div></div>
        <div className="ck-rib"><span className="ck-rib-l">Temperatur °C</span><div className="ck-rib-c"><LiveChart series={[{ key: 'cpu.temp', color: theme.c.a1 }, { key: 'gpu.temp', color: theme.c.a3, fill: false }]} windowSec={300} axes={false} /></div></div>
        <div className="ck-rib"><span className="ck-rib-l">Leistung W</span><div className="ck-rib-c"><LiveChart series={[{ key: 'power.est', color: theme.c.a2 }]} windowSec={300} min={0} axes={false} /></div></div>
        <div className="ck-rib-stats num">
          <span>CPU <b>{num(s?.cpu?.power, 0)}</b> W</span><span>GPU <b>{num(s?.gpus[0]?.power, 0)}</b> W</span>
          <span>System <b>{has(s?.power?.estimatedTotalW) ? `≈${num(s!.power!.estimatedTotalW)}` : DASH}</b> W</span>
        </div>
      </div>
      <DetailDrawer type={detail} onClose={close} />
    </div>
  );
}
