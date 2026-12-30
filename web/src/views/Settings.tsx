import { PerfLogSection } from './PerfLog';
import { useTwinPerf } from '../lib/twinPerf';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { MODE_LABEL, type CockpitMode } from '../lib/cockpit';
import { WIDGETS } from '../widgets/registry';
import { OVERLAY_ITEMS } from './Overlay';
import qrcode from 'qrcode-generator';
import { api } from '../lib/api';
import { store, useSnapshot, useStore } from '../lib/store';
import { serverSettings, useServerSettings, type ServerSettings, type Thresholds, DEFAULT_THRESHOLDS } from '../lib/metrics';
import { ui, useUi } from '../lib/ui';
import { THEMES, type Theme } from '../lib/themes';
import { desktop, useDesktop } from '../lib/desktop';
import { renderStats } from '../lib/anim';
import { bytes, dateTime, num } from '../lib/format';
import { Seg, Switch } from '../components/Hud';
import { sfx } from '../lib/sound';
import { FanExpertSection } from './FanExpert';

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return <div className="set-row"><div><div>{label}</div>{hint && <small className="dim">{hint}</small>}</div><div className="set-ctl">{children}</div></div>;
}

function ThemeCard({ t, on }: { t: Theme; on: boolean }) {
  return (
    <button className={`theme-card ${on ? 'on' : ''}`} onClick={() => { ui.set({ theme: t.id }); sfx.confirm(); }} aria-pressed={on}
      style={{ ['--tc1' as string]: t.c.a1, ['--tc2' as string]: t.c.a2, ['--tc3' as string]: t.c.a3, ['--tci' as string]: t.c.ink }}>
      <svg viewBox="0 0 120 60" aria-hidden="true">
        <rect width="120" height="60" fill="#000" />
        {t.gauge === 'segment' ? Array.from({ length: 10 }, (_, i) => <rect key={i} x={10 + i * 6} y="40" width="4" height="10" fill={i < 7 ? t.c.a1 : t.c.line} />)
          : <path d="M10 48 A 22 22 0 0 1 54 48" fill="none" stroke={t.c.a1} strokeWidth={t.gauge === 'hairline' ? 1.5 : 4} />}
        <circle cx="88" cy="30" r="18" fill="none" stroke={t.c.a3} strokeDasharray={t.core === 'hex' ? '3 2' : undefined} />
        <circle cx="88" cy="30" r="9" fill={t.c.a1} opacity={0.25 + t.glow * 0.2} />
        <path d="M8 12 h40" stroke={t.c.a2} />
      </svg>
      <b>{t.name}</b><small>{t.tagline}</small>
    </button>
  );
}

function NumberField({ value, onChange, step = 1, min, max, unit, width = 90 }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string; width?: number }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const commit = () => { const n = parseFloat(v.replace(',', '.')); if (Number.isFinite(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) onChange(n); else setV(String(value)); };
  return <span className="row" style={{ gap: 6 }}><input className="input num" style={{ width }} inputMode="decimal" value={v} step={step} onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => e.key === 'Enter' && commit()} />{unit && <span className="dim">{unit}</span>}</span>;
}

const KIND_LABEL: Record<string, string> = {
  hersteller: 'Herstellerangabe', modul: 'vom Modul gemeldet', laufwerk: 'vom Laufwerk gemeldet', sensor: 'vom Sensor gemeldet',
  richtwert: 'allgemeiner Richtwert', benutzer: 'eigener Wert',
};

/** Leeres Feld = automatisch. Eingabe überschreibt die hardwareabhängige Grenze. */
function OverrideField({ value, auto, onChange, label }: { value?: number | null; auto: number; onChange: (v: number | null) => void; label: string }) {
  const [v, setV] = useState(value == null ? '' : String(value));
  useEffect(() => setV(value == null ? '' : String(value)), [value]);
  const commit = () => {
    const t = v.trim();
    if (t === '') { if (value != null) onChange(null); return; }
    const n = parseFloat(t.replace(',', '.'));
    if (Number.isFinite(n) && n >= 20 && n <= 130) onChange(n); else setV(value == null ? '' : String(value));
  };
  return <span className="row" style={{ gap: 6 }}><input className="input num" style={{ width: 64 }} inputMode="decimal" aria-label={label} placeholder={String(auto)} value={v} onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => e.key === 'Enter' && commit()} /><span className="dim">°C</span></span>;
}

function TemperatureLimits({ save }: { save: (p: Partial<ServerSettings>) => Promise<unknown> }) {
  const ss = useServerSettings();
  const src = useSnapshot()?.thresholdSources ?? [];
  const ov = ss?.temperatureOverrides ?? {};
  const set = (key: string, field: 'warn' | 'critical', v: number | null) => {
    const next = { ...ov, [key]: { ...ov[key], [field]: v } };
    if (next[key].warn == null && next[key].critical == null) delete next[key];
    save({ temperatureOverrides: next });
  };
  if (src.length === 0) return <p className="dim">Grenzwerte werden nach der ersten Messung angezeigt.</p>;
  return (
    <table className="grid th-src">
      <thead><tr><th>Bauteil</th><th>Warnung ab</th><th>Kritisch ab</th><th>Herkunft</th><th /></tr></thead>
      <tbody>{src.map(t => {
        const o = ov[t.key];
        return (
          <tr key={t.key}>
            <td>{t.label}</td>
            <td><OverrideField label={`${t.label} Warnung`} value={o?.warn} auto={t.warn} onChange={v => set(t.key, 'warn', v)} /></td>
            <td><OverrideField label={`${t.label} kritisch`} value={o?.critical} auto={t.critical} onChange={v => set(t.key, 'critical', v)} /></td>
            <td className="th-origin"><span className={`kind ${t.kind}`}>{KIND_LABEL[t.kind] ?? t.kind}</span> <small className="dim">{t.source}{t.sourceUrl && <> · <a href={t.sourceUrl} target="_blank" rel="noreferrer">Quelle</a></>}</small></td>
            <td>{o && <button className="btn sm ghost" onClick={() => save({ temperatureOverrides: Object.fromEntries(Object.entries(ov).filter(([k]) => k !== t.key)) })}>Automatisch</button>}</td>
          </tr>
        );
      })}</tbody>
    </table>
  );
}

