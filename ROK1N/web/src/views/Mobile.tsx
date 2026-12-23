import { DetailDrawer } from '../components/DetailDrawer';
import { useCallback, useState, type ReactNode } from 'react';
import { useStore } from '../lib/store';
import { useThresholds } from '../lib/metrics';
import { useUi } from '../lib/ui';
import { themeById } from '../lib/themes';
import { navigate } from '../lib/router';
import { bytesRate, clock, gb, has, num, DASH } from '../lib/format';
import { SystemCore } from '../components/SystemCore';
import { RadialGauge } from '../components/RadialGauge';
import { LiveChart } from '../components/LiveChart';
import { FrameTimeGraph } from '../components/Flows';
import { Bar } from '../components/Hud';
import { Icon } from '../components/Icons';
import { GamingView } from './Gaming';
import { EnergyView } from './Energy';
import { SystemsView } from './Systems';
import { AlertsView } from './Alerts';
import { HistoryView } from './History';
import { LabView } from './Lab';
import { SettingsView } from './Settings';
import { MobileRig } from './MobileRig';
import { MobileLight } from './ambient/MobileLight';

function MobileLive() {
  const st = useStore(); const s = st.snapshot;
  const th = useThresholds(); const theme = themeById(useUi().theme);
  const c = s?.cpu, g = s?.gpus[0], m = s?.memory, f = s?.frames;
  const d = bytesRate(s?.network?.downBps);
  const [detail, setDetail] = useState<string | null>(null);
  const close = useCallback(() => setDetail(null), []);
  // Antippbare Instrumente → dieselbe Detailansicht wie am PC (als Vollbild)
  const tap = (type: string, cls = '') => ({ role: 'button', tabIndex: 0, className: `m-tap ${cls}`, onClick: () => setDetail(type), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') setDetail(type); } });
  return (
    <div className="m-live">
      <DetailDrawer type={detail} onClose={close} />
      <div {...tap('core', 'm-core')}>
        <SystemCore compact />
        <div className="m-core-c"><b className="num">{s?.health?.score ?? DASH}</b><span>{s?.health?.grade}</span></div>
      </div>
      {s?.activeSession && <div className="m-game"><span className="a1">● {s.activeSession.game}</span><span className="dim num">{clock(s.activeSession.durationSeconds)}</span></div>}
      {f?.available && (
        <div className="m-fps">
          <div className="m-fps-n num">{num(f.fps)}<span>FPS</span></div>
          <div className="m-fps-s"><div><b className="num">{num(f.low1)}</b><span>1% Low{f.low1Preliminary ? ' · vorl.' : ''}</span></div><div><b className="num">{num(f.frameTimeMs, 1)}</b><span>Frametime ms</span></div></div>
          <div className="m-ft"><FrameTimeGraph /></div>
        </div>
      )}
      <div className="m-gauges">
        <div {...tap('cpu')} aria-label="CPU-Details"><RadialGauge value={c?.packageTemp} min={20} max={105} label="CPU" unit="°C" warn={th.cpuTempWarn} crit={th.cpuTempCritical} sub={`${num(c?.load)} % Last`} compact /></div>
        <div {...tap('gpu')} aria-label="GPU-Details"><RadialGauge value={g?.temp} min={20} max={100} label="GPU" unit="°C" warn={th.gpuTempWarn} crit={th.gpuTempCritical} color="var(--a3)" sub={`${num(g?.load)} % Last`} compact /></div>
      </div>
      <div className="m-rows">
        <div {...tap('cpu')}><span>CPU</span><Bar value={c?.load} seg /><b className="num">{num(c?.load)}%</b></div>
        <div {...tap('gpu')}><span>GPU</span><Bar value={g?.load} color="var(--a3)" seg /><b className="num">{num(g?.load)}%</b></div>
        <div {...tap('ram')}><span>RAM</span><Bar value={m?.load} color="var(--a2)" seg /><b className="num">{gb(m?.usedMb)}</b></div>
        <div {...tap('gpu')}><span>VRAM</span><Bar value={g?.memoryLoad} color="var(--a3)" seg /><b className="num">{has(g?.memoryUsedMb) ? `${num(g!.memoryUsedMb! / 1024, 1)} GB` : DASH}</b></div>
        <div {...tap('power')}><span>Leistung</span><Bar value={s?.power?.estimatedTotalW} max={th.powerWarnW} color="var(--a2)" seg /><b className="num">{has(s?.power?.estimatedTotalW) ? `≈${num(s!.power!.estimatedTotalW)} W` : DASH}</b></div>
        <div {...tap('network')}><span>Netz</span><Bar value={s?.network?.downBps ? Math.log10(1 + s.network.downBps) : 0} max={9} seg /><b className="num">{d.v} {d.u}</b></div>
      </div>
      <p className="m-tip dim">Tippe auf ein Instrument für Details.</p>
      <div className="m-chart"><LiveChart series={[{ key: 'cpu.temp', color: theme.c.a1 }, { key: 'gpu.temp', color: theme.c.a3, fill: false }]} windowSec={300} /></div>
      {(s?.alerts.length ?? 0) > 0 && <ul className="alerts">{s!.alerts.map(a => <li key={a.id} data-sev={a.severity}><b>{a.title}</b><p>{a.message}</p></li>)}</ul>}
    </div>
  );
}

const TABS: [string, string, () => ReactNode][] = [['/', 'Live', Icon.core], ['/rig', 'Rig', Icon.thermal], ['/gaming', 'Gaming', Icon.gaming], ['/energy', 'Energie', Icon.energy], ['/more', 'Mehr', Icon.more]];

export function MobileShell({ path }: { path: string }) {
  const st = useStore(); const s = st.snapshot;
  const view = (() => {
    switch (path) {
      case '/gaming': return <div className="m-page"><GamingView /></div>;
      case '/energy': return <EnergyView />;
      case '/rig': return <MobileRig />;
      case '/systems': return <SystemsView />;
      case '/alerts': return <AlertsView />;
      case '/history': return <HistoryView />;
      case '/thermal': return <MobileRig />;
      case '/lab': return <LabView />;
      case '/settings': return <SettingsView />;
      case '/light': return <MobileLight />;
      case '/more': return (
        <div className="page m-more">
          {[['/light', 'Licht', Icon.ambient], ['/systems', 'Systeme', Icon.systems], ['/alerts', 'Warnungen', Icon.alerts], ['/history', 'Verlauf & Sessions', Icon.history], ['/lab', 'Hardware Lab', Icon.lab], ['/settings', 'Optionen', Icon.settings]].map(([p, l, I]) => {
            const C = I as () => ReactNode;
            return <button key={p as string} className="m-link" onClick={() => navigate(p as string)}><C /><span>{l as string}</span></button>;
          })}
        </div>
      );
      default: return <MobileLive />;
    }
  })();
  const active = path === '/thermal' ? '/rig' : ['/systems', '/alerts', '/history', '/lab', '/settings', '/light'].includes(path) ? '/more' : path;
  return (
    <div className="m-shell">
      <header className="m-top">
        <b>RØK1N</b><span className="dim ell">{s?.systemName}</span>
        {s?.isDemo && <span className="demo-flag">DEMO</span>}
        <i className={`led ${st.conn === 'online' ? 'on' : ''}`} title={st.conn} />
      </header>
      <main className="m-main">{view}</main>
      <nav className="m-tabs">{TABS.map(([p, l, I]) => <button key={p} className={active === p ? 'on' : ''} onClick={() => navigate(p)}><I /><span>{l}</span></button>)}</nav>
    </div>
  );
}
