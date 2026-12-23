// CINEMATIC SHOWCASE 2 – interaktiver Werbefilm mit echten Live-Daten. Vorgerenderte Perspektiven desselben Zwillings
// (Gesamtansicht, 32:9-Nahaufnahmen), langsame Kamerafahrten und Lichtstimmungen im Bild, Überblendungen zwischen Szenen.
// Keine vorgetäuschte 3D-Drehung, keine erfundenen Werte. Der Showcase verändert keine Geräte: er liest nur.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSnapshot } from '../lib/store';
import { ambient, useAmbient, useFramePolling, type AmbientState } from '../lib/ambient';
import { fanSlots, segmentColors } from '../lib/twin';
import { useManFans } from '../lib/twinActive';
import { navigate } from '../lib/router';
import { has, num, DASH } from '../lib/format';
import { TwinPhoto } from './ambient/TwinPhoto';
import { drawScreen } from './ambient/DeviceViews';
import { TwinVision, partLimit } from './TwinVision';
import { useTwinParts } from './Thermal';
import { useTwinPkg } from '../lib/twinActive';
import type { Snapshot } from '../lib/types';
import { showcaseSound } from '../lib/showcaseSound';

type Cam = { from: number[]; to: number[]; cover?: boolean; studio?: number[]; led?: number[]; lightDur?: number };
interface Scene { id: string; title: string; line: string; asset: 'hero' | 'detail' | 'vision' | 'desk'; pkg?: string; cam: Cam; weight?: number; side?: 'left' | 'right' }

const SC = './photo/showcase/';
// Szenenfolge: Einstieg mit Untersicht, Makro, Details, Thermal, große Schlussfahrt über den Arbeitsplatz
const SCENES: Scene[] = [
  { id: 'intro', title: 'RØK1N', line: 'Dein System. Live.', asset: 'hero', pkg: SC + 'hero/', side: 'left',
    cam: { from: [0.86, 0.36, 0.5], to: [0.98, 0.39, 0.5], studio: [0.25, 0.95], led: [0, 1], lightDur: 3600 } },
  { id: 'fan', title: 'Licht in Bewegung', line: 'Infinity-Lüfter mit den Farben, die deine Geräte gerade ausgeben.', asset: 'detail', pkg: SC + 'fan_macro/', side: 'left',
    cam: { from: [1.08, 0.6, 0.5], to: [1.0, 0.47, 0.5], cover: true, studio: [0.45, 0.65] } },
  { id: 'gpu', title: 'Grafikkarte', line: 'Kühlfinnen, Heatpipes, feste Lichtkante – und die Last in Echtzeit.', asset: 'detail', pkg: SC + 'gpu/', side: 'right',
    cam: { from: [1.0, 0.42, 0.5], to: [1.22, 0.36, 0.48], cover: true, studio: [0.8, 0.6] } },
  { id: 'aio', title: 'Wasserkühlung', line: 'Pumpenkopf, Drehanschlüsse, geflochtene Schläuche.', asset: 'detail', pkg: SC + 'aio/', side: 'right',
    cam: { from: [1.45, 0.74, 0.48], to: [1.6, 0.78, 0.5], cover: true, studio: [0.7, 1.0] } },
  { id: 'fans', title: 'Frischluft', line: 'Zwei Ansauglüfter, Leuchtleisten in Lüfterfarbe.', asset: 'detail', pkg: SC + 'fans/', side: 'left',
    cam: { from: [1.0, 0.6, 0.5], to: [1.14, 0.72, 0.5], cover: true, studio: [0.7, 0.55] } },
  { id: 'board', title: 'Mainboard', line: 'Arbeitsspeicher, Leiterbahnen, 24-Pin-Anschluss.', asset: 'detail', pkg: SC + 'board/', side: 'left',
    cam: { from: [1.0, 0.62, 0.5], to: [1.16, 0.72, 0.5], cover: true, studio: [0.85, 1.0] } },
  { id: 'rad', title: 'Abluft', line: 'Radiator mit zwei Lüftern – die Wärme verlässt das Gehäuse nach oben.', asset: 'detail', pkg: SC + 'rad/', side: 'left',
    cam: { from: [1.0, 0.5, 0.5], to: [1.2, 0.55, 0.45], cover: true, studio: [0.55, 0.75] } },
  { id: 'thermal', title: 'Thermal Vision', line: 'Gefärbt wird nur, was ein echter Sensor misst.', asset: 'vision', side: 'left', cam: { from: [1, 0.5, 0.5], to: [1, 0.5, 0.5] } },
  { id: 'finale', title: 'Dein Setup', line: 'Monitor, Tastatur, Mauspad und Gehäuse – mit echten Farben und Messwerten.', asset: 'desk', side: 'left', weight: 1.6,
    cam: { from: [1.7, 0.72, 0.36], to: [0.84, 0.4, 0.5], studio: [0.35, 1.0], led: [0.5, 1] } },
];

