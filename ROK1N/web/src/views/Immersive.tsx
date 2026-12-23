import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../lib/store';
import { ui, useUi } from '../lib/ui';
import { navigate } from '../lib/router';
import { desktop } from '../lib/desktop';
import { THEMES } from '../lib/themes';
import { useCockpit, MODE_LABEL, type CockpitMode } from '../lib/cockpit';
import { clock } from '../lib/format';
import { sfx } from '../lib/sound';
import { Icon } from '../components/Icons';
import { CockpitView } from './Cockpit';
import { CommandCenter } from './CommandCenter';
import { GamingView } from './Gaming';
import { ThermalView } from './Thermal';
import { EnergyView } from './Energy';
import { LabView } from './Lab';

/** Ansichten im Immersive Mode – Ziffer = Tastenkürzel */
const VIEWS: [string, string, () => ReactNode, () => ReactNode][] = [
  ['cockpit', 'Cockpit', Icon.core, () => <CockpitView immersive />],
  ['grid', 'Command', Icon.systems, () => <CommandCenter cinema />],
  ['gaming', 'Gaming', Icon.gaming, () => <GamingView />],
  ['thermal', 'Thermal', Icon.thermal, () => <ThermalView />],
  ['energy', 'Energie', Icon.energy, () => <EnergyView />],
  ['lab', 'Lab', Icon.lab, () => <LabView />],
];
const MODES: [CockpitMode | null, string][] = [[null, 'Automatisch'], ['idle', 'Leerlauf'], ['gaming', 'Gaming'], ['workload', 'Workload'], ['thermal', 'Thermal']];

