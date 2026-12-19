import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, download } from '../lib/api';
import {
  ambient, newLayer, saveScene, sceneById, SUPPORT_LABEL, TYPE_LABEL, useAmbient, useDebouncedSave, useFramePolling,
  type AmbientLayer, type AmbientScene, type AmbientState, type Device, type GradStop,
} from '../lib/ambient';
import { AmbientDesk } from '../components/AmbientDesk';
import { KeyEditor } from '../components/KeyEditor';
import { Hud, Switch } from '../components/Hud';
import { num } from '../lib/format';

type Tab = 'studio' | 'devices' | 'layers' | 'scenes' | 'telemetry' | 'auto' | 'diag';
const TABS: [Tab, string][] = [['studio', 'Studio'], ['devices', 'Geräte'], ['layers', 'Ebenen'], ['scenes', 'Szenen'], ['telemetry', 'Telemetrie'], ['auto', 'Automation'], ['diag', 'Diagnose']];
const BLENDS: [string, string][] = [['normal', 'Normal'], ['add', 'Addieren'], ['screen', 'Negativ multiplizieren'], ['multiply', 'Multiplizieren'], ['max', 'Aufhellen']];

/* ---------------- Szenen-Bearbeitung mit Rückgängig/Wiederholen ---------------- */
function useSceneEditor(st: AmbientState | null) {
  const active = sceneById(st);
  const [draft, setDraft] = useState<AmbientScene | null>(null);
  const [undo, setUndo] = useState<AmbientScene[]>([]);
  const [redo, setRedo] = useState<AmbientScene[]>([]);
  const save = useDebouncedSave();
  useEffect(() => { if (active && (!draft || draft.id !== active.id)) { setDraft(structuredClone(active)); setUndo([]); setRedo([]); } }, [active?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const scene = draft ?? active ?? null;
  const commit = async (next: AmbientScene, record = true) => {
    if (!scene) return;
    if (record) { setUndo(u => [...u.slice(-49), scene]); setRedo([]); }
    if (scene.builtin) {
      // Mitgelieferte Szene: eigene Kopie anlegen und aktivieren
      const copy = { ...structuredClone(next), id: '', builtin: false, name: next.name.endsWith('(eigene)') ? next.name : `${next.name} (eigene)` };
      const id = await saveScene(copy);
      setDraft({ ...copy, id });
    } else { setDraft(next); save(next); }
  };
  return {
    scene, commit,
    canUndo: undo.length > 0, canRedo: redo.length > 0,
    undo: () => { const p = undo[undo.length - 1]; if (!p || !scene) return; setUndo(undo.slice(0, -1)); setRedo(r => [...r, scene]); setDraft(p); if (!p.builtin) save(p); },
    redo: () => { const n = redo[redo.length - 1]; if (!n || !scene) return; setRedo(redo.slice(0, -1)); setUndo(u => [...u, scene]); setDraft(n); if (!n.builtin) save(n); },
  };
}

export function AmbientView() {
  const st = useAmbient();
  const [tab, setTab] = useState<Tab>('studio');
  const [confirm, setConfirm] = useState(false);
  const frame = useFramePolling(true);
  useEffect(() => { void ambient.reload(); }, []);
  if (!st) return <div className="amb"><p className="dim" style={{ padding: 24 }}>AMBIENT STUDIO wird geladen …</p></div>;
  const s = st.settings;
  const eff = sceneById(st, st.effective.scene);

  return (
    <div className="amb">
      <header className="amb-head">
        <div className="amb-title"><b>AMBIENT STUDIO</b><span className="dim small">Licht für den ganzen Arbeitsplatz</span></div>
        <nav className="amb-tabs" role="tablist">
          {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </nav>
        <span className="spacer" />
        <div className="amb-status">
          <span className="dim small">Szene</span> <b>{eff?.name ?? '—'}</b>
          {st.effective.reason !== 'Gewählte Szene' && <span className="pill on small">{st.effective.reason}</span>}
          {frame?.fps ? <span className="dim small num">{num(frame.fps)} fps</span> : null}
        </div>
        <div className={`amb-master${s.enabled ? ' live' : ''}`}>
          <Switch on={s.enabled} onChange={v => v ? setConfirm(true) : void ambient.post('/api/ambient/enable', { enabled: false })} />
          <span className={s.enabled ? 'ok' : 'dim'}>{s.enabled ? 'Geräte werden gesteuert' : 'Nur Vorschau'}</span>
        </div>
      </header>
      {confirm && (
        <div className="amb-confirm" role="dialog" aria-label="Lichtsteuerung einschalten">
          <p><b>Lichtsteuerung einschalten?</b> RØK1N schaltet die freigegebenen Geräte in den Echtzeit-Modus („Direct“) und steuert ihre Farben.</p>
          <ul className="dim small">
            <li>Beim Ausschalten und Beenden wird der vorherige Modus jedes Geräts wiederhergestellt, nach einem Absturz beim nächsten Start.</li>
            <li>Es wird nichts dauerhaft in den Gerätespeicher oder die Firmware geschrieben. Lüfter- und Pumpendrehzahlen bleiben unberührt.</li>
            <li>Geräte ohne Echtzeit-Modus werden nicht angesteuert.</li>
          </ul>
          {st.conflicts.length > 0 && <p className="note warn small">Laufende RGB-Programme: {st.conflicts.join(', ')}. Sie können dieselben Geräte steuern und Farben überschreiben – am besten deren Beleuchtung beenden oder die Programme schließen.</p>}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary" onClick={() => { setConfirm(false); void ambient.post('/api/ambient/enable', { enabled: true }); }}>Einschalten</button>
            <button className="btn" onClick={() => setConfirm(false)}>Abbrechen</button>
          </div>
        </div>
      )}
      <div className="amb-body">
        {tab === 'studio' && <StudioTab st={st} />}
        {tab === 'devices' && <DevicesTab st={st} />}
        {tab === 'layers' && <LayersTab st={st} />}
        {tab === 'scenes' && <ScenesTab st={st} />}
        {tab === 'telemetry' && <TelemetryTab st={st} />}
        {tab === 'auto' && <AutoTab st={st} />}
        {tab === 'diag' && <DiagTab st={st} />}
      </div>
    </div>
  );
}

const moveDevice = (st: AmbientState, id: string, x: number, y: number) => {
  // sofort lokal verschieben, dann speichern
  ambient.set({ ...st, devices: st.devices.map(d => d.id === id ? { ...d, placement: { ...d.placement, x, y } } : d) });
  void ambient.post('/api/ambient/device', { id, x, y });
};

/* ================= Studio ================= */
function StudioTab({ st }: { st: AmbientState }) {
  const [sel, setSel] = useState<string | null>(null);
  const dev = st.devices.find(d => d.id === sel);
  return (
    <div className="amb-studio">
      <div className="amb-stage">
        <AmbientDesk state={st} selected={sel} onSelect={setSel} onMove={(id, x, y) => moveDevice(st, id, x, y)} />
        <div className="amb-stage-foot dim small">
          Geräte per Ziehen anordnen – Effekte laufen räumlich über den Schreibtisch. Die Vorschau zeigt die tatsächlich berechneten Farben{st.settings.enabled ? ', die gerade an die Geräte gehen.' : ' (Geräte werden erst nach dem Einschalten gesteuert).'}
        </div>
      </div>
      <aside className="amb-side">
        {dev ? <DevicePanel st={st} d={dev} onClose={() => setSel(null)} /> : <QuickPanel st={st} />}
      </aside>
    </div>
  );
}

function QuickPanel({ st }: { st: AmbientState }) {
  const s = st.settings;
  return (
    <Hud title="Szenen" code={`${st.scenes.length}`}>
      <div className="amb-scene-list">
        {st.scenes.map(sc => (
          <button key={sc.id} className={`amb-scene-btn${s.activeScene === sc.id ? ' on' : ''}`} onClick={() => void ambient.post('/api/ambient/scene', { id: sc.id })}>
            <i style={{ background: scenePreview(sc) }} /><span>{sc.name}</span>
          </button>
        ))}
      </div>
      <label className="amb-field"><span>Gesamthelligkeit <b className="num">{Math.round(s.brightness * 100)} %</b></span>
        <input type="range" min={0} max={100} value={Math.round(s.brightness * 100)} onChange={e => void ambient.post('/api/ambient/settings', { brightness: +e.target.value / 100 })} />
      </label>
      <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
        <button className="btn sm" onClick={() => void api.post('/api/ambient/boot')}>Boot-Sequenz abspielen</button>
        <button className="btn sm ghost" onClick={() => void ambient.post('/api/ambient/layout/reset')}>Anordnung zurücksetzen</button>
      </div>
      <p className="dim small" style={{ marginTop: 12 }}>Gerät anklicken für Details, Test und Tasten-Editor.</p>
    </Hud>
  );
}

function scenePreview(sc: AmbientScene) {
  const cols = sc.layers.flatMap(l => l.effect === 'telemetry' ? (l.stops ?? []).map(s => s.color) : l.effect === 'rainbow' || l.effect === 'spectrum' ? ['#FF0040', '#FFD000', '#00FF80', '#00A0FF', '#A040FF'] : l.colors).slice(0, 6);
  return cols.length > 1 ? `linear-gradient(90deg, ${cols.join(',')})` : cols[0] ?? '#111';
}

function SupportBadge({ d }: { d: Device }) {
  const cls = d.support === 'Full' ? 'ok' : d.support === 'Untested' ? 'info' : d.support === 'Partial' ? 'warn' : 'bad';
  return <span className={`amb-sup ${cls}`} title={d.supportNote}>{d.simulated ? 'Simulation' : SUPPORT_LABEL[d.support]}</span>;
}

function DevicePanel({ st, d, onClose }: { st: AmbientState; d: Device; onClose: () => void }) {
  const [keys, setKeys] = useState(false);
  const [led, setLed] = useState(0);
  const ed = useSceneEditor(st);
  const paintLayer = ed.scene?.layers.find(l => l.effect === 'paint');
  const paint = paintLayer?.paint?.[d.id] ?? {};
  const setPaint = (p: Record<string, string>) => {
    if (!ed.scene) return;
    const layers = [...ed.scene.layers];
    let i = layers.findIndex(l => l.effect === 'paint');
    if (i < 0) { layers.push(newLayer('paint')); i = layers.length - 1; }
    layers[i] = { ...layers[i], paint: { ...(layers[i].paint ?? {}), [d.id]: p } };
    void ed.commit({ ...ed.scene, layers });
  };
  return (
    <Hud title={TYPE_LABEL[d.type] ?? d.type} code={d.providerId === 'sim' ? 'SIMULATION' : d.providerId.toUpperCase()}>
      <div className="row"><b className="ell">{d.name}</b><button className="btn sm ghost" onClick={onClose}>Übersicht</button></div>
      <div className="row wrap" style={{ gap: 6, margin: '8px 0' }}><SupportBadge d={d} />{d.directCapable ? <span className="amb-sup info">Echtzeit-Modus</span> : <span className="amb-sup bad">kein Echtzeit-Modus</span>}</div>
      {d.supportNote && <p className="dim small">{d.supportNote}</p>}
      {d.mirrorNote && <p className="note small">{d.mirrorNote}</p>}
      <dl className="dd-kv one">
        <div><dt>Hersteller</dt><dd>{d.vendor || '—'}</dd></div>
        <div><dt>LEDs / Zonen</dt><dd className="num">{d.leds.length} / {d.zones.map(z => `${z.name} (${z.count})`).join(', ')}</dd></div>
        <div><dt>Aktualisierung</dt><dd className="num">bis {d.maxFps} fps</dd></div>
        <div><dt>Modus des Geräts</dt><dd>{d.activeMode ?? '—'}</dd></div>
      </dl>
      <div style={{ marginTop: 10 }}><Switch on={d.placement.enabled} onChange={v => void ambient.post('/api/ambient/device', { id: d.id, enabled: v })} label="In der Lichtsteuerung verwenden" /></div>
      <div className="amb-dim">
        <label>Breite (cm)<input className="input" type="number" min={1} max={200} value={d.placement.w} onChange={e => void ambient.post('/api/ambient/device', { id: d.id, w: +e.target.value })} /></label>
        <label>Tiefe (cm)<input className="input" type="number" min={1} max={120} value={d.placement.h} onChange={e => void ambient.post('/api/ambient/device', { id: d.id, h: +e.target.value })} /></label>
      </div>
      <div className="amb-test">
        <span className="dim small">LED-Test (3 s, sichtbar wenn die Lichtsteuerung an ist)</span>
        <div className="row wrap" style={{ gap: 6 }}>
          <button className="btn sm" onClick={() => void api.post('/api/ambient/test', { deviceId: d.id })}>Ganzes Gerät</button>
          <input className="input" type="number" min={0} max={d.leds.length - 1} value={led} onChange={e => setLed(Math.max(0, Math.min(d.leds.length - 1, +e.target.value)))} style={{ width: 70 }} aria-label="LED-Nummer" />
          <button className="btn sm" onClick={() => void api.post('/api/ambient/test', { deviceId: d.id, led })}>Einzelne LED</button>
          <button className="btn sm" onClick={() => { const n = (led + 1) % d.leds.length; setLed(n); void api.post('/api/ambient/test', { deviceId: d.id, led: n }); }}>Nächste</button>
        </div>
        <span className="dim small">{d.leds[led]?.[1]}</span>
      </div>
      {(d.leds.length > 1) && <button className="btn primary" style={{ marginTop: 12 }} onClick={() => setKeys(true)}>{d.type === 'Keyboard' ? 'Tasten einfärben' : 'LEDs einfärben'}</button>}
      {keys && createPortal(<div className="amb-modal"><KeyEditor device={d} paint={paint} onChange={setPaint} onClose={() => setKeys(false)} /></div>, document.body)}
    </Hud>
  );
}

/* ================= Geräte ================= */
function DevicesTab({ st }: { st: AmbientState }) {
  const s = st.settings;
  const or = st.providers.find(p => p.id === 'openrgb');
  return (
    <div className="amb-grid2">
      <Hud title="Schnittstellen" code={`${st.providers.length} AKTIV`}>
        <div className="amb-prov">
          <div className="row"><b>OpenRGB</b><span className="spacer" />{st.demo ? <span className="dim small">im Demo-Modus aus</span> : <Switch on={s.openRgbEnabled} onChange={v => void ambient.post('/api/ambient/settings', { openRgbEnabled: v })} />}</div>
          <p className="dim small">Universelle Schnittstelle: MSI Mystic Light/ARGB, viele HyperX- und Corsair-Geräte, RAM, Grafikkarten. Verbindung nur auf diesem PC.</p>
          <p className="small">Status: <b className={or?.state === 'connected' ? 'ok' : ''}>{or ? (or.state === 'connected' ? `verbunden · ${or.devices} Geräte` : or.message) : s.openRgbEnabled ? 'wartet' : 'aus'}</b>{or?.version && <span className="dim"> · {or.version}</span>}</p>
          {!st.openRgbRunning && !st.demo && <p className="note small">OpenRGB läuft nicht. So geht's: OpenRGB von openrgb.org installieren und starten → Reiter „SDK Server“ → „Start Server“ (Port 6742). Unter „Settings“ „Start at login“ und „Start Server“ anhaken, damit es nach jedem Windows-Start bereitsteht.</p>}
          <div className="amb-dim">
            <label>Adresse<input className="input" defaultValue={s.openRgbHost} onBlur={e => e.target.value !== s.openRgbHost && void ambient.post('/api/ambient/settings', { openRgbHost: e.target.value })} /></label>
            <label>Port<input className="input" type="number" defaultValue={s.openRgbPort} onBlur={e => +e.target.value !== s.openRgbPort && void ambient.post('/api/ambient/settings', { openRgbPort: +e.target.value })} /></label>
          </div>
        </div>
        <div className="amb-prov">
          <div className="row"><b>Simulation</b><span className="spacer" />{st.demo ? <span className="dim small">im Demo-Modus an</span> : <Switch on={s.simulationEnabled} onChange={v => void ambient.post('/api/ambient/settings', { simulationEnabled: v })} />}</div>
          <p className="dim small">Virtuelle Tastatur, Mauspad, Lüfter, Streifen und Mainboard zum Ausprobieren – keine echte Hardware.</p>
        </div>
        <div className="amb-prov dim">
          <div className="row"><b>Corsair iCUE SDK · Windows Dynamic Lighting</b></div>
          <p className="small">Folgen in Etappe B. Bis dahin laufen Corsair- und HyperX-Geräte über OpenRGB, sofern es sie unterstützt.</p>
        </div>
      </Hud>
      <Hud title="Erkannte Geräte" code={`${st.devices.length}`}>
        {st.devices.length === 0 ? <p className="dim">Noch keine Geräte. OpenRGB verbinden oder die Simulation einschalten.</p> : (
          <table className="amb-table">
            <thead><tr><th>Gerät</th><th>Typ</th><th>LEDs</th><th>Unterstützung</th><th>Verwenden</th><th /></tr></thead>
            <tbody>{st.devices.map(d => (
              <tr key={d.id}>
                <td><b>{d.name}</b><div className="dim small">{d.vendor} · {d.providerId === 'sim' ? 'Simulation' : 'OpenRGB'}</div></td>
                <td>{TYPE_LABEL[d.type] ?? d.type}</td>
                <td className="num">{d.leds.length}</td>
                <td><SupportBadge d={d} />{d.supportNote && <div className="dim small">{d.supportNote}</div>}</td>
                <td><Switch on={d.placement.enabled} onChange={v => void ambient.post('/api/ambient/device', { id: d.id, enabled: v })} /></td>
                <td><button className="btn sm" onClick={() => void api.post('/api/ambient/test', { deviceId: d.id })}>Testen</button></td>
              </tr>))}
            </tbody>
          </table>
        )}
      </Hud>
    </div>
  );
}

/* ================= Ebenen ================= */
function LayersTab({ st }: { st: AmbientState }) {
  const ed = useSceneEditor(st);
  const [selId, setSelId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const sc = ed.scene;
  if (!sc) return null;
  const layers = sc.layers;
  const sel = layers.find(l => l.id === selId) ?? layers[layers.length - 1];
  const setLayers = (ls: AmbientLayer[]) => void ed.commit({ ...sc, layers: ls });
  const upd = (l: AmbientLayer, p: Partial<AmbientLayer>) => setLayers(layers.map(x => x.id === l.id ? { ...x, ...p } : x));
  const move = (i: number, d: number) => { const ls = [...layers]; const j = i + d; if (j < 0 || j >= ls.length) return; [ls[i], ls[j]] = [ls[j], ls[i]]; setLayers(ls); };
  const cats = [...new Set(st.effects.map(e => e.category))];
  return (
    <div className="amb-layers">
      <div className="amb-layers-top">
        <div className="amb-mini"><AmbientDesk state={st} compact /></div>
        <div className="amb-scene-meta">
          <label className="amb-field"><span>Szene</span>
            <select className="input" value={st.settings.activeScene} onChange={e => void ambient.post('/api/ambient/scene', { id: e.target.value })}>
              {st.scenes.map(x => <option key={x.id} value={x.id}>{x.name}{x.builtin ? ' · mitgeliefert' : ''}</option>)}
            </select>
          </label>
          {!sc.builtin && <label className="amb-field"><span>Name</span><input className="input" value={sc.name} maxLength={40} onChange={e => void ed.commit({ ...sc, name: e.target.value }, false)} /></label>}
          <label className="amb-field"><span>Helligkeit der Szene <b className="num">{Math.round(sc.brightness * 100)} %</b></span>
            <input type="range" min={0} max={100} value={Math.round(sc.brightness * 100)} onChange={e => void ed.commit({ ...sc, brightness: +e.target.value / 100 }, false)} /></label>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm" disabled={!ed.canUndo} onClick={ed.undo}>Rückgängig</button>
            <button className="btn sm" disabled={!ed.canRedo} onClick={ed.redo}>Wiederholen</button>
          </div>
          {sc.builtin && <p className="dim small">Mitgelieferte Szene – die erste Änderung legt automatisch eine eigene Kopie an.</p>}
        </div>
      </div>
      <div className="amb-layers-main">
        <Hud title="Ebenen" code={`${layers.length}`} extra={<button className="btn sm primary" onClick={() => setAdding(!adding)} disabled={layers.length >= 16}>+ Ebene</button>}>
          {adding && (
            <div className="amb-add">
              {cats.map(c => <div key={c}><span className="dim small">{c}</span><div className="row wrap" style={{ gap: 4 }}>
                {st.effects.filter(e => e.category === c && e.id !== 'alert').map(e => <button key={e.id} className="btn sm" title={e.description} onClick={() => { const l = newLayer(e.id, e); setLayers([...layers, l]); setSelId(l.id); setAdding(false); }}>{e.name}</button>)}
              </div></div>)}
            </div>
          )}
          <ol className="amb-layer-list">
            {[...layers].map((l, i) => ({ l, i })).reverse().map(({ l, i }) => (
              <li key={l.id} className={`${sel?.id === l.id ? 'on' : ''}${l.enabled ? '' : ' muted'}`} onClick={() => setSelId(l.id)}>
                <i className="amb-swatch" style={{ background: l.effect === 'telemetry' ? `linear-gradient(90deg, ${(l.stops ?? []).map(s => s.color).join(',')})` : l.colors.length > 1 ? `linear-gradient(90deg, ${l.colors.join(',')})` : l.colors[0] ?? '#333' }} />
                <span className="ell"><b>{l.name || l.effect}</b><span className="dim small"> · {st.effects.find(e => e.id === l.effect)?.name} · {Math.round(l.opacity * 100)} %</span></span>
                <span className="amb-layer-btns" onClick={e => e.stopPropagation()}>
                  <button className={`btn xs${l.solo ? ' on' : ''}`} title="Solo" onClick={() => upd(l, { solo: !l.solo })}>S</button>
                  <button className={`btn xs${l.enabled ? '' : ' on'}`} title="Stumm" onClick={() => upd(l, { enabled: !l.enabled })}>M</button>
                  <button className="btn xs" title="Nach oben" onClick={() => move(i, 1)}>▲</button>
                  <button className="btn xs" title="Nach unten" onClick={() => move(i, -1)}>▼</button>
                  <button className="btn xs" title="Duplizieren" onClick={() => setLayers([...layers.slice(0, i + 1), { ...structuredClone(l), id: Math.random().toString(36).slice(2, 10), name: `${l.name} (Kopie)` }, ...layers.slice(i + 1)])}>⧉</button>
                  <button className="btn xs" title="Entfernen" onClick={() => setLayers(layers.filter(x => x.id !== l.id))}>✕</button>
                </span>
              </li>
            ))}
          </ol>
          <p className="dim small">Oben liegende Ebenen überdecken darunterliegende. Warnungen pulsieren immer obenauf (abschaltbar unter Automation).</p>
        </Hud>
        <Hud title="Ebene bearbeiten" code={sel ? sel.effect.toUpperCase() : '—'}>
          {sel ? <LayerProps st={st} l={sel} onChange={p => upd(sel, p)} /> : <p className="dim">Keine Ebene ausgewählt.</p>}
        </Hud>
      </div>
    </div>
  );
}

function DeviceMask({ st, l, onChange }: { st: AmbientState; l: AmbientLayer; onChange: (p: Partial<AmbientLayer>) => void }) {
  const opts: [string, string][] = [['@desk', 'Schreibtisch-Geräte'], ['@case', 'Geräte im PC'], ...st.devices.map(d => [d.id, d.name] as [string, string])];
  const cur = l.devices ?? [];
  return (
    <div className="amb-mask">
      <span className="dim small">Betroffene Geräte</span>
      <div className="row wrap" style={{ gap: 4 }}>
        <button className={`btn xs${cur.length === 0 ? ' on' : ''}`} onClick={() => onChange({ devices: null })}>Alle</button>
        {opts.map(([id, n]) => <button key={id} className={`btn xs${cur.includes(id) ? ' on' : ''}`} onClick={() => onChange({ devices: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id] })}>{n}</button>)}
      </div>
    </div>
  );
}

function LayerProps({ st, l, onChange }: { st: AmbientState; l: AmbientLayer; onChange: (p: Partial<AmbientLayer>) => void }) {
  const info = st.effects.find(e => e.id === l.effect);
  return (
    <div className="amb-props">
      <label className="amb-field"><span>Name</span><input className="input" value={l.name} maxLength={40} onChange={e => onChange({ name: e.target.value })} /></label>
      {info && <p className="dim small">{info.description}</p>}
      {info && info.maxColors > 0 && (
        <div className="amb-colors"><span className="dim small">Farben</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {l.colors.map((c, i) => (
              <span key={i} className="amb-color">
                <input type="color" value={c} onChange={e => onChange({ colors: l.colors.map((x, j) => j === i ? e.target.value.toUpperCase() : x) })} aria-label={`Farbe ${i + 1}`} />
                {l.colors.length > info.minColors && <button className="btn xs ghost" onClick={() => onChange({ colors: l.colors.filter((_, j) => j !== i) })}>✕</button>}
              </span>))}
            {l.colors.length < info.maxColors && <button className="btn xs" onClick={() => onChange({ colors: [...l.colors, '#FFFFFF'] })}>+</button>}
          </div>
        </div>
      )}
      {l.effect === 'telemetry' && <TelemetryProps st={st} l={l} onChange={onChange} />}
      {info?.speed && <Range label="Geschwindigkeit" v={l.speed} min={0.05} max={4} step={0.05} fmt={v => `${v.toFixed(2)}×`} on={v => onChange({ speed: v })} />}
      {info?.size && <Range label="Effektgröße" v={l.size} min={0.1} max={5} step={0.1} fmt={v => `${v.toFixed(1)}×`} on={v => onChange({ size: v })} />}
      {info?.direction && <Range label="Richtung" v={l.direction} min={0} max={359} step={1} fmt={v => `${Math.round(v)}°`} on={v => onChange({ direction: v })} />}
      <Range label="Helligkeit" v={l.brightness} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)} %`} on={v => onChange({ brightness: v })} />
      <Range label="Deckkraft" v={l.opacity} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)} %`} on={v => onChange({ opacity: v })} />
      <label className="amb-field"><span>Blend-Modus</span>
        <select className="input" value={l.blend} onChange={e => onChange({ blend: e.target.value })}>{BLENDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
      </label>
      <DeviceMask st={st} l={l} onChange={onChange} />
    </div>
  );
}

function Range({ label, v, min, max, step, fmt, on }: { label: string; v: number; min: number; max: number; step: number; fmt: (v: number) => string; on: (v: number) => void }) {
  return <label className="amb-field"><span>{label} <b className="num">{fmt(v)}</b></span><input type="range" min={min} max={max} step={step} value={v} onChange={e => on(+e.target.value)} /></label>;
}

function TelemetryProps({ st, l, onChange }: { st: AmbientState; l: AmbientLayer; onChange: (p: Partial<AmbientLayer>) => void }) {
  const m = st.metrics.find(x => x.key === l.metric);
  const stops = l.stops ?? [];
  const setStop = (i: number, p: Partial<GradStop>) => onChange({ stops: stops.map((s, j) => j === i ? { ...s, ...p } : s) });
  return (
    <div className="amb-tele">
      <label className="amb-field"><span>Messwert</span>
        <select className="input" value={l.metric ?? ''} onChange={e => { const n = st.metrics.find(x => x.key === e.target.value); onChange({ metric: e.target.value, name: n?.label ?? l.name }); }}>
          {st.metrics.map(x => <option key={x.key} value={x.key}>{x.label}{x.value == null ? ' (kein Messwert)' : ''}</option>)}
        </select>
      </label>
      <p className="small">Aktuell: <b className="num">{m?.value != null ? `${num(m.value, 1)} ${m.unit}` : 'kein Messwert – Ebene bleibt durchsichtig'}</b></p>
      <label className="amb-field"><span>Darstellung</span>
        <select className="input" value={l.display} onChange={e => onChange({ display: e.target.value as 'fill' | 'bar' })}>
          <option value="fill">Farbe nach Wert (ganze Fläche)</option><option value="bar">Balken entlang des Geräts</option>
        </select>
      </label>
      <div className="amb-stops"><span className="dim small">Farbverlauf (Werte frei wählbar – keine festen Grenzwerte)</span>
        <i className="amb-stop-bar" style={{ background: `linear-gradient(90deg, ${stops.map(s => s.color).join(',')})` }} />
        {stops.map((s, i) => (
          <div key={i} className="row" style={{ gap: 6 }}>
            <input className="input" type="number" value={s.value} onChange={e => setStop(i, { value: +e.target.value })} style={{ width: 80 }} aria-label="Wert" />
            <span className="dim small">{m?.unit}</span>
            <input type="color" value={s.color} onChange={e => setStop(i, { color: e.target.value.toUpperCase() })} aria-label="Farbe" />
            {stops.length > 2 && <button className="btn xs ghost" onClick={() => onChange({ stops: stops.filter((_, j) => j !== i) })}>✕</button>}
          </div>
        ))}
        {stops.length < 8 && <button className="btn xs" onClick={() => onChange({ stops: [...stops, { value: (stops[stops.length - 1]?.value ?? 0) + 10, color: '#FFFFFF' }] })}>+ Farbpunkt</button>}
      </div>
      <Range label="Glättung" v={l.smoothing} min={0} max={10} step={0.5} fmt={v => v ? `${v} s` : 'aus'} on={v => onChange({ smoothing: v })} />
    </div>
  );
}

/* ================= Szenen ================= */
function ScenesTab({ st }: { st: AmbientState }) {
  const importScene = (f: File) => f.text().then(t => { const sc = JSON.parse(t) as AmbientScene; return saveScene({ ...sc, id: '', builtin: false }); }).catch(() => alertMsg('Die Datei ist keine gültige RØK1N-Szene.'));
  const [msg, alertMsg] = useState<string>();
  return (
    <div>
      <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
        <button className="btn primary sm" onClick={() => void saveScene({ id: '', name: 'Neue Szene', builtin: false, brightness: 1, layers: [newLayer('gradient', st.effects.find(e => e.id === 'gradient'))] })}>Neue Szene</button>
        <label className="btn sm">Importieren<input type="file" accept="application/json,.json" hidden onChange={e => e.target.files?.[0] && void importScene(e.target.files[0])} /></label>
        {msg && <span className="note warn small">{msg}</span>}
      </div>
      <div className="amb-scenes">
        {st.scenes.map(sc => (
          <div key={sc.id} className={`amb-scene-card${st.settings.activeScene === sc.id ? ' on' : ''}`}>
            <i className="amb-scene-prev" style={{ background: scenePreview(sc) }} />
            <div className="row"><b>{sc.name}</b>{sc.builtin && <span className="dim small">mitgeliefert</span>}</div>
            <p className="dim small">{sc.description ?? `${sc.layers.length} Ebenen`}</p>
            <div className="row wrap" style={{ gap: 6 }}>
              <button className="btn sm primary" disabled={st.settings.activeScene === sc.id} onClick={() => void ambient.post('/api/ambient/scene', { id: sc.id })}>{st.settings.activeScene === sc.id ? 'Aktiv' : 'Aktivieren'}</button>
              <button className="btn sm" onClick={() => void saveScene({ ...structuredClone(sc), id: '', builtin: false, name: `${sc.name} (Kopie)` }, false)}>Duplizieren</button>
              <button className="btn sm" onClick={() => { const b = new Blob([JSON.stringify(sc, null, 2)], { type: 'application/json' }); const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = `ROK1N-Szene-${sc.name.replace(/[^\w\- ]+/g, '')}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }}>Exportieren</button>
              {!sc.builtin && <button className="btn sm ghost" onClick={() => void api.del<AmbientState>(`/api/ambient/scenes/${sc.id}`).then(s => ambient.set(s))}>Löschen</button>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ================= Telemetrie ================= */
function TelemetryTab({ st }: { st: AmbientState }) {
  const ed = useSceneEditor(st);
  const sc = ed.scene; if (!sc) return null;
  const tl = sc.layers.filter(l => l.effect === 'telemetry');
  const upd = (l: AmbientLayer, p: Partial<AmbientLayer>) => void ed.commit({ ...sc, layers: sc.layers.map(x => x.id === l.id ? { ...x, ...p } : x) });
  return (
    <div className="amb-grid2">
      <Hud title="Telemetry Sync" code={sc.name.toUpperCase()} extra={<button className="btn sm primary" onClick={() => void ed.commit({ ...sc, layers: [...sc.layers, newLayer('telemetry')] })}>+ Zuordnung</button>}>
        <p className="dim small">Jeder Messwert kann einem Farbverlauf oder Balken auf beliebigen Geräten zugeordnet werden. Fehlt ein Wert oder ist er älter als 8 Sekunden, bleibt die Ebene durchsichtig – es entsteht kein irreführendes Licht.</p>
        {tl.length === 0 && <p className="dim">In der aktiven Szene gibt es noch keine Telemetrie-Ebene.</p>}
        {tl.map(l => (
          <div key={l.id} className="amb-tele-card">
            <div className="row"><b>{l.name}</b><span className="spacer" /><Switch on={l.enabled} onChange={v => upd(l, { enabled: v })} /><button className="btn xs ghost" onClick={() => void ed.commit({ ...sc, layers: sc.layers.filter(x => x.id !== l.id) })}>✕</button></div>
            <TelemetryProps st={st} l={l} onChange={p => upd(l, p)} />
            <DeviceMask st={st} l={l} onChange={p => upd(l, p)} />
          </div>
        ))}
      </Hud>
      <Hud title="Messwerte" code="LIVE">
        <table className="amb-table">
          <tbody>{st.metrics.map(m => <tr key={m.key}><td>{m.label}</td><td className="num">{m.value != null ? `${num(m.value, 1)} ${m.unit}` : <span className="dim">—</span>}</td></tr>)}</tbody>
        </table>
      </Hud>
    </div>
  );
}

/* ================= Automation ================= */
function AutoTab({ st }: { st: AmbientState }) {
  const s = st.settings;
  const set = (p: Partial<typeof s>) => void ambient.post('/api/ambient/settings', p);
  const sceneSel = (v: string, on: (v: string) => void) => <select className="input" value={v} onChange={e => on(e.target.value)}>{st.scenes.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>;
  return (
    <div className="amb-grid2">
      <Hud title="Regeln" code="AUTOMATION">
        <div className="amb-rule">
          <Switch on={s.autoGameEnabled} onChange={v => set({ autoGameEnabled: v })} label="Wenn ein Spiel erkannt wird" />
          <div className="row" style={{ gap: 8 }}><span className="dim small">dann Szene</span>{sceneSel(s.autoGameScene, v => set({ autoGameScene: v }))}</div>
          <p className="dim small">Nach dem Spielende kehrt automatisch die vorher gewählte Szene zurück. Nutzt die vorhandene Spielerkennung von RØK1N.</p>
        </div>
        <div className="amb-rule">
          <Switch on={s.nightEnabled} onChange={v => set({ nightEnabled: v })} label="Nachts" />
          <div className="row" style={{ gap: 8 }}>
            <span className="dim small">von</span><input className="input" type="number" min={0} max={23} value={s.nightFrom} onChange={e => set({ nightFrom: +e.target.value })} style={{ width: 64 }} />
            <span className="dim small">bis</span><input className="input" type="number" min={0} max={23} value={s.nightTo} onChange={e => set({ nightTo: +e.target.value })} style={{ width: 64 }} />
            <span className="dim small">Uhr, Szene</span>{sceneSel(s.nightScene, v => set({ nightScene: v }))}
          </div>
        </div>
        <div className="amb-rule"><Switch on={s.alertPulse} onChange={v => set({ alertPulse: v })} label="Warnungen als sanftes Pulsieren auf allen Geräten" /></div>
        <div className="amb-rule"><Switch on={s.bootOnEnable} onChange={v => set({ bootOnEnable: v })} label="Boot-Sequenz beim Einschalten der Lichtsteuerung" /></div>
        <p className="dim small">Vorrang: Spiel vor Nacht vor gewählter Szene.</p>
      </Hud>
      <Hud title="Leistung" code="ENGINE">
        <label className="amb-field"><span>Bildrate der Licht-Engine <b className="num">{s.fps} fps</b></span>
          <input type="range" min={5} max={60} step={5} value={s.fps} onChange={e => set({ fps: +e.target.value })} /></label>
        <div className="amb-rule"><Switch on={s.reduceWhileGaming} onChange={v => set({ reduceWhileGaming: v })} label="Während des Spielens auf 15 fps reduzieren" /></div>
        <p className="dim small">Langsame Controller (z. B. Mainboard-ARGB) werden automatisch mit höchstens 20 fps beschrieben, unveränderte Farben gar nicht.</p>
      </Hud>
    </div>
  );
}

/* ================= Diagnose ================= */
function DiagTab({ st }: { st: AmbientState }) {
  const f = ambient.frame;
  const bySupport = useMemo(() => (['Full', 'Untested', 'Partial', 'Unsupported'] as const).map(k => [k, st.devices.filter(d => d.support === k).length] as const), [st.devices]);
  return (
    <div className="amb-grid2">
      <Hud title="Schnittstellen" code="STATUS">
        <table className="amb-table">
          <thead><tr><th>Provider</th><th>Status</th><th>Geräte</th><th>Schreibzeit</th></tr></thead>
          <tbody>{st.providers.map(p => <tr key={p.id}><td>{p.name}{p.simulated && <span className="dim small"> · Simulation</span>}</td><td>{p.state}{p.message && <div className="dim small">{p.message}</div>}{p.version && <div className="dim small">{p.version}</div>}</td><td className="num">{p.devices}</td><td className="num">{p.writeMs} ms</td></tr>)}</tbody>
        </table>
        <p className="small" style={{ marginTop: 10 }}>Engine: <b className="num">{f?.fps ?? '—'} fps</b> · Rechenzeit <b className="num">{f?.frameMs ?? '—'} ms</b> pro Bild</p>
        <p className="small">Unterstützung: {bySupport.map(([k, n]) => `${SUPPORT_LABEL[k]} ${n}`).join(' · ')}</p>
        <h4>Konflikte</h4>
        {st.conflicts.length ? <p className="note warn small">Laufende RGB-Programme: {st.conflicts.join(', ')}. Sie können dieselben Geräte steuern; RØK1N kann nicht erkennen, welches Programm welches Gerät gerade beansprucht.</p> : <p className="dim small">Keine bekannten RGB-Programme aktiv.</p>}
        <h4>Wiederherstellung</h4>
        <p className="dim small">Beim Ausschalten und Beenden setzt RØK1N jedes gesteuerte Gerät auf seinen vorherigen Modus zurück. Nach einem Absturz geschieht das beim nächsten Verbinden. Nicht garantiert ist es, wenn OpenRGB selbst beendet wird oder das Gerät abgesteckt ist – dann gilt, was das Gerät selbst gespeichert hat.</p>
        <button className="btn sm" onClick={() => download('/api/ambient/report')}>Diagnosebericht speichern</button>
        <span className="dim small"> ohne Seriennummern und Gerätepfade</span>
      </Hud>
      <Hud title="Geräte (technisch)" code={`${st.devices.length}`}>
        <table className="amb-table">
          <thead><tr><th>Gerät</th><th>Zonen</th><th>Modi</th><th>fps</th></tr></thead>
          <tbody>{st.devices.map(d => <tr key={d.id}>
            <td><b>{d.name}</b><div className="dim small">{TYPE_LABEL[d.type] ?? d.type} · {d.leds.length} LEDs · <SupportBadge d={d} /></div></td>
            <td className="small">{d.zones.map(z => `${z.name}: ${z.kind}${z.matrixWidth ? ` ${z.matrixWidth}×${z.matrixHeight}` : ''} (${z.count})`).join(' · ')}</td>
            <td className="small">{d.modes.join(', ')}{d.activeMode && <div className="dim">aktiv: {d.activeMode}</div>}</td>
            <td className="num">{d.maxFps}</td>
          </tr>)}</tbody>
        </table>
        <h4>Samsung Odyssey G9 (G93SD)</h4>
        <p className="dim small">Samsung beschreibt die Rückbeleuchtung (CoreSync, Core Lighting+) nur über das Monitormenü (Einstellungen › Spiel › Core Lighting). Eine dokumentierte PC-Schnittstelle oder offengelegte DDC/CI-Befehle dafür habe ich nicht gefunden – RØK1N sendet deshalb keine Befehle an den Monitor. Tipp: im Monitormenü „CoreSync“ einschalten, dann folgt die Rückbeleuchtung dem Bildinhalt.</p>
      </Hud>
    </div>
  );
}