interface Prefs { secs: number; loop: boolean; sound: boolean }
const PKEY = 'rok1n.showcase';
const loadPrefs = (): Prefs => { try { return { secs: 9, loop: false, sound: false, ...JSON.parse(localStorage.getItem(PKEY) ?? '{}') }; } catch { return { secs: 9, loop: false, sound: false }; } };

export function ShowcaseView() {
  const s = useSnapshot(); const amb = useAmbient(); useEffect(() => { if (!ambient.state) void ambient.reload(); }, []);
  useFramePolling(true);      // nur lesen: aktuelle LED-Farben für die Darstellung
  const { scene: twin } = useTwinParts();
  const deskPkg = useTwinPkg('desk').pkg; const active = useTwinPkg('cinematic');
  // Nahaufnahmen gibt es für das Standardmodell; bei einer anderen Variante entfallen sie (keine fremden Bilder zeigen)
  const isDefault = !active.active || active.active === 'default';
  const scenes = useMemo(() => SCENES.filter(x => x.asset !== 'detail' || isDefault), [isDefault]);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const setP = (p: Partial<Prefs>) => setPrefs(o => { const n = { ...o, ...p }; try { localStorage.setItem(PKEY, JSON.stringify(n)); } catch { /* egal */ } return n; });
  const [i, setI] = useState(0); const [paused, setPaused] = useState(false); const [ended, setEnded] = useState(false);
  const [ui, setUi] = useState(true); const [panel, setPanel] = useState(false);
  const scene = scenes[Math.min(i, scenes.length - 1)];
  const dur = Math.round(prefs.secs * 1000 * (scene.weight ?? 1));
  const go = (n: number) => { setEnded(false); setI(((n % scenes.length) + scenes.length) % scenes.length); };
  useEffect(() => {
    if (paused || ended) return;
    const t = setTimeout(() => { if (i + 1 >= scenes.length && !prefs.loop) setEnded(true); else go(i + 1); }, dur);
    return () => clearTimeout(t);
  }, [i, paused, ended, dur, prefs.loop, scenes.length]);
  useEffect(() => { if (prefs.sound) showcaseSound.transition(); }, [i]);
  useEffect(() => { showcaseSound.enable(prefs.sound && !paused); return () => showcaseSound.enable(false); }, [prefs.sound, paused]);
  // Bedienelemente blenden sich aus, solange nichts bewegt wird
  useEffect(() => {
    let t = setTimeout(() => setUi(false), 2600);
    const wake = () => { setUi(true); clearTimeout(t); t = setTimeout(() => setUi(false), 2600); };
    window.addEventListener('mousemove', wake); window.addEventListener('pointerdown', wake);
    return () => { clearTimeout(t); window.removeEventListener('mousemove', wake); window.removeEventListener('pointerdown', wake); };
  }, []);
  const exit = () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); navigate('/twin'); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exit();
      else if (e.key === 'ArrowRight') go(i + 1); else if (e.key === 'ArrowLeft') go(i - 1);
      else if (e.key === ' ') { e.preventDefault(); setPaused(p => !p); }
      else if (e.key === 'f' || e.key === 'F') toggleFs();
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [i]);
  const toggleFs = () => { const el = document.documentElement; if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); else void el.requestFullscreen?.().catch(() => undefined); };

  return (
    <div className={`showcase2 ${ui || panel || paused ? 'ui' : ''}`} data-scene={scene.id}>
      <div className="sx-stage">
        {scenes.map((sc, k) => <Layer key={sc.id} on={k === i} next={k === (i + 1) % scenes.length} asset={sc.asset}>{(on: boolean) => <SceneVisual sc={sc} on={on} amb={amb} dur={dur} twin={twin} deskPkg={deskPkg} heroPkg={isDefault ? undefined : active.pkg} />}</Layer>)}
        <div className="sx-vignette" />
        <div className="sx-sweep" key={'sw' + scene.id} />
        <div className="sx-bars" />
      </div>
      <Copy key={scene.id} sc={scene} s={s} twin={twin} amb={amb} />
      <Instrument key={'i' + scene.id} id={scene.id} s={s} twin={twin} amb={amb} side={scene.side === 'right' ? 'left' : 'right'} />
      {ended && <div className="sx-end"><button className="btn primary" onClick={() => go(0)}>Noch einmal</button><button className="btn ghost" onClick={exit}>Beenden</button></div>}
      <div className="sx-progress" aria-hidden="true"><i key={i + String(paused) + String(dur)} style={{ animationDuration: `${dur}ms`, animationPlayState: paused || ended ? 'paused' : 'running' }} /></div>
      <div className="sx-ctl" role="toolbar" aria-label="Showcase-Steuerung">
        <button className="sx-b" onClick={() => go(i - 1)} aria-label="Vorherige Szene">‹</button>
        <button className="sx-b" onClick={() => setPaused(p => !p)}>{paused ? 'Abspielen' : 'Pause'}</button>
        <button className="sx-b" onClick={() => go(i + 1)} aria-label="Nächste Szene">›</button>
        <div className="sx-dots" role="tablist" aria-label="Szenen">{scenes.map((sc, k) => <button key={sc.id} role="tab" aria-selected={k === i} aria-label={sc.title} className={k === i ? 'on' : ''} onClick={() => go(k)} />)}</div>
        <button className="sx-b" onClick={() => setPanel(p => !p)} aria-expanded={panel}>Einstellungen</button>
        <button className="sx-b" onClick={toggleFs}>Vollbild</button>
        <button className="sx-b" onClick={exit}>Beenden</button>
        {panel && <div className="sx-panel" role="dialog" aria-label="Showcase-Einstellungen">
          <label>Szenendauer <input type="range" min={5} max={20} step={1} value={prefs.secs} onChange={e => setP({ secs: +e.target.value })} aria-label="Szenendauer in Sekunden" /><b className="num">{prefs.secs} s</b></label>
          <label className="chk"><input type="checkbox" checked={prefs.loop} onChange={e => setP({ loop: e.target.checked })} /> Endlos wiederholen</label>
          <label className="chk"><input type="checkbox" checked={prefs.sound} onChange={e => setP({ sound: e.target.checked })} /> Sounddesign (leise, synthetisch)</label>
          <p className="dim small">Nur Darstellung: der Showcase verändert keine Beleuchtung deiner Geräte. Tasten: Leertaste Pause, Pfeile Szene, F Vollbild, Esc Beenden.</p>
        </div>}
      </div>
    </div>
  );
}

