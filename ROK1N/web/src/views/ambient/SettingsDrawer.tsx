import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, download } from '../../lib/api';
import { ambient, SUPPORT_LABEL, TYPE_LABEL, type AmbientState } from '../../lib/ambient';
import { I } from './icons';
import { Seg, Slider, SupportBadge, Tog, TogLabel } from './ui';
import { AudioControls, ScreenControls } from './Capture';

type Tab = 'devices' | 'providers' | 'capture' | 'performance' | 'diag';

/** Geräteverwaltung, Schnittstellen, Leistung und Diagnose – bewusst aus der Hauptoberfläche herausgenommen. */
export function SettingsDrawer({ st, onClose, qwertz, setQwertz }: { st: AmbientState; onClose: () => void; qwertz: boolean; setQwertz: (v: boolean) => void }) {
  const [tab, setTab] = useState<Tab>('devices');
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
  return createPortal(
    <div className="as as-drawer-bg" style={{ position: 'fixed' }} onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="as-drawer" role="dialog" aria-label="Ambient-Studio-Einstellungen">
        <div className="as-drawer-head"><h2>Einstellungen</h2><span className="as-grow" /><button className="as-icon" aria-label="Schließen" onClick={onClose}><I.close /></button></div>
        <div className="as-drawer-tabs">
          <div className="as-nav" role="tablist">
            {([['devices', 'Geräte'], ['providers', 'Schnittstellen'], ['capture', 'Audio & Bildschirm'], ['performance', 'Leistung'], ['diag', 'Diagnose']] as [Tab, string][]).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
          </div>
        </div>
        <div className="as-scroll" style={{ flex: 1 }}>
          {tab === 'devices' && <Devices st={st} qwertz={qwertz} setQwertz={setQwertz} />}
          {tab === 'providers' && <Providers st={st} />}
          {tab === 'capture' && <>
            <div className="as-sec as-col" style={{ gap: 10 }}><h3>Audio Reactor</h3><AudioControls st={st} /></div>
            <div className="as-sec as-col" style={{ gap: 10 }}><h3>Screen Sync</h3><ScreenControls st={st} />
              {st.screen?.available && <><Slider label="Bildrate" value={st.settings.screenFps} min={5} max={30} step={5} fmt={v => `${v} fps`} onChange={v => void ambient.post('/api/ambient/settings', { screenFps: v })} />
              <Slider label="Farbsättigung" value={Math.round(st.settings.screenSaturation * 100)} min={50} max={200} step={5} fmt={v => `${v} %`} onChange={v => void ambient.post('/api/ambient/settings', { screenSaturation: v / 100 })} /></>}
            </div>
          </>}
          {tab === 'performance' && <Performance st={st} />}
          {tab === 'diag' && <Diag st={st} />}
        </div>
      </div>
    </div>, document.body);
}

function Devices({ st, qwertz, setQwertz }: { st: AmbientState; qwertz: boolean; setQwertz: (v: boolean) => void }) {
  return <>
    <div className="as-sec as-col" style={{ gap: 10 }}>
      <div className="as-row"><h3>Erkannte Geräte</h3><span className="as-grow" /><button className="as-btn sm" onClick={() => void ambient.post('/api/ambient/rescan')}>Neu suchen</button></div>
      <p className="mut sm">LED-Anzahl in OpenRGB geändert, etwa über „Resize“ bei ARGB-Anschlüssen? RØK1N liest die Geräte alle 15 Sekunden neu ein, mit „Neu suchen“ sofort.</p>
      {st.devices.length === 0 ? <p className="as-note">Noch keine Geräte. Unter „Schnittstellen“ OpenRGB verbinden oder die Simulation einschalten.</p> : (
        <table className="as-table"><thead><tr><th>Gerät</th><th>LEDs</th><th>Unterstützung</th><th>Verwenden</th><th /></tr></thead>
          <tbody>{st.devices.map(d => (
            <tr key={d.id}>
              <td><b>{d.name}</b><div className="fnt xs">{TYPE_LABEL[d.type] ?? d.type} · {d.vendor || '—'} · {d.providerId === 'sim' ? 'Simulation' : 'OpenRGB'}</div></td>
              <td className="num">{d.leds.length}</td>
              <td><SupportBadge d={d} />{d.supportNote && <div className="fnt xs" style={{ marginTop: 4 }}>{d.supportNote}</div>}</td>
              <td><Tog on={d.placement.enabled} label={`${d.name} verwenden`} onChange={v => void ambient.post('/api/ambient/device', { id: d.id, enabled: v })} /></td>
              <td><div className="as-col" style={{ gap: 4 }}>
                <button className="as-btn sm" disabled={!d.directCapable} onClick={() => void api.post('/api/ambient/test', { deviceId: d.id })}>Testen</button>
                {d.directCapable && !d.simulated && <button className="as-btn ghost sm" onClick={() => void ambient.post('/api/ambient/confirm', { id: d.id, confirmed: d.support !== 'Confirmed' })}>{d.support === 'Confirmed' ? 'Bestätigung entfernen' : 'Bestätigen'}</button>}
              </div></td>
            </tr>))}
          </tbody>
        </table>
      )}
      <button className="as-btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => void ambient.post('/api/ambient/layout/reset')}>Anordnung auf dem Tisch zurücksetzen</button>
    </div>
    <div className="as-sec as-col" style={{ gap: 10 }}>
      <h3>Tastaturbeschriftung</h3>
      <p className="mut sm">OpenRGB benennt Tasten nach der US-Position. Für eine deutsche Tastatur übersetzt RØK1N die Beschriftung (Z↔Y, Ö, Ä, Ü …).</p>
      <Seg label="Tastaturbeschriftung" value={qwertz ? 'de' : 'us'} options={[['de', 'Deutsch (QWERTZ)'], ['us', 'Wie OpenRGB (US)']]} onChange={v => setQwertz(v === 'de')} />
    </div>
  </>;
}

function Providers({ st }: { st: AmbientState }) {
  const s = st.settings; const or = st.providers.find(p => p.id === 'openrgb');
  return <>
    <div className="as-sec as-col" style={{ gap: 12 }}>
      <div className="as-row"><h3>OpenRGB</h3><span className="as-grow" />{st.demo ? <span className="mut sm">im Demo-Modus aus</span> : <Tog on={s.openRgbEnabled} label="OpenRGB verwenden" onChange={v => void ambient.post('/api/ambient/settings', { openRgbEnabled: v })} />}</div>
      <p className="mut sm">Universelle Schnittstelle für MSI Mystic Light und ARGB, viele HyperX- und Corsair-Geräte, RAM und Grafikkarten. Die Verbindung bleibt auf diesem PC.</p>
      <p className="sm">Status: <b style={{ color: or?.state === 'connected' ? 'var(--ok)' : undefined }}>{or ? (or.state === 'connected' ? `verbunden · ${or.devices} Geräte` : or.message) : s.openRgbEnabled ? 'wartet' : 'aus'}</b>{or?.version && <span className="mut"> · {or.version}</span>}</p>
      {!st.demo && (st.openRgbExe
        ? <TogLabel on={s.openRgbAutoStart} onChange={v => void ambient.post('/api/ambient/settings', { openRgbAutoStart: v })} label="OpenRGB bei Bedarf automatisch starten" hint={`Startet das installierte OpenRGB minimiert, mit SDK-Server nur auf diesem PC (127.0.0.1).${st.openRgbRunning ? ' OpenRGB läuft.' : ''}`} />
        : <p className="as-note">OpenRGB ist nicht installiert. Am einfachsten das RØK1N-Setup erneut ausführen und „OpenRGB für Ambient Studio“ anhaken – oder OpenRGB von openrgb.org installieren.</p>)}
      <div className="as-row" style={{ gap: 10 }}>
        <label className="as-col" style={{ gap: 3, flex: 2 }}><span className="fnt xs">Adresse</span><input className="as-input" defaultValue={s.openRgbHost} onBlur={e => e.target.value !== s.openRgbHost && void ambient.post('/api/ambient/settings', { openRgbHost: e.target.value })} /></label>
        <label className="as-col" style={{ gap: 3, flex: 1 }}><span className="fnt xs">Port</span><input className="as-input" type="number" defaultValue={s.openRgbPort} onBlur={e => +e.target.value !== s.openRgbPort && void ambient.post('/api/ambient/settings', { openRgbPort: +e.target.value })} /></label>
      </div>
    </div>
    <div className="as-sec as-col" style={{ gap: 10 }}>
      <div className="as-row"><h3>Simulation</h3><span className="as-grow" />{st.demo ? <span className="mut sm">im Demo-Modus an</span> : <Tog on={s.simulationEnabled} label="Simulation verwenden" onChange={v => void ambient.post('/api/ambient/settings', { simulationEnabled: v })} />}</div>
      <p className="mut sm">Virtuelle Tastatur, Mauspad, Lüfter, Streifen und Mainboard zum Ausprobieren. Überall als „Simulation“ gekennzeichnet – keine echte Hardware.</p>
    </div>
    <div className="as-sec as-col" style={{ gap: 10 }}>
      <h3>Licht vom Handy</h3>
      <TogLabel on={s.mobileLightControl} onChange={v => void ambient.post('/api/ambient/settings', { mobileLightControl: v })} label="Gekoppelte Handys dürfen das Licht steuern" hint="Nur Szene, Helligkeit und An/Aus – über die bestehende Kopplung im Heimnetz. Keine Effektbearbeitung, keine anderen Einstellungen." />
      <p className="fnt xs">Am Handy unter „Mehr“ › „Licht“. Voraussetzung: Handy-Zugriff im Heimnetz ist unter Optionen eingeschaltet und das Handy gekoppelt.</p>
    </div>
    <div className="as-sec as-col" style={{ gap: 8 }}>
      <h3>Corsair iCUE SDK · Windows Dynamic Lighting</h3>
      <p className="mut sm">Noch nicht eingebaut. Bis dahin laufen Corsair- und HyperX-Geräte über OpenRGB, sofern OpenRGB sie unterstützt.</p>
    </div>
  </>;
}

function Performance({ st }: { st: AmbientState }) {
  const s = st.settings; const set = (p: Partial<typeof s>) => void ambient.post('/api/ambient/settings', p);
  return (
    <div className="as-sec as-col" style={{ gap: 14 }}>
      <Slider label="Bildrate der Licht-Engine" value={s.fps} min={5} max={60} step={5} fmt={v => `${v} fps`} onChange={v => set({ fps: v })} />
      <TogLabel on={s.reduceWhileGaming} onChange={v => set({ reduceWhileGaming: v })} label="Während des Spielens auf 15 fps reduzieren" />
      <p className="mut sm">Langsame Controller wie Mainboard-ARGB bekommen höchstens 20 Bilder pro Sekunde, unveränderte Farben werden gar nicht gesendet.</p>
    </div>
  );
}

function Diag({ st }: { st: AmbientState }) {
  const f = ambient.frame;
  const bySupport = useMemo(() => (['Confirmed', 'Full', 'Untested', 'Partial', 'Unsupported'] as const).map(k => [k, st.devices.filter(d => d.support === k).length] as const).filter(([, n]) => n), [st.devices]);
  return <>
    <div className="as-sec as-col" style={{ gap: 10 }}>
      <h3>Schnittstellen</h3>
      <table className="as-table"><thead><tr><th>Provider</th><th>Status</th><th>Geräte</th><th>Schreibzeit</th></tr></thead>
        <tbody>{st.providers.map(p => <tr key={p.id}><td>{p.name}{p.simulated && <span className="fnt"> · Simulation</span>}</td><td>{p.state}{p.message && <div className="fnt xs">{p.message}</div>}{p.version && <div className="fnt xs">{p.version}</div>}</td><td className="num">{p.devices}</td><td className="num">{p.writeMs} ms</td></tr>)}</tbody>
      </table>
      <p className="sm">Engine: <b className="num">{f?.fps ?? '—'} fps</b> · Rechenzeit <b className="num">{f?.frameMs ?? '—'} ms</b> pro Bild</p>
      {bySupport.length > 0 && <p className="sm mut">Unterstützung: {bySupport.map(([k, n]) => `${SUPPORT_LABEL[k]} ${n}`).join(' · ')}</p>}
    </div>
    <div className="as-sec as-col" style={{ gap: 8 }}>
      <h3>Konflikte</h3>
      {st.conflicts.length ? <p className="as-note warn">Laufende RGB-Programme: {st.conflicts.join(', ')}. Sie können dieselben Geräte steuern; welches Programm welches Gerät gerade beansprucht, kann RØK1N nicht erkennen.</p> : <p className="mut sm">Keine bekannten RGB-Programme aktiv.</p>}
      <h3 style={{ marginTop: 8 }}>Wiederherstellung</h3>
      <p className="mut sm">Beim Ausschalten und Beenden setzt RØK1N jedes gesteuerte Gerät auf seinen vorherigen Modus zurück, nach einem Absturz beim nächsten Verbinden. Nicht garantiert ist das, wenn OpenRGB selbst beendet wird oder das Gerät abgesteckt ist – dann gilt, was das Gerät gespeichert hat.</p>
      <div className="as-row"><button className="as-btn sm" onClick={() => download('/api/ambient/report')}><I.download />Diagnosebericht speichern</button><span className="fnt xs">ohne Seriennummern und Gerätepfade</span></div>
    </div>
    <div className="as-sec as-col" style={{ gap: 8 }}>
      <h3>Geräte technisch</h3>
      <table className="as-table"><thead><tr><th>Gerät</th><th>Zonen</th><th>Modi</th><th>fps</th></tr></thead>
        <tbody>{st.devices.map(d => <tr key={d.id}>
          <td><b>{d.name}</b><div className="fnt xs">{TYPE_LABEL[d.type] ?? d.type} · {d.leds.length} LEDs</div></td>
          <td className="xs">{d.zones.map(z => `${z.name}: ${z.kind}${z.matrixWidth ? ` ${z.matrixWidth}×${z.matrixHeight}` : ''} (${z.count})`).join(' · ')}</td>
          <td className="xs">{d.modes.join(', ')}{d.activeMode && <div className="fnt">aktiv: {d.activeMode}</div>}</td>
          <td className="num">{d.maxFps}</td>
        </tr>)}</tbody>
      </table>
      <h3 style={{ marginTop: 8 }}>Monitor-Beleuchtung</h3>
      <p className="mut sm">Für Monitor-Rückbeleuchtungen wie Samsung CoreSync gibt es keine dokumentierte PC-Schnittstelle oder offengelegte DDC/CI-Befehle. RØK1N sendet deshalb keine Befehle an den Monitor und probiert keine unbekannten Befehle aus.</p>
    </div>
  </>;
}