/** Weicher Wechsel zwischen Ansichten (View Transitions, sonst CSS-Überblendung). */
function transition(fn: () => void) {
  type VT = { ready?: Promise<unknown>; finished?: Promise<unknown>; updateCallbackDone?: Promise<unknown> };
  const d = document as Document & { startViewTransition?: (cb: () => void) => VT };
  if (!d.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { fn(); return; }
  // Schnelle Tastenfolgen überspringen laufende Übergänge – das ist gewollt, keine Fehlermeldung
  const vt = d.startViewTransition(fn);
  for (const p of [vt.ready, vt.finished, vt.updateCallbackDone]) p?.catch(() => undefined);
}

/** Eigenes randloses Fenster der Desktop-App (Bildschirm wählbar) oder Browser-Vollbild. */
export function enterImmersive() {
  if (desktop.available) { desktop.send('openCinema'); return; }
  void document.documentElement.requestFullscreen?.().catch(() => undefined);
  navigate('/immersive');
}
export function exitImmersive() {
  // Im eigenen Fenster der Desktop-App (?window=1) schließt Esc das Fenster
  if (desktop.available && new URLSearchParams(location.search).get('window') === '1') { desktop.send('closeCinema'); return; }
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  navigate('/');
}

/**
 * Immersive Mode: randloses Vollbild ohne Titelleiste, Taskleiste und dauerhafte Navigation.
 * Die Navigation erscheint bei Mausbewegung und blendet sich nach `navHideSec` wieder aus (Mauszeiger ebenso).
 * Tasten: 1–6 Ansicht · M Modus · T Theme · N Navigation anheften · F Vollbild · Esc beenden.
 */
export function ImmersiveShell() {
  const u = useUi();
  const st = useStore(); const s = st.snapshot;
  const ck = useCockpit();
  const [view, setView] = useState(u.immersive.content === 'grid' ? 'grid' : 'cockpit');
  const [awake, setAwake] = useState(true);
  const [pinned, setPinned] = useState(false);
  const [help, setHelp] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const wake = useCallback(() => {
    setAwake(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAwake(false), Math.max(1, u.immersive.navHideSec) * 1000);
  }, [u.immersive.navHideSec]);
  useEffect(() => { wake(); return () => window.clearTimeout(timer.current); }, [wake]);

  const go = useCallback((id: string) => { transition(() => setView(id)); sfx.nav(); }, []);
  const cycleMode = useCallback(() => {
    const cur = ui.get().cockpit.manual;
    const i = MODES.findIndex(([m]) => m === cur);
    const next = MODES[(i + 1) % MODES.length][0];
    ui.set(c => ({ cockpit: { ...c.cockpit, manual: next } })); wake();
  }, [wake]);
  const cycleTheme = useCallback(() => {
    const i = THEMES.findIndex(t => t.id === ui.get().theme);
    transition(() => ui.set({ theme: THEMES[(i + 1) % THEMES.length].id })); wake();
  }, [wake]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.altKey || e.metaKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= VIEWS.length) { go(VIEWS[n - 1][0]); wake(); return; }
      switch (e.key.toLowerCase()) {
        case 'escape': if (help) setHelp(false); else exitImmersive(); break;
        case 'm': cycleMode(); break;
        case 't': cycleTheme(); break;
        case 'n': setPinned(p => !p); wake(); break;
        case 'f': if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => undefined); break;
        case '?': case 'h': setHelp(h => !h); wake(); break;
        default: return;
      }
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [go, wake, cycleMode, cycleTheme, help]);

  const show = awake || pinned || help;
  const Cur = VIEWS.find(v => v[0] === view) ?? VIEWS[0];
  const manual = u.cockpit.manual;
  return (
    <div className={`imm ${show ? 'nav-on' : 'nav-off'}`} onPointerMove={wake} onPointerDown={wake}>
      <div className="imm-content" key={view}>{Cur[3]()}</div>
      <header className="imm-top" aria-hidden={!show}>
        <div className="brand"><b>RØK1N</b><i>IMMERSIVE</i></div>
        <span className="imm-sys">{s?.systemName}{s?.isDemo && <span className="demo-flag">DEMO</span>}</span>
        <span className="spacer" />
        <button className="pill" onClick={cycleMode} title="Cockpit-Zustand (M)">{manual ? `Fest: ${MODE_LABEL[manual]}` : `Auto · ${MODE_LABEL[ck.mode]}`}</button>
        <button className="pill" onClick={cycleTheme} title="Theme wechseln (T)">{THEMES.find(t => t.id === u.theme)?.name}</button>
        {s?.activeSession && <span className="pill on"><i className="led" />{s.activeSession.game} · <b className="num">{clock(s.activeSession.durationSeconds)}</b></span>}
        <button className="btn sm ghost" onClick={() => setHelp(h => !h)} title="Tastenkürzel (?)">?</button>
        <button className="btn sm ghost" onClick={exitImmersive} title="Immersive Mode beenden (Esc)"><Icon.close />Beenden</button>
      </header>
      <nav className="imm-dock" aria-label="Ansichten" aria-hidden={!show}>
        {VIEWS.map(([id, label, I], i) => (
          <button key={id} className={view === id ? 'on' : ''} onClick={() => go(id)} title={`${label} (${i + 1})`}><I /><span>{label}</span><kbd>{i + 1}</kbd></button>
        ))}
        <button className={pinned ? 'on' : ''} onClick={() => setPinned(p => !p)} title="Navigation anheften (N)"><Icon.edit /><span>{pinned ? 'Angeheftet' : 'Anheften'}</span><kbd>N</kbd></button>
      </nav>
      {help && (
        <div className="imm-help" role="dialog" aria-label="Tastenkürzel">
          <h3>Tastenkürzel</h3>
          <dl>
            <div><dt>1 – {VIEWS.length}</dt><dd>Ansicht wechseln</dd></div>
            <div><dt>M</dt><dd>Cockpit-Zustand: automatisch oder fest</dd></div>
            <div><dt>T</dt><dd>Nächstes Theme</dd></div>
            <div><dt>N</dt><dd>Navigation anheften</dd></div>
            <div><dt>F</dt><dd>Browser-Vollbild (in der Desktop-App immer randlos)</dd></div>
            <div><dt>Esc</dt><dd>Immersive Mode beenden</dd></div>
            <div><dt>{desktop.available ? 'Strg+Alt+C' : '—'}</dt><dd>Immersive Mode global ein/aus (Desktop-App)</dd></div>
          </dl>
          <button className="btn sm" onClick={() => setHelp(false)}>Schließen</button>
        </div>
      )}
    </div>
  );
}