/** Ebene mit Überblendung; bleibt nach dem Ausblenden kurz bestehen, damit der Wechsel weich ist. Die folgende Szene wird unsichtbar vorgeladen, damit der Wechsel ohne Ladepause gelingt. */
function Layer({ on, next, children, asset }: { on: boolean; next: boolean; children: (on: boolean) => ReactNode; asset: string }) {
  const [mounted, setMounted] = useState(on || next);
  useEffect(() => { if (on || next) setMounted(true); else { const t = setTimeout(() => setMounted(false), 1600); return () => clearTimeout(t); } }, [on, next]);   // nächste Szene vorladen
  return <div className={`sx-layer ${on ? 'on' : ''}`} data-asset={asset} aria-hidden={!on}>{mounted && children(on)}</div>;
}

const EMPTY = { devices: [], settings: { fanChannels: [] } } as unknown as AmbientState;

function SceneVisual({ sc, on, amb, dur, twin, deskPkg, heroPkg }: { sc: Scene; on: boolean; amb: AmbientState | null; dur: number; twin: ReturnType<typeof useTwinParts>['scene']; deskPkg: string; heroPkg?: string }) {
  const [start] = useState(() => performance.now());
  const camera = { key: `${sc.id}-${start}`, dur: dur + 1600, ...sc.cam };
  if (sc.asset === 'vision') return <TwinVision parts={twin.parts} fans={twin.twinFans} mode="temp" labels selected={null} onSelect={() => undefined} view="cinematic" airflow={false} />;
  if (sc.asset === 'desk') return <DeskFinale amb={amb} camera={on ? camera : null} pkg={deskPkg} />;
  const pkg = sc.asset === 'hero' && heroPkg ? heroPkg : sc.pkg!;
  return <TwinPhoto st={amb ?? EMPTY} pkg={pkg} label={`Showcase: ${sc.title}`} camera={on ? camera : null} compact={sc.asset === 'detail'} />;
}

