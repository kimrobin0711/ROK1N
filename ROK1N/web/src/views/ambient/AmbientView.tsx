import { useEffect, useState } from 'react';
import '../../styles/ambient.css';
import { ambient, commitLive, discardLive, liveEdit, liveScene, newLayer, sceneById, useAmbient, useFramePolling, type AmbientState } from '../../lib/ambient';
import { KeyEditor } from '../../components/KeyEditor';
import { Automations } from './Automations';
import { FanEditor } from './FanEditor';
import { I } from './icons';
import { KeyboardEditor } from './KeyboardEditor';
import { MatZoneEditor } from './DeviceViews';
import { Lab } from './Lab';
import { ScenesView } from './Scenes';
import { SettingsDrawer } from './SettingsDrawer';
import { Studio } from './Studio';

type Tab = 'studio' | 'scenes' | 'lab' | 'auto';
export type Detail = { kind: 'keyboard' | 'fans' | 'leds'; id: string; zone?: string };
const TABS: [Tab, string][] = [['studio', 'Studio'], ['scenes', 'Szenen'], ['lab', 'Effekt-Labor'], ['auto', 'Automationen']];
const ls = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };

export function AmbientView() {
  const st = useAmbient();
  const [tab, setTab] = useState<Tab>(() => (ls('rok1n.amb.tab', 'studio') as Tab));
  const [advanced, setAdvanced] = useState(() => ls('rok1n.amb.mode', 'simple') === 'advanced');
  const [qwertz, setQwertz] = useState(() => ls('rok1n.amb.qwertz', '1') === '1');
  const [target, setTarget] = useState('all');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [settings, setSettings] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const frame = useFramePolling(true);
  useEffect(() => { void ambient.reload(); }, []);
  useEffect(() => { lsSet('rok1n.amb.tab', tab); }, [tab]);
  if (!st) return <div className="as"><p className="mut" style={{ padding: 24 }}>Ambient Studio wird geladen …</p></div>;
  const s = st.settings;
  const askEnable = () => { if (ls('rok1n.amb.enabledOnce', '') && !st.conflicts.length) void ambient.post('/api/ambient/enable', { enabled: true }); else setConfirm(true); };
  const dev = detail && st.devices.find(d => d.id === detail.id);

  return (
    <div className="as">
      <header className="as-top">
        <div className="as-brand"><b>AMBIENT <span>STUDIO</span></b><small>RØK1N // Lichtgestaltung</small></div>
        <nav className="as-nav" role="tablist" aria-label="Ambient Studio">
          {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setDetail(null); }}>{l}</button>)}
        </nav>
        <span className="as-grow" />
        <div className="as-state">
          <span className={`as-chip${s.enabled ? ' live' : ''}`} title={s.enabled ? 'Die Farben gehen an die Geräte.' : 'Änderungen sind nur in der Vorschau zu sehen.'}><i />{s.enabled ? 'Live auf den Geräten' : 'Nur Vorschau'}</span>
          {st.conflicts.length > 0 && <span className="as-chip warn" title={`Laufende RGB-Programme: ${st.conflicts.join(', ')}`}><i />{st.conflicts.length === 1 ? st.conflicts[0] : `${st.conflicts.length} RGB-Programme`} aktiv</span>}
          {frame?.fps ? <span className="fnt xs num">{Math.round(frame.fps)} fps</span> : null}
        </div>
        <div className="as-mode" role="group" aria-label="Bedienmodus">
          <button aria-pressed={!advanced} onClick={() => { setAdvanced(false); lsSet('rok1n.amb.mode', 'simple'); }}>Einfach</button>
          <button aria-pressed={advanced} onClick={() => { setAdvanced(true); lsSet('rok1n.amb.mode', 'advanced'); }}>Erweitert</button>
        </div>
        <button className="as-icon" title="Geräte, Schnittstellen, Leistung und Diagnose" aria-label="Einstellungen" onClick={() => setSettings(true)}><I.gear /></button>
      </header>
      <main className="as-main" style={{ position: 'relative' }}>
        <DirtyBar st={st} />
        {tab === 'studio' && <Studio st={st} target={target} setTarget={setTarget} advanced={advanced} openDetail={setDetail} askEnable={askEnable} qwertz={qwertz} />}
        {tab === 'scenes' && <ScenesView st={st} onEdit={() => setTab('lab')} />}
        {tab === 'lab' && <Lab st={st} advanced={advanced} qwertz={qwertz} openDetail={setDetail} />}
        {tab === 'auto' && <Automations st={st} />}
      </main>
      {detail && dev && detail.kind === 'keyboard' && <KeyboardEditor st={st} d={dev} qwertz={qwertz} advanced={advanced} onClose={() => setDetail(null)} />}
      {detail && dev && detail.kind === 'fans' && <FanEditor st={st} d={dev} zone={detail.zone} onClose={() => setDetail(null)} />}
      {detail && dev && detail.kind === 'leds' && <LedDetail st={st} id={dev.id} onClose={() => setDetail(null)} />}
      {settings && <SettingsDrawer st={st} onClose={() => setSettings(false)} qwertz={qwertz} setQwertz={v => { setQwertz(v); lsSet('rok1n.amb.qwertz', v ? '1' : '0'); }} />}
      {confirm && (
        <div className="as as-modal-bg" style={{ position: 'fixed' }} role="dialog" aria-label="Beleuchtung einschalten">
          <div className="as-modal">
            <h2>Beleuchtung einschalten?</h2>
            <p>RØK1N schaltet die freigegebenen Geräte in ihren Echtzeit-Modus und steuert ihre Farben.</p>
            <ul>
              <li>Beim Ausschalten und Beenden bekommt jedes Gerät seinen vorherigen Modus zurück, nach einem Absturz beim nächsten Start.</li>
              <li>Nichts wird dauerhaft in Gerätespeicher oder Firmware geschrieben. Lüfter- und Pumpendrehzahlen bleiben unberührt.</li>
              <li>Geräte ohne Echtzeit-Modus werden nicht angesteuert.</li>
            </ul>
            {st.conflicts.length > 0 && <p className="as-note warn">Laufende RGB-Programme: {st.conflicts.join(', ')}. Sie können dieselben Geräte steuern und Farben überschreiben – am besten deren Beleuchtung beenden oder die Programme schließen.</p>}
            <div className="as-row" style={{ justifyContent: 'flex-end' }}>
              <button className="as-btn ghost" onClick={() => setConfirm(false)}>Abbrechen</button>
              <button className="as-btn pri" onClick={() => { setConfirm(false); lsSet('rok1n.amb.enabledOnce', '1'); void ambient.post('/api/ambient/enable', { enabled: true }); }}>Einschalten</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Ungespeicherte Live-Anpassung: deutlich sichtbar, mit Speichern und Verwerfen. */
function DirtyBar({ st }: { st: AmbientState }) {
  const live = liveScene(st);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  if (!live) return null;
  const origin = st.scenes.find(x => x.id === live.origin);
  const base = live.scheme ? `${origin?.name ?? 'Szene'} – ${live.scheme}` : `${(origin?.name ?? 'Szene').replace(/( \(eigene\))+$/, '')} (eigene)`;
  return (
    <div className="as-dirty" role="status">
      <i />
      <span>{live.scheme ? <>Farbschema <b>{live.scheme}</b>{origin ? <> für <b>{origin.name}</b></> : null} <span className="fnt sm">– bleibt aktiv, auch ohne Speichern</span></> : <>Ungespeicherte Änderungen{origin ? <> an <b>{origin.name}</b></> : null}</>}</span>
      <span className="as-grow" />
      {naming ? (
        <form className="as-row" onSubmit={e => { e.preventDefault(); void commitLive('new', name || base); setNaming(false); setName(''); }}>
          <input className="as-input" autoFocus placeholder={base} aria-label="Name der neuen Szene" value={name} maxLength={40} onChange={e => setName(e.target.value)} style={{ width: 240, height: 34 }} />
          <button className="as-btn pri sm" type="submit">Speichern</button>
          <button className="as-btn ghost sm" type="button" onClick={() => setNaming(false)}>Abbrechen</button>
        </form>
      ) : <>
        <button className="as-btn ghost sm" onClick={() => void discardLive()}>Verwerfen</button>
        {origin && !origin.builtin && <button className="as-btn sm" onClick={() => void commitLive('origin')}>In „{origin.name}“ speichern</button>}
        <button className="as-btn pri sm" onClick={() => setNaming(true)}>Als neue Szene speichern</button>
      </>}
    </div>
  );
}

/** LED-Editor für Geräte ohne Tastenlayout (Mainboard-Streifen, Mauspad …) – Zone für Zone. */
function LedDetail({ st, id, onClose }: { st: AmbientState; id: string; onClose: () => void }) {
  const d = st.devices.find(x => x.id === id)!;
  const sc = sceneById(st);
  const paint = sc?.layers.find(l => l.effect === 'paint')?.paint?.[d.id] ?? {};
  const setPaint = (p: Record<string, string>) => liveEdit(s => {
    const layers = [...s.layers]; let i = layers.findIndex(l => l.effect === 'paint');
    if (i < 0) { layers.push(newLayer('paint')); i = layers.length - 1; }
    layers[i] = { ...layers[i], paint: { ...(layers[i].paint ?? {}), [d.id]: p } };
    return { ...s, layers };
  });
  return (
    <div className="as-detail" role="dialog" aria-label={`LED-Editor – ${d.name}`}>
      <div style={{ padding: 22, overflow: 'auto', flex: 1 }}>
        {d.type === 'Mousemat' && <MatZoneEditor d={d} paint={paint} onPaint={setPaint} />}
        <KeyEditor device={d} paint={paint} onClose={onClose} onChange={setPaint} />
      </div>
    </div>
  );
}
