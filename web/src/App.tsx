import { PerfPill } from './views/PerfLog';
import { useEffect, useState, type ReactNode } from 'react';
import { store, useStore } from './lib/store';
import { api } from './lib/api';
import { navigate, usePath } from './lib/router';
import { useUi } from './lib/ui';
import { clock } from './lib/format';
import { sfx } from './lib/sound';
import { Icon, Logo } from './components/Icons';
import { OledGuard } from './components/OledGuard';
import { Boot } from './components/Boot';
import { CommandCenter } from './views/CommandCenter';
import { GamingView } from './views/Gaming';
import { LabView } from './views/Lab';
import { ThermalView } from './views/Thermal';
import { TwinStudioView } from './views/TwinStudio';
import { ShowcaseView } from './views/Showcase';
import { AmbientView } from './views/ambient/AmbientView';
import { EnergyView } from './views/Energy';
import { HistoryView } from './views/History';
import { SystemsView } from './views/Systems';
import { AlertsView } from './views/Alerts';
import { SettingsView } from './views/Settings';
import { StealthView } from './views/Stealth';
import { OverlayView } from './views/Overlay';
import { PairView, Unpaired } from './views/Pair';
import { MobileShell } from './views/Mobile';
import { CockpitView } from './views/Cockpit';
import { ImmersiveShell, enterImmersive } from './views/Immersive';

const NAV: { path: string; label: string; icon: () => ReactNode }[] = [
  { path: '/', label: 'Command', icon: Icon.core },
  { path: '/cockpit', label: 'Cockpit', icon: Icon.cinema },
  { path: '/gaming', label: 'Gaming', icon: Icon.gaming },
  { path: '/lab', label: 'Lab', icon: Icon.lab },
  { path: '/thermal', label: 'Thermal', icon: Icon.thermal },
  { path: '/ambient', label: 'Ambient', icon: Icon.ambient },
  { path: '/twin', label: 'Twin', icon: Icon.twin },
  { path: '/energy', label: 'Energie', icon: Icon.energy },
  { path: '/history', label: 'Verlauf', icon: Icon.history },
  { path: '/systems', label: 'Systeme', icon: Icon.systems },
  { path: '/alerts', label: 'Warnungen', icon: Icon.alerts },
];

function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  return <span className="clock">{now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>;
}

function TopBar() {
  const st = useStore();
  const s = st.snapshot;
  const alerts = s?.alerts.filter(a => a.severity !== 'Info') ?? [];
  // Lüfter evtl. noch in RØK1N-Vorgabe hängen geblieben (Absturz, danach ohne Adminrechte gestartet)
  const [fanPending, setFanPending] = useState(false);
  const local = st.status?.principal === 'Local';
  useEffect(() => {
    if (!local) return;
    const check = () => api.get<{ pendingRelease?: boolean }>('/api/fans').then(f => setFanPending(!!f.pendingRelease), () => { });
    check(); const t = setInterval(check, 15000); return () => clearInterval(t);
  }, [local]);
  return (
    <header className="top statics">
      <div className="brand"><b>RØK1N</b><i>SYSTEM CONTROL</i></div>
      {s?.isDemo && <span className="demo-flag" title="Alle Werte sind simuliert. Für echte Daten den Agenten ohne --demo starten.">DEMO · simulierte Daten</span>}
      <div className="sys">
        <span><b>{s?.systemName ?? '…'}</b></span>
        {s?.os && <span>{s.os.name}</span>}
        {s?.os?.uptimeSeconds !== undefined && <span>Laufzeit <b className="num">{clock(s.os.uptimeSeconds)}</b></span>}
        {s?.activeSession && <span className="a1">● {s.activeSession.game}</span>}
      </div>
      <span className="spacer" />
      <button className="pill" onClick={enterImmersive} title="Immersive Mode (F11)"><Icon.fullscreen />Immersive</button>
      {fanPending && <button className="pill fan-pill crit" onClick={() => navigate('/settings#fans')} title="RØK1N wurde beendet, während es Lüfter gesteuert hat. Mit Adminrechten neu starten, damit sie an das BIOS zurückgehen."><i className="led" />Lüfter prüfen: Adminrechte nötig</button>}
      {s?.fanControl && s.fanControl.mode !== 'bios' && (
        <button className={`pill fan-pill ${s.fanControl.emergency ? 'crit' : 'warn'}`} onClick={() => navigate('/settings#fans')} title="Expertenmodus: RØK1N steuert Mainboard-Lüfter">
          <i className="led" />{s.fanControl.emergency ? 'Lüfter-Notfall 100 %' : s.fanControl.mode === 'testing' ? `Lüftertest ${s.fanControl.testSecondsLeft ?? ''} s` : 'Lüfter: Expertenmodus'}
        </button>
      )}
      {alerts.length > 0 && <button className="pill warn" onClick={() => navigate('/alerts')}><i className="led" />{alerts.length} {alerts.length === 1 ? 'Warnung' : 'Warnungen'}</button>}
      <span className={`pill ${st.conn === 'online' ? 'on' : ''}`} title={st.conn === 'online' ? 'Echtzeitverbindung aktiv' : 'Verbindung wird wiederhergestellt'}>
        <i className="led" />{st.conn === 'online' ? `Live · ${((s?.self?.intervalMs ?? 1000) / 1000).toLocaleString('de-DE')} s` : st.conn === 'connecting' ? 'Verbinde…' : 'Getrennt – neuer Versuch…'}
      </span>
      <Clock />
    </header>
  );
}