/** Großformatige Typografie: Titel, eine Zeile, eine Hauptkennzahl */
function Copy({ sc, s, twin, amb }: { sc: Scene; s?: Snapshot; twin: ReturnType<typeof useTwinParts>['scene']; amb: AmbientState | null }) {
  const big = heroMetric(sc.id, s, twin, amb);
  return (
    <div className={`sx-copy ${sc.side ?? 'left'}`}>
      {sc.id === 'intro' ? <div className="sx-brand">RØK1N</div> : <h1 className="sx-title">{sc.title}</h1>}
      {sc.id === 'intro' && <div className="sx-sys">{[s?.cpu?.name, s?.gpus?.[0]?.name].filter(Boolean).join('  ·  ')}</div>}
      <p className="sx-line">{sc.line}</p>
      {big && <div className="sx-big"><span className="num">{big.v}</span><small>{big.u}</small><em>{big.l}</em></div>}
    </div>
  );
}

function heroMetric(id: string, s: Snapshot | undefined, twin: ReturnType<typeof useTwinParts>['scene'], amb: AmbientState | null): { v: string; u: string; l: string } | null {
  const g = s?.gpus?.[0], c = s?.cpu;
  const fans = caseFans(s);
  const t = (v?: number, l = '') => has(v) ? { v: num(v), u: '°C', l } : null;
  switch (id) {
    case 'intro': return has(s?.health?.score) ? { v: num(s!.health!.score), u: '/100', l: 'Systemzustand' } : null;
    case 'fan': return fans[0] ? { v: num(fans[0].rpm), u: 'U/min', l: fans[0].name } : null;
    case 'fans': { const ch = fans.filter(f => !/cpu/i.test(f.name)); return ch.length ? { v: num(ch.reduce((a, f) => a + f.rpm!, 0) / ch.length), u: 'U/min', l: `Ø ${ch.length === 1 ? 'Gehäuselüfter' : `${ch.length} Gehäuselüfter`}` } : null; }
    case 'gpu': return t(g?.temp, 'Grafikkarte');
    case 'aio': { const p = pumpFan(s); return p ? { v: num(p.rpm), u: 'U/min', l: 'Pumpendrehzahl' } : t(c?.packageTemp, 'CPU-Temperatur'); }
    case 'board': { const v = twin.parts.find(p => p.id === 'vrm'); return v?.measured ? t(v.temp, 'Spannungswandler') : has(s?.memory?.load) ? { v: num(s!.memory!.load), u: '%', l: 'Arbeitsspeicher belegt' } : null; }
    case 'rad': return has(c?.power) ? { v: num(c!.power), u: 'W', l: 'CPU-Leistung, die abgeführt wird' } : null;
    case 'thermal': { const m = twin.parts.filter(p => p.measured && has(p.temp)).sort((a, b) => b.temp! - a.temp!)[0]; return m ? { v: num(m.temp, 1), u: '°C', l: `wärmstes Bauteil: ${m.label}` } : null; }
    case 'finale': return has(s?.frames?.fps) && s?.frames?.available ? { v: num(s!.frames!.fps), u: 'FPS', l: s?.frames?.processName ?? 'aktuelles Spiel' } : has(s?.power?.estimatedTotalW) ? { v: '≈' + num(s!.power!.estimatedTotalW), u: 'W', l: 'Gesamtleistung, geschätzt' } : null;
  }
  void amb; return null;
}