function Pairing() {
  const st = useStore();
  const ss = useServerSettings();
  const [pair, setPair] = useState<{ code: string; expires: string; urls: string[] }>();
  const [devices, setDevices] = useState<{ id: string; name: string; created: string; lastSeen?: string; lastIp?: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const local = st.status?.principal === 'Local';
  const lan = st.status?.lan;
  const loadDevices = () => { if (local) api.get<typeof devices>('/api/devices').then(setDevices).catch(() => undefined); };
  useEffect(loadDevices, [local]);

  const toggleLan = async (on: boolean) => {
    setBusy(true); setPair(undefined);
    await api.post('/api/lan', { enabled: on });
    // Server startet neu – kurz warten und Status neu laden
    setTimeout(async () => { await store.refreshStatus(); await serverSettings.load(); setBusy(false); }, 1500);
  };
  const qr = (url: string) => { const q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); };

  if (!local) return <p className="dim">Netzwerkfreigabe und Gerätekopplung lassen sich nur direkt am PC verwalten.</p>;
  return (
    <>
      <Row label="LAN-Zugriff (Smartphone, weitere PCs)" hint={<>Standardmäßig aus: Dann lauscht RØK1N nur auf 127.0.0.1. Ist der Zugriff an, akzeptiert RØK1N nur gekoppelte Geräte mit eigenem Token. Port {ss?.networkAccess.port}{lan?.bound ? ' · aktiv' : ''}{lan?.error ? ` · ${lan.error}` : ''}{lan?.bound && lan.firewallManaged && !lan.firewall ? ' · Firewall-Regel für private Netzwerke gesetzt' : ''}{lan?.firewall ? ` · ${lan.firewall}` : ''}</>}>
        <Switch on={!!ss?.networkAccess.lanEnabled} onChange={toggleLan} label="LAN-Zugriff" />{busy && <span className="dim">Neustart …</span>}
      </Row>
      {ss?.networkAccess.lanEnabled && lan?.bound && (
        <div className="pairing">
          {!pair ? (
            <button className="btn primary" onClick={() => api.post<typeof pair>('/api/lan/pairing').then(setPair)}>Gerät koppeln</button>
          ) : (
            <div className="pair-box">
              {pair.urls.slice(0, 2).map(u => <div key={u} className="qr" dangerouslySetInnerHTML={{ __html: qr(u) }} />)}
              <div>
                <b>Mit der iPhone-Kamera scannen</b>
                <p className="dim small">Gültig bis {new Date(pair.expires).toLocaleTimeString('de-DE')}. Danach in Safari über „Teilen → Zum Home-Bildschirm“ als App installieren.</p>
                {pair.urls.map(u => <code key={u} className="url">{u.replace(/#.*/, '#…')}</code>)}
                <p className="dim small">Pairing-Code für weitere PCs (Systeme → System hinzufügen):</p>
                <code className="url sel">{pair.code}</code>
              </div>
            </div>
          )}
          <div className="note" style={{ marginTop: 12 }}>Die Verbindung läuft unverschlüsselt per HTTP im lokalen Netz. Aktiviere den Zugriff nur in vertrauenswürdigen Netzen (nicht im öffentlichen WLAN). Ein abgefangenes Geräte-Token lässt sich unten jederzeit widerrufen.</div>
        </div>
      )}
      <h3 className="sub">Gekoppelte Geräte</h3>
      {devices.length === 0 ? <p className="dim">Keine Geräte gekoppelt.</p> : (
        <table className="grid"><thead><tr><th>Gerät</th><th>Gekoppelt</th><th>Zuletzt aktiv</th><th>IP</th><th /></tr></thead>
          <tbody>{devices.map(d => <tr key={d.id}><td>{d.name}</td><td>{dateTime(d.created)}</td><td>{d.lastSeen ? dateTime(d.lastSeen) : '—'}</td><td className="num">{d.lastIp ?? '—'}</td>
            <td><button className="btn sm danger" onClick={() => api.del(`/api/devices/${d.id}`).then(loadDevices)}>Widerrufen</button></td></tr>)}</tbody></table>
      )}
    </>
  );
}

export function SettingsView() {
  const u = useUi();
  const ss = useServerSettings();
  const st = useStore();
  const d = useDesktop();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(t); }, []);
  // Diagnosestatus (Messdauer je Teilbereich, letzter Fehler) laufend aktualisieren, solange die Optionen offen sind
  useEffect(() => { void store.refreshStatus(); const t = setInterval(() => void store.refreshStatus(), 5000); return () => clearInterval(t); }, []);
  useEffect(() => { if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, []);
  const save = (p: Partial<ServerSettings>) => serverSettings.save(p);
  const th = ss?.thresholds ?? DEFAULT_THRESHOLDS;
  const setTh = (k: keyof Thresholds) => (v: number) => save({ thresholds: { ...th, [k]: v } });
  const self = st.snapshot?.self; const caps = st.snapshot?.capabilities;
  const local = st.status?.principal === 'Local';
  // Versteckter Schalter: 7× auf die Versionsnummer tippen. Ist der Expertenmodus schon an, bleibt der Bereich sichtbar.
  const [expert, setExpert] = useState(() => { try { return sessionStorage.getItem('rok1n.expert') === '1'; } catch { return false; } });
  const [taps, setTaps] = useState(0);
  const fanOn = st.snapshot?.fanControl !== undefined && st.snapshot.fanControl.mode !== 'bios';
  useEffect(() => { if (local) api.get<{ enabled: boolean }>('/api/fans').then(f => { if (f.enabled) setExpert(true); }, () => { }); }, [local]);
  const tapVersion = () => {
    const n = taps + 1; setTaps(n);
    if (n >= 7 && !expert) { setExpert(true); try { sessionStorage.setItem('rok1n.expert', '1'); } catch { /* egal */ } sfx.confirm(); setTimeout(() => document.getElementById('fans')?.scrollIntoView({ behavior: 'smooth' }), 50); }
  };
  const showFans = local && (expert || fanOn);

  return (
    <div className="page settings">
      <h1>Optionen</h1>
      <nav className="set-nav">{[['appearance', 'Darstellung'], ['cockpit', 'Cockpit & Immersive'], ['oled', 'OLED-Schutz'], ['polling', 'Messung'], ['thresholds', 'Grenzwerte'], ['energy', 'Energie'], ['gaming', 'Gaming'], ['overlay', 'Overlay'], ['panel', 'Sensor-Panel'], ['windows', 'Windows'], ['network', 'Mobile & Netzwerk'], ['history', 'Historie'], ['diag', 'Diagnose'], ...(showFans ? [['fans', 'Expertenmodus']] : []), ['about', 'Über']].map(([id, l]) => <a key={id} href={`#${id}`}>{l}</a>)}</nav>

      <section id="appearance" className="section"><h2>Darstellung</h2>
        <div className="themes">{THEMES.map(t => <ThemeCard key={t.id} t={t} on={u.theme === t.id} />)}</div>
        <Row label="Helligkeit leuchtender Elemente" hint="Reduziert Glow und Leuchteffekte – schont OLED-Panels."><input type="range" min={0} max={1.5} step={0.05} value={u.glow} onChange={e => ui.set({ glow: +e.target.value })} /><span className="num">{Math.round(u.glow * 100)} %</span></Row>
        <Row label="Animations-Bildrate" hint="Begrenzt die Bildrate der Instrumente. Auf 240-Hz-Monitoren spart 60 fps rund drei Viertel der Renderarbeit."><Seg value={u.fpsCap} onChange={v => ui.set({ fpsCap: v })} options={[[30, '30'], [60, '60'], [120, '120'], [0, 'Monitor']]} /></Row>
        <Row label="Effekte" hint="„Reduziert“ halbiert Partikel; „Minimal“ zeigt nur Werte und begrenzt auf 15 fps."><Seg value={u.effects} onChange={v => ui.set({ effects: v })} options={[['full', 'Voll'], ['reduced', 'Reduziert'], ['minimal', 'Minimal']]} /></Row>
        <Row label="Effekte beim Spielen automatisch reduzieren" hint="Während einer erkannten Gaming-Session: 20 fps, weniger Partikel."><Switch on={u.reduceWhileGaming} onChange={v => ui.set({ reduceWhileGaming: v })} /></Row>
        <Row label="Startanimation" hint="Reaktor-Zündung beim Öffnen, einmal pro Sitzung. Ein Klick überspringt sie."><Switch on={u.bootAnimation} onChange={v => ui.set({ bootAnimation: v })} /></Row>
        <Row label="UI-Sounds" hint="Dezente, synthetisch erzeugte Klänge für Navigation und Warnungen."><Switch on={u.sounds} onChange={v => { ui.set({ sounds: v }); if (v) setTimeout(sfx.confirm, 50); }} />{u.sounds && <input type="range" min={0.05} max={1} step={0.05} value={u.soundVolume} onChange={e => ui.set({ soundVolume: +e.target.value })} aria-label="Lautstärke" />}</Row>
      </section>


      <section id="cockpit" className="section"><h2>Cockpit & Immersive</h2>
        <p className="dim">Die Oberfläche passt ihre Atmosphäre an den gemessenen Systemzustand an. Ein Wechsel erfolgt erst, wenn ein Zustand einige Sekunden anliegt, und jeder Zustand bleibt mindestens die eingestellte Zeit (Warnungen und Spielstart ausgenommen).</p>
        <Row label="Automatische Zustände" hint="Aus = immer Leerlauf-Darstellung."><Switch on={u.cockpit.auto} onChange={v => ui.set(c => ({ cockpit: { ...c.cockpit, auto: v } }))} /></Row>
        <Row label="Zustände einzeln" hint="Gaming: bei erkannter Session · Workload: CPU oder GPU ab 45 % für 8 s · Thermal Alert: Messwert über der hardwareabhängigen Warnschwelle für 3 s.">
          {(['gaming', 'workload', 'thermal'] as const).map(k => <label key={k} className="chk"><input type="checkbox" checked={u.cockpit[k]} onChange={e => ui.set(c => ({ cockpit: { ...c.cockpit, [k]: e.target.checked } }))} /> {MODE_LABEL[k]}</label>)}
        </Row>
        <Row label="Fester Zustand" hint="Überschreibt die Automatik (im Immersive Mode auch mit Taste M)."><select className="input" value={u.cockpit.manual ?? ''} onChange={e => ui.set(c => ({ cockpit: { ...c.cockpit, manual: (e.target.value || null) as CockpitMode | null } }))}><option value="">Automatisch</option>{(['idle', 'gaming', 'workload', 'thermal'] as CockpitMode[]).map(m => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}</select></Row>
        <Row label="Mindestdauer je Zustand"><NumberField value={u.cockpit.minDwellSec} min={0} max={300} unit="s" width={64} onChange={v => ui.set(c => ({ cockpit: { ...c.cockpit, minDwellSec: v } }))} /></Row>
        <Row label="Nachtmodus" hint="Stark gedimmt, weniger Bewegung, 24 fps."><Seg value={u.cockpit.night} onChange={v => ui.set(c => ({ cockpit: { ...c.cockpit, night: v } }))} options={[['off', 'Aus'], ['schedule', 'Zeitplan'], ['on', 'An']]} />
          {u.cockpit.night === 'schedule' && <><input className="input" type="time" value={u.cockpit.nightFrom} onChange={e => ui.set(c => ({ cockpit: { ...c.cockpit, nightFrom: e.target.value } }))} /><span className="dim">bis</span><input className="input" type="time" value={u.cockpit.nightTo} onChange={e => ui.set(c => ({ cockpit: { ...c.cockpit, nightTo: e.target.value } }))} /></>}
        </Row>
        <Row label="Flügel beim Spielen/Workload umstellen" hint="Die äußeren Module wechseln je Zustand auf die unten gewählte Belegung."><Switch on={u.cockpit.adaptWidgets} onChange={v => ui.set(c => ({ cockpit: { ...c.cockpit, adaptWidgets: v } }))} /></Row>
        <div className="wing-grid">
          <span /><span className="dim">Links oben</span><span className="dim">Links unten</span><span className="dim">Rechts oben</span><span className="dim">Rechts unten</span>
          {(['idle', 'gaming', 'workload'] as const).map(m => (
            <Fragment key={m}>
              <span>{MODE_LABEL[m]}</span>
              {[0, 1].flatMap(side => [0, 1].map(slot => (
                <select key={`${side}${slot}`} className="input" value={u.wings[m][side][slot] ?? ''} aria-label={`${MODE_LABEL[m]} ${side ? 'rechts' : 'links'} ${slot + 1}`}
                  onChange={e => ui.set(c => { const w = structuredClone(c.wings); w[m][side][slot] = e.target.value; w[m][side] = w[m][side].filter(Boolean); return { wings: w }; })}>
                  <option value="">– leer –</option>
                  {WIDGETS.filter(w => !['core', 'cpu', 'gpu', 'gauge'].includes(w.type)).map(w => <option key={w.type} value={w.type}>{w.name}</option>)}
                </select>
              )))}
            </Fragment>
          ))}
        </div>
        <Row label="Immersive: Navigation ausblenden nach" hint="Mausbewegung blendet sie wieder ein."><NumberField value={u.immersive.navHideSec} step={0.5} min={1} max={30} unit="s" width={64} onChange={v => ui.set(c => ({ immersive: { ...c.immersive, navHideSec: v } }))} /></Row>
        <Row label="Immersive: Startansicht"><Seg value={u.immersive.content} onChange={v => ui.set(c => ({ immersive: { ...c.immersive, content: v } }))} options={[['cockpit', 'Cockpit'], ['grid', 'Command (Widgets)']]} /></Row>
        {desktop.available && d && <Row label="Beim Start im Immersive Mode öffnen" hint={`Randloses Vollbild auf dem gewählten Bildschirm (Windows → Bildschirm). Tastenkombination: ${d.hotkeys.cinema}.`}><Switch on={!!d.immersiveOnStart} onChange={v => desktop.send('immersiveOnStart', v)} /></Row>}
      </section>

      <section id="oled" className="section"><h2>OLED-Schutz</h2>
        <p className="note">Diese Funktionen verringern das Einbrenn-Risiko statischer Inhalte. Einen vollständigen Schutz können sie nicht garantieren. Nutze zusätzlich die Pflegefunktionen deines Monitors.</p>
        <Row label="Pixel Shift" hint="Verschiebt die Oberfläche unmerklich um wenige Pixel."><Switch on={u.oled.pixelShift} onChange={v => ui.set(c => ({ oled: { ...c.oled, pixelShift: v } }))} /><NumberField value={u.oled.shiftMinutes} min={1} max={60} unit="min" width={60} onChange={v => ui.set(c => ({ oled: { ...c.oled, shiftMinutes: v } }))} /></Row>
        <Row label="Automatisch dimmen nach Inaktivität" hint="0 = aus"><NumberField value={u.oled.dimAfterMin} min={0} max={240} unit="min" width={60} onChange={v => ui.set(c => ({ oled: { ...c.oled, dimAfterMin: v } }))} /><span className="dim">auf</span><NumberField value={Math.round(u.oled.dimLevel * 100)} min={5} max={95} unit="%" width={60} onChange={v => ui.set(c => ({ oled: { ...c.oled, dimLevel: v / 100 } }))} /></Row>
        <Row label="Statische Elemente ausblenden" hint="Navigation und Leisten nach Inaktivität ausblenden (0 = aus)."><NumberField value={u.oled.hideStaticAfterMin} min={0} max={240} unit="min" width={60} onChange={v => ui.set(c => ({ oled: { ...c.oled, hideStaticAfterMin: v } }))} /></Row>
        <Row label="OLED-Screensaver" hint="Schwarzbild mit wanderndem Mini-Core. Startet nicht während eines Spiels (0 = aus)."><NumberField value={u.oled.screensaverAfterMin} min={0} max={480} unit="min" width={60} onChange={v => ui.set(c => ({ oled: { ...c.oled, screensaverAfterMin: v } }))} /></Row>
      </section>

      {ss && <>
        <section id="polling" className="section"><h2>Messung</h2>
          <Row label="Intervall bei sichtbarem Dashboard"><NumberField value={ss.polling.activeIntervalMs} min={250} max={10000} unit="ms" onChange={v => save({ polling: { ...ss.polling, activeIntervalMs: v } })} /></Row>
          <Row label="Intervall im Hintergrund" hint="Wenn kein Fenster sichtbar ist – nur Historie und Warnungen."><NumberField value={ss.polling.backgroundIntervalMs} min={1000} max={60000} unit="ms" onChange={v => save({ polling: { ...ss.polling, backgroundIntervalMs: v } })} /></Row>
          <Row label="Intervall während eines Spiels"><NumberField value={ss.polling.gamingIntervalMs} min={250} max={10000} unit="ms" onChange={v => save({ polling: { ...ss.polling, gamingIntervalMs: v } })} /></Row>
          <Row label="Prozessliste nur jede n-te Messung" hint="Die Prozessanalyse ist die teuerste Abfrage."><NumberField value={ss.polling.processScanEvery} min={1} max={30} unit="×" width={60} onChange={v => save({ polling: { ...ss.polling, processScanEvery: v } })} /></Row>
          <Row label="Low-Performance-Modus" hint="Mindestens 2 s Abstand und minimale Effekte – für schwächere Systeme und Notebooks im Akkubetrieb."><Switch on={ss.polling.lowPerformanceMode} onChange={v => { save({ polling: { ...ss.polling, lowPerformanceMode: v } }); ui.set({ effects: v ? 'minimal' : 'full' }); }} /></Row>
          <Row label="Ping-Ziel für Latenzmessung"><input className="input" defaultValue={ss.pingTarget} onBlur={e => e.target.value !== ss.pingTarget && save({ pingTarget: e.target.value.trim() })} style={{ width: 180 }} /></Row>
          <Row label="Systemname"><input className="input" defaultValue={ss.systemName} onBlur={e => e.target.value !== ss.systemName && save({ systemName: e.target.value.trim() })} style={{ width: 180 }} /></Row>
        </section>

        <section id="thresholds" className="section"><h2>Grenzwerte</h2>
          <p className="dim">Temperaturgrenzen richten sich automatisch nach der erkannten Hardware. Ein eigener Wert überschreibt die Automatik; leeres Feld = automatisch (der graue Wert gilt).</p>
          <TemperatureLimits save={save} />
          <h3 style={{ marginTop: 22 }}>Weitere Grenzwerte</h3>
          <div className="th-grid">
            {([['RAM-Belegung', 'ramLoadWarn', 'ramLoadCritical', '%'], ['Freier Speicher unter', 'diskFreePercentWarn', 'diskFreePercentCritical', '%']] as [string, keyof Thresholds, keyof Thresholds, string][]).map(([l, w, c, unit]) => (
              <div key={l} className="th-row"><span>{l}</span><span className="dim">Warnung</span><NumberField value={th[w]} unit={unit} width={64} onChange={setTh(w)} /><span className="dim">kritisch</span><NumberField value={th[c]} unit={unit} width={64} onChange={setTh(c)} /></div>
            ))}
            <div className="th-row"><span>Latenz / Paketverlust</span><span className="dim">Warnung</span><NumberField value={th.latencyWarnMs} unit="ms" width={64} onChange={setTh('latencyWarnMs')} /><span className="dim">Verlust</span><NumberField value={th.packetLossWarn} unit="%" width={64} onChange={setTh('packetLossWarn')} /></div>
            <div className="th-row"><span>Systemverbrauch (geschätzt)</span><span className="dim">Warnung</span><NumberField value={th.powerWarnW} unit="W" width={64} onChange={setTh('powerWarnW')} /><span className="dim">Dauer</span><NumberField value={th.sustainSeconds} unit="s" width={64} onChange={setTh('sustainSeconds')} /></div>
          </div>
          <button className="btn sm ghost" onClick={() => save({ thresholds: DEFAULT_THRESHOLDS, temperatureOverrides: {} })}>Alle Grenzwerte auf Automatik/Standard</button>
        </section>

        <section id="energy" className="section"><h2>Energie</h2>
          <Row label="Strompreis"><NumberField value={ss.energy.pricePerKwh} step={0.01} min={0} max={10} unit={`${ss.energy.currency}/kWh`} onChange={v => save({ energy: { ...ss.energy, pricePerKwh: v } })} /></Row>
          <Row label="Pauschale für nicht gemessene Komponenten" hint="Mainboard, RAM, Laufwerke, Lüfter, Pumpe, USB-Geräte."><NumberField value={ss.energy.unmeasuredBaseW} min={0} max={500} unit="W" onChange={v => save({ energy: { ...ss.energy, unmeasuredBaseW: v } })} /></Row>
          <Row label="Netzteil-Wirkungsgrad" hint="80 PLUS Gold ≈ 0,90 · Platinum ≈ 0,92 · Titanium ≈ 0,94"><NumberField value={ss.energy.psuEfficiency} step={0.01} min={0.5} max={1} onChange={v => save({ energy: { ...ss.energy, psuEfficiency: v } })} /></Row>
          <Row label="Monitor einrechnen"><Switch on={ss.energy.includeMonitor} onChange={v => save({ energy: { ...ss.energy, includeMonitor: v } })} /><NumberField value={ss.energy.monitorW} min={0} max={400} unit="W" width={64} onChange={v => save({ energy: { ...ss.energy, monitorW: v } })} /></Row>
        </section>

        <section id="gaming" className="section"><h2>Gaming</h2>
          <Row label="Spiele automatisch erkennen"><Switch on={ss.gaming.autoDetect} onChange={v => save({ gaming: { ...ss.gaming, autoDetect: v } })} /></Row>
          <Row label="Sessions aufzeichnen" hint="Nur Sessions ab der Mindestdauer werden gespeichert."><Switch on={ss.gaming.recordSessions} onChange={v => save({ gaming: { ...ss.gaming, recordSessions: v } })} /><NumberField value={ss.gaming.minSessionSeconds} min={10} max={3600} unit="s" width={70} onChange={v => save({ gaming: { ...ss.gaming, minSessionSeconds: v } })} /></Row>
          <Row label="Immer als Spiel behandeln" hint="Exe-Namen, kommagetrennt (z. B. eigene Emulatoren)."><input className="input" style={{ width: 340 }} disabled={!local} defaultValue={ss.gaming.includeExecutables.join(', ')} onBlur={e => save({ gaming: { ...ss.gaming, includeExecutables: e.target.value.split(',').map(x => x.trim()).filter(Boolean) } })} /></Row>
          <Row label="Nie als Spiel behandeln"><input className="input" style={{ width: 340 }} disabled={!local} defaultValue={ss.gaming.excludeExecutables.join(', ')} onBlur={e => save({ gaming: { ...ss.gaming, excludeExecutables: e.target.value.split(',').map(x => x.trim()).filter(Boolean) } })} /></Row>
          <Row label="PresentMon-Pfad" hint={<>Leer = <code>tools\PresentMon.exe</code> im App-Ordner. Status: {caps?.presentMon ? <span className="ok">aktiv</span> : <span className="hot">nicht aktiv</span>}. Änderung wirkt nach Neustart.</>}>
            <input className="input" style={{ width: 340 }} disabled={!local} defaultValue={ss.gaming.presentMonPath ?? ''} placeholder="C:\Tools\PresentMon.exe" onBlur={e => save({ gaming: { ...ss.gaming, presentMonPath: e.target.value.trim() || undefined } })} /></Row>
        </section>
      </>}

      <section id="overlay" className="section"><h2>Gaming-Overlay</h2>
        <p className="dim">Das Overlay ist ein eigenes, transparentes Fenster über dem Spiel. Es wird nichts in Spiele injiziert und kein Anti-Cheat-System berührt. Bei exklusivem Vollbild zeichnet Windows keine fremden Fenster darüber. Dann im Spiel „Randloses Fenster“ wählen oder die Stealth-Leiste auf einem zweiten Monitor bzw. das iPhone nutzen.</p>
        <Row label="Stil"><Seg value={u.overlay.style} onChange={v => ui.set(c => ({ overlay: { ...c.overlay, style: v } }))} options={[['table', 'Tabelle'], ['stack', 'Block'], ['bar', 'Leiste'], ['minimal', 'Minimal']]} /></Row>
        {u.overlay.style === 'table' && <Row label="Farben" hint="Klassisch: GPU grün, CPU rot, RAM blau, FPS orange."><Seg value={u.overlay.colors ?? 'classic'} onChange={v => ui.set(c => ({ overlay: { ...c.overlay, colors: v } }))} options={[['classic', 'Klassisch'], ['theme', 'Theme']]} /></Row>}
        <Row label="Größe"><input type="range" min={0.6} max={2} step={0.05} value={u.overlay.scale} onChange={e => ui.set(c => ({ overlay: { ...c.overlay, scale: +e.target.value } }))} /><span className="num">{Math.round(u.overlay.scale * 100)} %</span></Row>
        <Row label="Deckkraft"><input type="range" min={0.2} max={1} step={0.05} value={u.overlay.opacity} onChange={e => ui.set(c => ({ overlay: { ...c.overlay, opacity: +e.target.value } }))} /><span className="num">{Math.round(u.overlay.opacity * 100)} %</span></Row>
        <Row label="Vorlage" hint="Übernimmt die Auswahl wie im bekannten Afterburner-Stil: Uhrzeit, GPU, CPU, RAM, FPS mit Verlauf."><button className="btn sm" onClick={() => ui.set(c => ({ overlay: { ...c.overlay, style: 'table', colors: 'classic', items: ['clock', 'gpuTemp', 'gpu', 'gpuClock', 'vram', 'vramClock', 'gpuFans', 'cpuTemp', 'cpu', 'cpuClock', 'cpuPower', 'ram', 'fps', 'frametime', 'ftGraph'] } }))}>Komplett-Tabelle</button></Row>
        <Row label="Anzeigen">
          <div className="metric-pick">{OVERLAY_ITEMS.map(({ key: k, pick: l }) => {
            const on = u.overlay.items.includes(k);
            return <button key={k} className={on ? 'on' : ''} onClick={() => ui.set(c => ({ overlay: { ...c.overlay, items: on ? c.overlay.items.filter(x => x !== k) : [...c.overlay.items, k] } }))}>{l}</button>;
          })}</div>
        </Row>
        {desktop.available && d ? (
          <Row label="Overlay anzeigen" hint={`Tastenkombination: ${d.hotkeys.overlay}. Position: Overlay mit gedrückter Strg-Taste ziehen, solange „Klicks durchlassen“ aus ist.`}>
            <Switch on={d.overlayVisible} onChange={v => desktop.send('overlay', v)} /><span className="dim">Klicks durchlassen</span><Switch on={d.overlayClickThrough} onChange={v => desktop.send('overlayClickThrough', v)} />
          </Row>
        ) : <p className="note">Im Browser kann das Overlay als Fenster unter <a href="/overlay" target="_blank" rel="noreferrer">/overlay</a> geöffnet werden, das Sensor-Panel unter <a href="/panel" target="_blank" rel="noreferrer">/panel</a>. Die Desktop-App stellt es transparent und klick-durchlässig über das Spiel.</p>}
      </section>

      {desktop.available && d && (
        <section id="panel" className="section"><h2>Sensor-Panel</h2>
          <p className="dim">Die Overlay-Tabelle bildschirmfüllend auf einem eigenen Monitor, zum Beispiel einem hochkant gedrehten. Werte und Farben wie oben beim Overlay. Die Schrift passt sich der Bildschirmgröße an. Esc schließt das Panel.</p>
          <Row label="Sensor-Panel anzeigen" hint="Wird beim nächsten Start wieder geöffnet, wenn es beim Beenden offen war."><Switch on={!!d.panelVisible} onChange={v => desktop.send('panel', v)} /></Row>
          <Row label="Bildschirm" hint="Automatisch: der erste hochkant gedrehte Monitor, sonst der letzte.">
            <select className="input" value={d.panelScreen ?? -1} onChange={e => desktop.send('panelScreen', +e.target.value)}>
              <option value={-1}>Automatisch</option>
              {d.screens.map(sc => <option key={sc.index} value={sc.index}>{sc.name} – {sc.width}×{sc.height}{sc.height > sc.width ? ' (hochkant)' : ''}{sc.primary ? ' (primär)' : ''}</option>)}
            </select>
          </Row>
        </section>
      )}

      <section id="windows" className="section"><h2>Windows</h2>
        {desktop.available && d ? <>
          <Row label="Mit Windows starten" hint="„Mit Adminrechten“ startet ohne Nachfrage über die Aufgabenplanung – nötig für Lüftersteuerung, alle Sensoren und Mainboard-RGB. Beim Umstellen fragt Windows einmal nach.">
            <select className="input" value={d.autostartMode ?? (d.autostart ? 'normal' : 'off')} onChange={e => desktop.send('autostartMode', e.target.value)}>
              <option value="off">Aus</option><option value="normal">Normal</option><option value="admin">Mit Adminrechten (ohne Nachfrage)</option>
            </select>
          </Row>
          <Row label="Minimiert im Infobereich starten"><Switch on={d.startMinimized} onChange={v => desktop.send('startMinimized', v)} /></Row>
          <Row label="Immer im Vordergrund"><Switch on={d.alwaysOnTop} onChange={v => desktop.send('alwaysOnTop', v)} /></Row>
          <Row label="Windows-Benachrichtigungen bei Warnungen"><Switch on={d.notifications} onChange={v => desktop.send('notifications', v)} /></Row>
          <Row label="Immersive Mode auf Bildschirm">
            <select className="input" value={d.cinemaScreen} onChange={e => desktop.send('cinemaScreen', +e.target.value)}>{d.screens.map(s => <option key={s.index} value={s.index}>{s.name} – {s.width}×{s.height}{s.primary ? ' (primär)' : ''}</option>)}</select>
            <button className="btn sm" onClick={() => desktop.send('openCinema')}>Öffnen</button>
          </Row>
          <Row label="Stealth-Leiste"><Switch on={d.stealthVisible} onChange={v => desktop.send('stealth', v)} /></Row>
          <Row label="Globale Tastenkombinationen" hint="Overlay · Hauptfenster · Stealth · Immersive"><code>{d.hotkeys.overlay}</code><code>{d.hotkeys.main}</code><code>{d.hotkeys.stealth}</code><code>{d.hotkeys.cinema}</code></Row>
          <Row label="Erweiterte Sensoren" hint={d.elevated ? 'RØK1N läuft mit Administratorrechten.' : 'CPU-Temperaturen, Mainboard-Lüfter, Spannungen und PresentMon brauchen Adminrechte. RØK1N fragt sie nur an, wenn du das hier auslöst.'}>
            {d.elevated ? <span className="ok">Aktiv</span> : <button className="btn sm" onClick={() => desktop.send('restartElevated')}>Mit Adminrechten neu starten</button>}
          </Row>
          <Row label="Modus"><span className="dim">{d.portable ? 'Portabel (Daten im App-Ordner)' : 'Installiert (Daten in %LOCALAPPDATA%\\ROK1N)'}</span></Row>
        </> : <p className="dim">Diese Optionen stehen in der Windows-Desktop-App zur Verfügung.</p>}
      </section>

      <section id="network" className="section"><h2>Mobile & Netzwerk</h2><Pairing /></section>

      {ss && <section id="history" className="section"><h2>Historie</h2>
        <Row label="Messwerte aufzeichnen"><Switch on={ss.history.enabled} onChange={v => save({ history: { ...ss.history, enabled: v } })} /></Row>
        <Row label="Aufbewahrung" hint="5-s-Daten · 1-min-Daten · 1-h-Daten">
          <NumberField value={ss.history.fineRetentionHours} min={1} max={720} unit="h" width={60} onChange={v => save({ history: { ...ss.history, fineRetentionHours: v } })} />
          <NumberField value={ss.history.minuteRetentionDays} min={1} max={365} unit="Tage" width={60} onChange={v => save({ history: { ...ss.history, minuteRetentionDays: v } })} />
          <NumberField value={ss.history.hourRetentionDays} min={7} max={3650} unit="Tage" width={70} onChange={v => save({ history: { ...ss.history, hourRetentionDays: v } })} />
        </Row>
        <Row label="Datenbankgröße"><span className="num">{bytes(st.status?.historyBytes)}</span>{st.status?.dataDirectory && <code className="dim">{st.status.dataDirectory}</code>}</Row>
      </section>}

      <section id="diag" className="section"><h2>Diagnose & Ressourcen</h2>
        <div className="diag">
          <div><span className="lbl">Dienst CPU</span><b className="num">{self?.cpuPercent !== undefined ? `${num(self.cpuPercent, 2)} %` : '—'}</b></div>
          <div><span className="lbl">Dienst RAM</span><b className="num">{self ? `${num(self.workingSetMb)} MB` : '—'}</b></div>
          <div><span className="lbl">Messdauer</span><b className="num">{self ? `${num(self.lastSampleMs, 1)} ms` : '—'}</b></div>
          <div><span className="lbl">Intervall</span><b className="num">{self ? `${num(self.intervalMs)} ms` : '—'}</b><small className="dim">{self?.mode}</small></div>
          <div><span className="lbl">UI-Bildrate</span><b className="num">{renderStats.fps} / {renderStats.budgetFps >= 1000 ? '∞' : renderStats.budgetFps} fps</b></div>
          <div><span className="lbl">UI-Renderzeit</span><b className="num">{num(renderStats.frameMs, 2)} ms/Frame</b></div>
          <div><span className="lbl">Clients</span><b className="num">{self?.clients ?? '—'}</b></div>
        </div>
        <TwinPerfRow />
        <h3 className="set-sub">Leistungsmessung</h3>
        <PerfLogSection version={st.status?.version ?? "?"} />
        {st.status?.engine?.lastError && <div className="note warn" style={{ marginTop: 12 }}>Letzter Messfehler: {st.status.engine.lastError}</div>}
        {st.status?.logFile && <p className="dim small" style={{ marginTop: 10 }}>Protokoll: <code>{st.status.logFile}</code></p>}
        {st.status?.engine?.timings && st.status.engine.timings.length > 0 && (
          <details className="timings" style={{ marginTop: 12 }}>
            <summary>Messdauer je Teilbereich – letzte Messung {num(st.status.engine.tickMs, 0)} ms, längste seit Start {num(st.status.engine.maxTickMs, 0)} ms</summary>
            <table className="grid"><thead><tr><th>Bereich</th><th className="r">zuletzt</th><th className="r">max. seit Start</th></tr></thead>
              <tbody>{st.status.engine.timings.map(t => <tr key={t.area} className={t.maxMs > 1500 ? 'slow' : undefined}><td>{t.area}</td><td className="r num">{num(t.lastMs, 1)} ms</td><td className="r num">{num(t.maxMs, 0)} ms</td></tr>)}</tbody>
            </table>
            <p className="dim small">Bereiche über 1,5 s werden im Protokoll vermerkt. Laufwerks- und WMI-Abfragen laufen im Hintergrund und bremsen den Messtakt nicht.</p>
          </details>
        )}
        <h3 className="sub">Sensorquellen</h3>
        <div className="caps">
          {([['LibreHardwareMonitor', caps?.hardwareMonitor], ['NVIDIA NVML', caps?.nvml], ['PresentMon (FPS)', caps?.presentMon], ['PawnIO-Treiber', caps?.pawnIo], ['Administratorrechte', caps?.elevated]] as [string, boolean | undefined][]).map(([l, ok]) => <span key={l} className={`pill ${ok ? 'on' : ''}`}><i className="led" />{l}</span>)}
        </div>
        {caps?.notes.map(n => <div key={n} className="note" style={{ marginTop: 8 }}>{n}</div>)}
      </section>

      {showFans && <section id="fans" className="section expert"><h2>Expertenmodus: Lüfter</h2><FanExpertSection /></section>}

      <section id="about" className="section"><h2>Über RØK1N</h2>
        <p>RØK1N // SYSTEM CONTROL <span className="ver-tap" onClick={tapVersion}>{st.status?.version}</span> · {st.status?.source}</p>
        <p className="dim small">Zur Überwachung: RØK1N ändert keine Spannungen, Taktraten, BIOS-Einstellungen oder Power Limits. Einzige Ausnahme sind Mainboard-Lüfter im ausdrücklich eingeschalteten Expertenmodus. Alle Daten bleiben lokal.</p>
        <p className="dim small">Enthaltene Komponenten: LibreHardwareMonitorLib (MPL-2.0), PresentMon (MIT, optional), React (MIT), Chakra Petch & Saira (SIL OFL 1.1), qrcode-generator (MIT), Microsoft.Data.Sqlite (MIT).</p>
      </section>
    </div>
  );
}

/** Ressourcen des digitalen Zwillings (nur geöffnete Ansichten; unsichtbare Ansichten pausieren) */
function TwinPerfRow() {
  const p = useTwinPerf();
  return (
    <div className="diag" style={{ marginTop: 10 }}>
      <div><span className="lbl">Zwilling: Ansichten</span><b className="num">{p.views}</b><small className="dim">gerade geöffnet</small></div>
      <div><span className="lbl">Zwilling: Neuzeichnen</span><b className="num">{num(p.drawsPerSec, 1)} /s</b><small className="dim">nur bei Änderung</small></div>
      <div><span className="lbl">Zwilling: Zeichendauer</span><b className="num">{p.drawsPerSec > 0 ? `${num(p.avgMs, 2)} ms` : '—'}</b></div>
      <div><span className="lbl">Zwilling: Grafikspeicher</span><b className="num">≈{num(p.texMb, 0)} MB</b><small className="dim">Texturen, geschätzt · max. ≈{num(p.maxTexMb, 0)} MB</small></div>
      <div><span className="lbl">Zwilling seit Start</span><b className="num">{num(p.totalDraws)} Bilder</b><small className="dim">{p.totalDraws ? `Ø ${num(p.totalAvgMs, 2)} ms · max. ${num(p.maxMs, 1)} ms` : 'noch nicht geöffnet'}</small></div>
    </div>
  );
}