function Rail({ path }: { path: string }) {
  const go = (p: string) => (e: React.MouseEvent) => { e.preventDefault(); navigate(p); sfx.nav(); };
  return (
    <aside className="rail statics">
      <div className="logo"><Logo /></div>
      <nav aria-label="Ansichten">
        {NAV.map(n => <a key={n.path} href={n.path} className={path === n.path ? 'on' : ''} onClick={go(n.path)}><n.icon />{n.label}</a>)}
      </nav>
      <div className="foot">
        <a href="/stealth" onClick={go('/stealth')} className={path === '/stealth' ? 'on' : ''}><Icon.stealth />Stealth</a>
        <a href="/settings" onClick={go('/settings')} className={path === '/settings' ? 'on' : ''}><Icon.settings />Optionen</a>
      </div>
    </aside>
  );
}

function useIsMobile() {
  const [m, setM] = useState(() => matchMedia('(max-width: 760px), (max-height: 500px) and (pointer: coarse)').matches);
  useEffect(() => {
    const q = matchMedia('(max-width: 760px), (max-height: 500px) and (pointer: coarse)');
    const f = () => setM(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f);
  }, []);
  return m;
}

export function App() {
  const path = usePath();
  const st = useStore();
  const u = useUi();
  const mobile = useIsMobile();
  // Startanimation einmal pro Sitzung mindestens 2,6 s zeigen (Klick überspringt, in den Optionen abschaltbar)
  const [bootDone, setBootDone] = useState(() => !u.bootAnimation || sessionStorage.getItem('rok1n.booted') === '1');
  useEffect(() => {
    if (bootDone) return;
    const t = setTimeout(() => { sessionStorage.setItem('rok1n.booted', '1'); setBootDone(true); }, 2600);
    return () => clearTimeout(t);
  }, [bootDone]);

  useEffect(() => { store.setClientState({ kind: path === '/overlay' || path === '/panel' ? 'overlay' : path === '/stealth' ? 'stealth' : 'dashboard' }); }, [path]);
  useEffect(() => { document.documentElement.dataset.effects = u.effects; }, [u.effects]);
  // F11: Immersive Mode (in der Desktop-App als eigenes randloses Fenster)
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'F11' && !['/immersive', '/cinema'].includes(location.pathname)) { e.preventDefault(); enterImmersive(); } };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, []);

  if (path === '/pair') return <PairView />;
  if (st.conn === 'unauthorized') return <Unpaired />;
  if (path === '/overlay') return <OverlayView />;
  if (path === '/panel') return <OverlayView panel />;
  if (path === '/stealth') return <><div className="backdrop" /><StealthView /><OledGuard /></>;
  if (!st.snapshot || !bootDone) return <Boot onSkip={() => { sessionStorage.setItem('rok1n.booted', '1'); setBootDone(true); }} />;
  if (path === '/immersive' || path === '/cinema') return <><div className="backdrop" /><ImmersiveShell /><div className="scan" /><OledGuard /></>;
  if (mobile) return <><MobileShell path={path} /><div className="scan" /></>;

  const view = (() => {
    switch (path) {
      case '/': return <CommandCenter />;
      case '/cockpit': return <CockpitView />;
      case '/gaming': return <GamingView />;
      case '/lab': return <LabView />;
      case '/thermal': return <ThermalView />;
      case '/ambient': return <AmbientView />;
      case '/twin': return <TwinStudioView />;
      case '/showcase': return <ShowcaseView />;
      case '/energy': return <EnergyView />;
      case '/history': return <HistoryView />;
      case '/systems': return <SystemsView />;
      case '/alerts': return <AlertsView />;
      case '/settings': return <SettingsView />;
      default: return <CommandCenter />;
    }
  })();
  const scroll = !['/', '/cockpit', '/gaming', '/thermal', '/ambient', '/showcase'].includes(path);

  if (path === '/showcase') return <><main className="main showcase-full">{view}</main><OledGuard /><PerfPill /></>;   // Präsentationsmodus ohne Navigation
  return (
    <>
      <div className="backdrop" />
      <div className="app">
        <Rail path={path} />
        <TopBar />
        <main className={`main ${scroll ? 'scroll' : ''}`} key={path}>{view}</main>
        <PerfPill />
      </div>
      <div className="scan" />
      <OledGuard />
    </>
  );
}