/** Animierte Live-Instrumente passend zur Szene – nur echte Messwerte, sonst Strich */
function Instrument({ id, s, twin, amb, side }: { id: string; s?: Snapshot; twin: ReturnType<typeof useTwinParts>['scene']; amb: AmbientState | null; side: 'left' | 'right' }) {
  const g = s?.gpus?.[0], c = s?.cpu;
  const fans = caseFans(s);
  const pump = (s?.board?.fans ?? []).find(f => /pump/i.test(`${f.kind} ${f.name}`) && has(f.rpm));
  const lim = (pid: string) => { const p = twin.parts.find(x => x.id === pid); return p ? partLimit(p)?.limit : undefined; };
  let body: ReactNode = null;
  if (id === 'gpu') body = <>
    <Arc value={g?.temp} max={lim('gpu') ?? 90} label="Temperatur" unit="°C" />
    <Bars rows={[['Auslastung', g?.load, 100, '%'], ['Leistung', g?.power, g?.powerLimit ?? 220, 'W'], ['Speicher', has(g?.memoryUsedMb) && has(g?.memoryTotalMb) ? g!.memoryUsedMb! / g!.memoryTotalMb! * 100 : undefined, 100, '%']]} />
    <Kv rows={[['Hotspot', has(g?.hotspotTemp) ? `${num(g!.hotspotTemp)} °C` : DASH], ['Takt', has(g?.coreClock) ? `${num(g!.coreClock)} MHz` : DASH]]} />
  </>;
  else if (id === 'aio') body = <>
    <Arc value={c?.packageTemp} max={lim('cpu') ?? 89} label="CPU-Temperatur" unit="°C" />
    <Cores s={s} />
    <Kv rows={[['Pumpe', pump ? `${num(pump.rpm)} U/min` : 'kein Sensor'], ['Wassertemperatur', coolant(s) ? `${num(coolant(s)!.value, 1)} °C` : 'kein Sensor'], ['CPU-Leistung', has(c?.power) ? `${num(c!.power)} W` : DASH]]} />
  </>;
  else if (id === 'fan') body = <>
    <LedRing amb={amb} slot={0} />
    <Kv rows={[['Drehzahl', fans[0] ? `${num(fans[0].rpm)} U/min` : 'kein Sensor'], ['Szene', amb ? (amb.scenes.find(x => x.id === amb.effective.scene)?.name ?? DASH) : DASH]]} />
  </>;
  else if (id === 'fans' || id === 'rad') body = <>
    <div className="sx-spins">{(id === 'rad' ? (s?.board?.fans ?? []).filter(f => has(f.rpm) && /cpu/i.test(f.name)) : (fans.some(f => !/cpu/i.test(f.name)) ? fans.filter(f => !/cpu/i.test(f.name)) : fans)).slice(0, 3).map(f => <Spinner key={f.name} rpm={f.rpm!} label={f.name} />)}</div>
    {!fans.length && <p className="dim">Keine Lüfter mit Drehzahlsensor erkannt.</p>}
    {id === 'rad' && <Kv rows={[['CPU-Leistung', has(c?.power) ? `${num(c!.power)} W` : DASH], ['CPU-Temperatur', has(c?.packageTemp) ? `${num(c!.packageTemp)} °C` : DASH]]} />}
  </>;
  else if (id === 'board') {
    const p = (pid: string) => twin.parts.find(x => x.id === pid);
    body = <>
      <Bars rows={[['Arbeitsspeicher', s?.memory?.load, 100, '%']]} />
      <Kv rows={[['Spannungswandler', p('vrm')?.measured && has(p('vrm')!.temp) ? `${num(p('vrm')!.temp, 1)} °C` : 'kein Sensor'], ['Chipsatz', p('chipset')?.measured && has(p('chipset')!.temp) ? `${num(p('chipset')!.temp, 1)} °C` : 'kein Sensor'],
        ['RAM', has(s?.memory?.usedMb) && has(s?.memory?.totalMb) ? `${num(s!.memory!.usedMb! / 1024, 1)} / ${num(s!.memory!.totalMb! / 1024, 0)} GB` : DASH]]} />
    </>;
  }
  else if (id === 'intro' || id === 'finale') body = <Kv big rows={[['CPU', has(c?.packageTemp) ? `${num(c!.packageTemp)} °C · ${num(c?.load)} %` : DASH], ['GPU', has(g?.temp) ? `${num(g!.temp)} °C · ${num(g?.load)} %` : DASH],
    ['Leistung', has(s?.power?.estimatedTotalW) ? `≈${num(s!.power!.estimatedTotalW)} W` : DASH]]} />;
  if (!body) return null;
  return <div className={`sx-inst ${side}`}>{body}</div>;
}

function Arc({ value, max, label, unit }: { value?: number; max: number; label: string; unit: string }) {
  const r = 70, c = Math.PI * 1.5 * r, v = has(value) ? Math.max(0, Math.min(1, value! / max)) : 0;
  const col = v > 0.92 ? 'var(--hot)' : v > 0.8 ? '#ffb840' : 'var(--a1)';
  return (
    <svg className="sx-arc" viewBox="0 0 180 160" role="img" aria-label={`${label}: ${has(value) ? `${num(value)} ${unit}` : 'kein Messwert'}`}>
      <path d="M 40.5 139.5 A 70 70 0 1 1 139.5 139.5" className="bg" />
      <path d="M 40.5 139.5 A 70 70 0 1 1 139.5 139.5" className="fg" style={{ strokeDasharray: `${c * v} ${c}`, stroke: col }} />
      <text x="90" y="96" textAnchor="middle" className="v">{has(value) ? num(value) : DASH}<tspan className="u">{unit}</tspan></text>
      <text x="90" y="118" textAnchor="middle" className="l">{label}</text>
      <text x="90" y="132" textAnchor="middle" className="l">Grenze {max} {unit}</text>
    </svg>
  );
}
function Bars({ rows }: { rows: [string, number | undefined, number, string][] }) {
  return <div className="sx-bars2">{rows.map(([l, v, m, u]) => <div key={l}><span>{l}</span><i><b style={{ width: `${has(v) ? Math.max(0, Math.min(100, v! / m * 100)) : 0}%` }} /></i><em className="num">{has(v) ? `${num(v)} ${u}` : DASH}</em></div>)}</div>;
}
function Kv({ rows, big }: { rows: [string, string][]; big?: boolean }) {
  return <dl className={`sx-kv ${big ? 'big' : ''}`}>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl>;
}
function Cores({ s }: { s?: Snapshot }) {
  const cores = s?.cpu?.cores ?? [];
  if (!cores.length) return null;
  return <div className="sx-cores" aria-label="Last je Kern">{cores.slice(0, 16).map(k => <i key={k.index} title={`Kern ${k.index}`} style={{ height: `${has(k.load) ? Math.max(3, k.load!) : 3}%` }} />)}</div>;
}
/** Drehzahlanzeige: Ring dreht proportional zur gemessenen Drehzahl (stark verlangsamt dargestellt) */
function Spinner({ rpm, label }: { rpm: number; label: string }) {
  const period = Math.max(0.6, 2400 / Math.max(1, rpm));      // 1000 U/min ≈ 2,4 s pro Umdrehung
  return (
    <div className="sx-spin">
      <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" className="bg" /><g style={{ animationDuration: `${period}s` }}><circle cx="50" cy="50" r="42" className="fg" /></g></svg>
      <div><b className="num">{num(rpm)}</b><small>U/min</small><span>{label}</span></div>
    </div>
  );
}

/** Live-LED-Farben eines Lüfters (24 Segmente), so wie die Geräte sie gerade ausgeben – nur gelesen */
function LedRing({ amb, slot }: { amb: AmbientState | null; slot: number }) {
  const manFans = useManFans('./photo/case-v1/cinematic/');
  const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick(v => v + 1), 120); return () => clearInterval(t); }, []);
  const sl = amb ? fanSlots(amb, manFans)[slot] : null; const seg = sl ? segmentColors(sl, ambient.frame?.colors?.[sl.dev.id], 24) : null;
  if (!seg) return <p className="dim">Diesem Lüfter ist keine steuerbare LED-Zone zugeordnet.</p>;
  return (
    <svg className="sx-ledring" viewBox="0 0 120 120" role="img" aria-label="Aktuelle LED-Farben des Lüfters">
      {seg.map((c, k) => { const a0 = (k / 24) * Math.PI * 2 - Math.PI / 2, a1 = ((k + 0.82) / 24) * Math.PI * 2 - Math.PI / 2;
        const p = (a: number, r: number) => `${60 + Math.cos(a) * r} ${60 + Math.sin(a) * r}`;
        return <path key={k} d={`M${p(a0, 52)} A52 52 0 0 1 ${p(a1, 52)} L${p(a1, 42)} A42 42 0 0 0 ${p(a0, 42)} Z`} fill={`rgb(${c.join(',')})`} style={{ filter: `drop-shadow(0 0 3px rgb(${c.join(',')}))` }} />; })}
      <text x="60" y="58" textAnchor="middle" className="l">LED live</text><text x="60" y="72" textAnchor="middle" className="l">24 Segmente</text>
    </svg>
  );
}

/** Gehäuselüfter mit gemessener Drehzahl: Gehäuseanschlüsse zuerst, Pumpe ausgenommen */
function caseFans(s?: Snapshot) {
  return (s?.board?.fans ?? []).filter(f => has(f.rpm) && f.rpm! > 0 && !/pump/i.test(`${f.kind} ${f.name}`)).sort((a, b) => Number(/cpu/i.test(a.name)) - Number(/cpu/i.test(b.name)));
}

/** Schlussbild: Arbeitsplatz mit Live-Dashboard auf dem Monitor (wie in Ambient Studio, nur Darstellung) */
function DeskFinale({ amb, camera, pkg }: { amb: AmbientState | null; camera: Parameters<typeof TwinPhoto>[0]['camera']; pkg: string }) {
  const canvas = useMemo(() => { const c = document.createElement('canvas'); c.width = 2048; c.height = 576; return c; }, []);
  const [ver, setVer] = useState(0); const ref = useMemo(() => ({ amb }), []); ref.amb = amb;
  useEffect(() => { const draw = () => { if (ref.amb) { drawScreen(canvas, ref.amb, 'command'); setVer(v => v + 1); } }; draw(); const t = setInterval(draw, 1000); return () => clearInterval(t); }, [canvas, ref]);
  return <TwinPhoto st={amb ?? EMPTY} pkg={pkg} label="Showcase: dein Arbeitsplatz" camera={camera} platform={{ rx: 0.54, ry: 0.16, dy: 0.3, t: 0.012 }} screen={amb ? { canvas, version: ver, gain: 1.0 } : null} />;
}

function pumpFan(s?: Snapshot) { return (s?.board?.fans ?? []).find(f => /pump/i.test(`${f.kind} ${f.name}`) && has(f.rpm) && f.rpm! > 0); }
/** Kühlmitteltemperatur nur, wenn ein entsprechender Sensor gemeldet wird (z. B. Temperaturfühler-Anschluss, AIO mit USB) */
function coolant(s?: Snapshot) { return (s?.board?.temps ?? []).find(t => has(t.value) && !t.flag && /coolant|liquid|water|wasser|k(ü|ue)hlmittel/i.test(t.name)); }
