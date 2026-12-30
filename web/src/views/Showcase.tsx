// CINEMATIC SHOWCASE 2 – interaktiver Werbefilm mit echten Live-Daten. Vorgerenderte Perspektiven desselben Zwillings
// (Gesamtansicht, 32:9-Nahaufnahmen), langsame Kamerafahrten und Lichtstimmungen im Bild, Überblendungen zwischen Szenen.
// Keine vorgetäuschte 3D-Drehung, keine erfundenen Werte. Der Showcase verändert keine Geräte: er liest nur.
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
const Case3D = lazy(() => import('./ambient/Case3D'));
import { useSnapshot } from '../lib/store';
import { ambient, useAmbient, useFramePolling, type AmbientState } from '../lib/ambient';
import { fanSlots, segmentColors } from '../lib/twin';
import { useManFans } from '../lib/twinActive';
import { navigate } from '../lib/router';
import { has, num, DASH } from '../lib/format';
import { TwinPhoto } from './ambient/TwinPhoto';
import { drawScreen } from './ambient/DeviceViews';
import { TwinVision, partLimit, type TProfile } from './TwinVision';
import { useTwinParts } from './Thermal';
import { useTwinPkg } from '../lib/twinActive';
import { ExplodedView, useXAvail, type XStyle } from './ambient/ExplodedView';
import { makeXTele } from '../lib/explodeTele';
import type { Snapshot } from '../lib/types';
import { showcaseSound } from '../lib/showcaseSound';
import { api } from '../lib/api';
import { TwinFpsContext } from '../lib/twinPerf';
import { stripLedCounts } from '../lib/strips';
import { decodeFrame } from './ambient/SceneShots';

type Cam = { from: number[]; to: number[]; cover?: boolean; studio?: number[]; led?: number[]; lightDur?: number };
type Asset = 'hero' | 'detail' | 'vision' | 'desk' | 'reveal' | 'sig' | 'explode';
type VisionCfg = { mode: 'hw' | 'temp'; profile: TProfile; airflow?: boolean; labels?: boolean; focus?: string };
interface Scene { id: string; title: string; line: string; asset: Asset; pkg?: string; cam: Cam; weight?: number; side?: 'left' | 'right'; zone?: 'top' | 'bottom'; act: string; vision?: VisionCfg; reveal?: boolean; sig?: string; x?: { style: XStyle; play: 'disassemble' | 'assemble' | 'hold' } }
export type Style = 'hardware' | 'holo' | 'ambient' | 'combined';
export const STYLE_LABEL: Record<Style, string> = { hardware: 'Hardware Experience', holo: 'Holographic Intelligence', ambient: 'Ambient Experience', combined: 'Kombiniert' };

const SC = './photo/showcase/';
const PUSH = (z0: number, z1: number, x = 0.5, y = 0.5, studio?: number[]): Cam => ({ from: [z0, x, y], to: [z1, x, y], studio });
const DESK_WIDE: Cam = { from: [1.0, 0.455, 0.65], to: [1.035, 0.455, 0.64] };   // Mitte des Arbeitsplatzes (nicht des Bildes)       // ganzer Arbeitsplatz, nur ganz sanfte Fahrt
// Szenen-Pool des Cinematic Director. Alle Bilder stammen aus denselben gerenderten Zwillingen (Gehäuse, Nahaufnahmen, Arbeitsplatz);
// Kamerafahrten sind Ausschnitte daraus, keine neue Geometrie. Signature-Szenen werden nur virtuell berechnet – die Geräte bleiben unverändert.
const POOL: Scene[] = [
  { id: 'intro', act: 'Enthüllung', title: 'RØK1N', line: 'Dein System. Live.', asset: 'hero', pkg: SC + 'hero/', side: 'left', reveal: true, weight: 1.3,
    cam: { from: [0.86, 0.36, 0.5], to: [0.98, 0.39, 0.5], studio: [0.45, 1.15], led: [0, 1], lightDur: 5200 } },
  { id: 'case-real', act: 'Hardware', title: 'Gehäuse', line: 'Panorama-Glas, Infinity-Lüfter, 240-mm-Radiator – so, wie es gerade leuchtet.', asset: 'vision', side: 'left',
    vision: { mode: 'hw', profile: 'precision' }, cam: PUSH(0.94, 1.06, 0.5, 0.5, [0.95, 1.15]) },
  { id: 'fan', act: 'Hardware', title: 'Licht in Bewegung', line: 'Infinity-Lüfter mit den Farben, die deine Geräte gerade ausgeben.', asset: 'detail', pkg: SC + 'fan_macro/', side: 'left',
    cam: { from: [1.08, 0.6, 0.5], to: [1.0, 0.47, 0.5], cover: true, studio: [0.7, 0.9] } },
  { id: 'gpu', act: 'Hardware', title: 'Grafikkarte', line: 'Kühlfinnen, Heatpipes, feste Lichtkante – und die Last in Echtzeit.', asset: 'detail', pkg: SC + 'gpu/', side: 'right',
    cam: { from: [1.0, 0.42, 0.5], to: [1.18, 0.37, 0.48], cover: true, studio: [1.0, 0.85] } },
  { id: 'aio', act: 'Hardware', title: 'Wasserkühlung', line: 'Pumpenkopf, Drehanschlüsse, geflochtene Schläuche.', asset: 'detail', pkg: SC + 'aio/', side: 'right',
    cam: { from: [1.45, 0.74, 0.48], to: [1.58, 0.77, 0.5], cover: true, studio: [0.95, 1.15] } },
  { id: 'board', act: 'Hardware', title: 'Mainboard', line: 'Arbeitsspeicher, Leiterbahnen, 24-Pin-Anschluss.', asset: 'detail', pkg: SC + 'board/', side: 'left',
    cam: { from: [1.0, 0.62, 0.5], to: [1.14, 0.7, 0.5], cover: true, studio: [1.0, 1.15] } },
  { id: 'fans', act: 'Luft & Wärme', title: 'Frischluft', line: 'Zwei Ansauglüfter, Leuchtleisten in Lüfterfarbe.', asset: 'detail', pkg: SC + 'fans/', side: 'left',
    cam: { from: [1.0, 0.6, 0.5], to: [1.12, 0.7, 0.5], cover: true, studio: [0.9, 0.8] } },
  { id: 'rad', act: 'Luft & Wärme', title: 'Abluft', line: 'Radiator mit zwei Lüftern – die Wärme verlässt das Gehäuse nach oben.', asset: 'detail', pkg: SC + 'rad/', side: 'left',
    cam: { from: [1.0, 0.5, 0.5], to: [1.16, 0.55, 0.46], cover: true, studio: [0.8, 0.95] } },
  { id: 'disassembly', act: 'Hardware', title: 'Zerlegt', line: 'Glas, Lüfter, Radiator, Grafikkarte, Speicher, Pumpe und Mainboard – Schritt für Schritt aus demselben Modell.', asset: 'explode', side: 'left', weight: 1.8,
    x: { style: 'cinematic', play: 'disassemble' }, cam: PUSH(1, 1) },
  { id: 'holo-explode', act: 'Diagnose', title: 'Holographic Explosion', line: 'Transparente Ebenen, Konturen und die Messwerte je Bauteil – nur, was ein Sensor misst.', asset: 'explode', side: 'right', weight: 1.4,
    x: { style: 'holo', play: 'hold' }, cam: PUSH(1, 1) },
  { id: 'blueprint-explode', act: 'Diagnose', title: 'Engineering Blueprint', line: 'Montagepositionen und Bauteilmaße – der Zusammenbau in der richtigen Reihenfolge.', asset: 'explode', side: 'left', weight: 1.6,
    x: { style: 'blueprint', play: 'assemble' }, cam: PUSH(1, 1) },
  { id: 'reveal', act: 'Holographic Reveal', title: 'Holographic Reveal', line: 'Eine Scan-Ebene legt die Diagnose frei – Live-Telemetrie direkt an den Bauteilen. Danach wieder reale Hardware.', asset: 'reveal', side: 'left', weight: 2.8,
    vision: { mode: 'temp', profile: 'holo', labels: true }, cam: PUSH(0.96, 1.05, 0.5, 0.5, [1.0, 1.1]) },
  { id: 'holo-hud', act: 'Diagnose', title: 'Holographic Diagnostics', line: 'Die wichtigsten Werte im Blick, Konturen in der gemessenen Farbe.', asset: 'vision', side: 'left',
    vision: { mode: 'temp', profile: 'holo', labels: true }, cam: PUSH(1.0, 1.06) },
  { id: 'focus-cpu', act: 'Diagnose', title: 'Im Fokus: CPU', line: 'Kamera auf das Bauteil, alles andere tritt zurück – mit Live-Instrument.', asset: 'vision', side: 'left',
    vision: { mode: 'temp', profile: 'holo', focus: 'cpu' }, cam: PUSH(1, 1) },
  { id: 'focus-gpu', act: 'Diagnose', title: 'Im Fokus: Grafikkarte', line: 'Temperatur, Auslastung, Leistung und Lüfter – soweit gemessen.', asset: 'vision', side: 'right',
    vision: { mode: 'temp', profile: 'holo', focus: 'gpu' }, cam: PUSH(1, 1) },
  { id: 'airflow', act: 'Luft & Wärme', title: 'Luftstrom', line: 'Richtung aus deiner Lüfterkonfiguration, Tempo aus den gemessenen Drehzahlen – schematisch.', asset: 'vision', side: 'left',
    vision: { mode: 'temp', profile: 'holo', airflow: true }, cam: PUSH(1.0, 1.05) },
  { id: 'thermal', act: 'Diagnose', title: 'Thermal Vision', line: 'Gefärbt wird nur, was ein echter Sensor misst.', asset: 'vision', side: 'left', vision: { mode: 'temp', profile: 'cinematic', labels: true }, cam: PUSH(1.0, 1.05) },
  { id: 'blueprint', act: 'Diagnose', title: 'Bauplan', line: 'Technische Zeichnung aus dem Modell, Konturen im Zustand der Messwerte.', asset: 'vision', side: 'right', vision: { mode: 'temp', profile: 'blueprint' }, cam: PUSH(1.0, 1.05) },
  { id: 'desk-wide', act: 'Arbeitsplatz', title: 'Dein Arbeitsplatz', line: 'Odyssey G9, Tastatur, Mauspad und Gehäuse – vollständig, mit echten Farben.', asset: 'desk', side: 'left', zone: 'top', weight: 1.2,
    cam: { ...DESK_WIDE, studio: [0.8, 1.0] } },
  ...(['sig-rokin', 'sig-aurora', 'sig-tokyo', 'sig-founder', 'sig-nebula'] as const).map((id, k): Scene => ({
    id, act: 'Signature', title: '', line: '', asset: 'sig', sig: id, side: k % 2 ? 'right' : 'left', zone: 'top', weight: 1.2,
    cam: { from: [1.0, 0.455, 0.65], to: [1.05, k % 2 ? 0.43 : 0.48, 0.63], studio: [0.42, 0.38], led: [1.0, 1.15] } })),
  { id: 'wall', act: 'Ambient', title: 'Ambient Backlight', line: 'Zwei Leisten hinter dem Monitor tauchen die Wand in Licht.', asset: 'sig', sig: 'sig-ocean', side: 'left', zone: 'top',
    cam: { from: [1.3, 0.36, 0.42], to: [1.42, 0.38, 0.40], studio: [0.3, 0.32], led: [1.05, 1.2] } },
  { id: 'keyboard', act: 'Arbeitsplatz', title: 'Tastatur', line: 'Jede Taste in der Farbe, die sie gerade leuchtet.', asset: 'desk', side: 'right', zone: 'top',
    cam: { from: [2.5, 0.36, 0.86], to: [2.75, 0.40, 0.86], studio: [0.75, 0.9] } },
  { id: 'mousepad', act: 'Arbeitsplatz', title: 'Mauspad', line: 'Leuchtkante des Mauspads, live gespiegelt.', asset: 'desk', side: 'left', zone: 'top',
    cam: { from: [2.1, 0.56, 0.86], to: [2.3, 0.60, 0.87], studio: [0.7, 0.85] } },
  { id: 'monitor', act: 'Arbeitsplatz', title: '49 Zoll', line: 'Auf dem Bildschirm: das RØK1N-Dashboard mit deinen Werten.', asset: 'desk', side: 'right', zone: 'top',
    cam: { from: [1.3, 0.35, 0.56], to: [1.42, 0.37, 0.55], studio: [0.6, 0.75] } },
  { id: 'case', act: 'Arbeitsplatz', title: 'Gehäuse am Platz', line: 'Das Herz des Setups – mit echten Lüfterfarben.', asset: 'desk', side: 'left', zone: 'top',
    cam: { from: [1.9, 0.72, 0.52], to: [2.1, 0.69, 0.48], studio: [0.75, 0.95] } },
  { id: 'finale', act: 'Finale', title: 'Dein Setup', line: 'Monitor, Tastatur, Mauspad und Gehäuse – mit echten Farben und Messwerten.', asset: 'desk', side: 'left', zone: 'top', weight: 1.6,
    cam: { from: [1.7, 0.70, 0.28], to: [1.0, 0.455, 0.65], studio: [0.45, 1.0], led: [0.6, 1] } },
];
const BY_ID = new Map(POOL.map(x => [x.id, x]));
export const STYLES: Record<Style, string[]> = {
  hardware: ['intro', 'case-real', 'fan', 'gpu', 'aio', 'board', 'disassembly', 'fans', 'rad', 'case', 'desk-wide', 'finale'],
  holo: ['case-real', 'reveal', 'holo-hud', 'focus-cpu', 'focus-gpu', 'holo-explode', 'airflow', 'thermal', 'blueprint', 'blueprint-explode', 'case-real'],
  ambient: ['desk-wide', 'sig-rokin', 'wall', 'sig-aurora', 'keyboard', 'sig-tokyo', 'mousepad', 'sig-founder', 'monitor', 'sig-nebula', 'finale'],
  combined: ['intro', 'fan', 'gpu', 'aio', 'disassembly', 'reveal', 'focus-cpu', 'airflow', 'desk-wide', 'sig-aurora', 'wall', 'keyboard', 'sig-tokyo', 'rad', 'blueprint', 'sig-founder', 'finale'],
};
const SCENES = POOL;
export const SHOWCASE_SCENES = SCENES.map(x => x.id);

type Fmt = 'auto' | '16:9' | '21:9' | '32:9';
const FMT_RATIO: Record<Exclude<Fmt, 'auto'>, number> = { '16:9': 16 / 9, '21:9': 64 / 27, '32:9': 32 / 9 };
interface Prefs { secs: number; loop: boolean; sound: boolean; fmt: Fmt; style: Style; oled: boolean; fps: number; rt: boolean }
const PKEY = 'rok1n.showcase';
const RT_SHOT: Record<string, number> = { intro: 0, fan: 1, aio: 2, gpu: 3, board: 4, rad: 5, fans: 6 };
const loadPrefs = (): Prefs => { try { return { secs: 8, loop: false, sound: false, fmt: 'auto', style: 'combined', oled: true, fps: 60, rt: true, ...JSON.parse(localStorage.getItem(PKEY) ?? '{}') }; } catch { return { secs: 8, loop: false, sound: false, fmt: 'auto', style: 'combined', oled: true, fps: 60, rt: true }; } };

export function ShowcaseView() {
  const s = useSnapshot(); const amb = useAmbient(); useEffect(() => { if (!ambient.state) void ambient.reload(); }, []);
  useFramePolling(true);      // nur lesen: aktuelle LED-Farben für die Darstellung
  const { scene: twin } = useTwinParts();
  const deskPkg = useTwinPkg('desk').pkg; const active = useTwinPkg('cinematic');
  // Nahaufnahmen gibt es für das Standardmodell; bei einer anderen Variante entfallen sie (keine fremden Bilder zeigen)
  const isDefault = !active.active || active.active === 'default';
  const [prefs, setPrefs] = useState<Prefs>(() => { const p = loadPrefs(); const q = new URLSearchParams(location.search).get('style') as Style | null; return q && q in STYLE_LABEL ? { ...p, style: q } : p; });
  const scenes = useMemo(() => STYLES[prefs.style].map((id, k) => ({ ...BY_ID.get(id)!, key: `${id}-${k}` })).filter(x => x.asset !== 'detail' || isDefault), [isDefault, prefs.style]);
  const [present, setPresent] = useState(false);
  const setP = (p: Partial<Prefs>) => setPrefs(o => { const n = { ...o, ...p }; try { localStorage.setItem(PKEY, JSON.stringify(n)); } catch { /* egal */ } return n; });
  const [i, setI] = useState(0); const [paused, setPaused] = useState(false); const [ended, setEnded] = useState(false);
  const [ui, setUi] = useState(true); const [panel, setPanel] = useState(false);
  const scene = scenes[Math.min(i, scenes.length - 1)];
  // Echtzeit-3D: Gehäuseszenen als echte Kamerafahrten im 3D-Modell (Index in die Fahrt-Perspektiven), übrige Szenen als Bilder
  const rtOn = prefs.rt && isDefault;
  const dur = Math.round(prefs.secs * 1000 * (scene.weight ?? 1));
  const go = (n: number) => { setEnded(false); setI(((n % scenes.length) + scenes.length) % scenes.length); };
  useEffect(() => { setI(0); setEnded(false); }, [prefs.style]);
  // Präsentationsmodus: endlos, Vollbild, Bildschirm bleibt an (Wake Lock, falls verfügbar)
  useEffect(() => {
    if (!present) return; let lock: { release: () => Promise<void> } | null = null; let alive = true;
    const req = () => (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen').then(l => { if (alive) lock = l; else void l.release(); }).catch(() => undefined);
    void req(); const vis = () => { if (document.visibilityState === 'visible') void req(); }; document.addEventListener('visibilitychange', vis);
    return () => { alive = false; document.removeEventListener('visibilitychange', vis); void lock?.release().catch(() => undefined); };
  }, [present]);
  const startPresentation = () => { setP({ loop: true }); setPresent(true); setPaused(false); setPanel(false); go(0); const el = document.documentElement; if (!document.fullscreenElement) void el.requestFullscreen?.().catch(() => undefined); };
  // OLED-Schonung: Texte und Instrumente wandern je Szene um wenige Pixel
  const shift = prefs.oled ? [((i * 37) % 13) - 6, ((i * 23) % 11) - 5] : [0, 0];
  useEffect(() => {
    if (paused || ended) return;
    const t = setTimeout(() => { if (i + 1 >= scenes.length && !prefs.loop && !present) setEnded(true); else go(i + 1); }, dur);
    return () => clearTimeout(t);
  }, [i, paused, ended, dur, prefs.loop, scenes.length, present]);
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
    <div className={`showcase2 ${ui || panel || paused ? 'ui' : ''}`} data-scene={scene.id} data-fmt={prefs.fmt} data-style={prefs.style} style={{ ['--sx-shift' as string]: `${shift[0]}px ${shift[1]}px` }}>
      <div className="sx-frame" style={prefs.fmt === 'auto' ? undefined : { aspectRatio: String(FMT_RATIO[prefs.fmt]), ['--r' as string]: String(FMT_RATIO[prefs.fmt]) }}>
      <TwinFpsContext.Provider value={prefs.fps < 60 ? prefs.fps : undefined}><div className="sx-stage">
        {rtOn && amb && <div className={`sx-rt${RT_SHOT[scene.id] ? ' on' : ''}`}><Suspense fallback={null}><Case3D st={amb} label="Echtzeit-3D-Kamerafahrt durch deinen PC mit den echten LED-Farben" variant="ambient" tour={RT_SHOT[scene.id] ?? 0} onFallback={() => setP({ rt: false })} /></Suspense></div>}
        {scenes.map((sc, k) => rtOn && RT_SHOT[sc.id] != null ? null : <Layer key={sc.key} on={k === i} next={k === (i + 1) % scenes.length} asset={sc.asset}>{(on: boolean) => <SceneVisual sc={sc} on={on} amb={amb} dur={dur} twin={twin} deskPkg={deskPkg} heroPkg={isDefault ? undefined : active.pkg} />}</Layer>)}
        <div className="sx-vignette" />
        <div className="sx-sweep" key={'sw' + scene.key} />
        <div className="sx-bars" />
      </div></TwinFpsContext.Provider>
      <Copy key={scene.key} sc={scene} s={s} twin={twin} amb={amb} />
      <Instrument key={'i' + scene.key} id={scene.id} s={s} twin={twin} amb={amb} side={scene.side === 'right' ? 'left' : 'right'} />
      <div className="sx-act" key={'a' + scene.act}><span>{scene.act}</span><b className="num">{String(i + 1).padStart(2, '0')} / {scenes.length}</b></div>
      {ended && <div className="sx-end"><button className="btn primary" onClick={() => go(0)}>Noch einmal</button><button className="btn ghost" onClick={exit}>Beenden</button></div>}
      </div>
      <div className="sx-progress" aria-hidden="true"><i key={i + String(paused) + String(dur)} style={{ animationDuration: `${dur}ms`, animationPlayState: paused || ended ? 'paused' : 'running' }} /></div>
      <div className="sx-ctl" role="toolbar" aria-label="Showcase-Steuerung">
        <button className="sx-b" onClick={() => go(i - 1)} aria-label="Vorherige Szene">‹</button>
        <button className="sx-b" onClick={() => setPaused(p => !p)}>{paused ? 'Abspielen' : 'Pause'}</button>
        <button className="sx-b" onClick={() => go(i + 1)} aria-label="Nächste Szene">›</button>
        <div className="sx-dots" role="tablist" aria-label="Szenen">{scenes.map((sc, k) => <button key={sc.key} role="tab" aria-selected={k === i} aria-label={sc.title || sigName(amb, sc.sig)} className={k === i ? 'on' : ''} onClick={() => go(k)} />)}</div>
        <select className="sx-b sx-style" value={prefs.style} onChange={e => setP({ style: e.target.value as Style })} aria-label="Präsentationsstil">{(Object.keys(STYLE_LABEL) as Style[]).map(k => <option key={k} value={k}>{STYLE_LABEL[k]}</option>)}</select>
        <button className="sx-b" onClick={() => setPanel(p => !p)} aria-expanded={panel}>Einstellungen</button>
        <button className="sx-b" onClick={toggleFs}>Vollbild</button>
        <button className="sx-b" onClick={exit}>Beenden</button>
        {panel && <div className="sx-panel" role="dialog" aria-label="Showcase-Einstellungen">
          <label>Szenendauer <input type="range" min={5} max={20} step={1} value={prefs.secs} onChange={e => setP({ secs: +e.target.value })} aria-label="Szenendauer in Sekunden" /><b className="num">{prefs.secs} s</b></label>
          <label>Format <select className="input" value={prefs.fmt} onChange={e => setP({ fmt: e.target.value as Fmt })} aria-label="Bildformat">
            <option value="auto">Bildschirm füllen</option><option value="16:9">16:9</option><option value="21:9">21:9</option><option value="32:9">32:9 (Super-Ultrawide)</option></select></label>
          <label className="chk"><input type="checkbox" checked={prefs.loop} onChange={e => setP({ loop: e.target.checked })} /> Endlos wiederholen</label>
          <label>Bildrate <select className="input" value={prefs.fps} onChange={e => setP({ fps: +e.target.value })} aria-label="Bildrate"><option value={60}>Flüssig (bis 60 Bilder/s)</option><option value={30}>Sparsam (30 Bilder/s)</option></select></label>
          <label className="chk"><input type="checkbox" checked={prefs.rt} onChange={e => setP({ rt: e.target.checked })} /> Echtzeit-3D-Kamerafahrten (sonst gerenderte Bilder)</label>
          <label className="chk"><input type="checkbox" checked={prefs.oled} onChange={e => setP({ oled: e.target.checked })} /> OLED-Schonung (Texte wandern leicht)</label>
          <button className="btn primary" onClick={startPresentation}>Präsentationsmodus starten</button>
          <label className="chk"><input type="checkbox" checked={prefs.sound} onChange={e => setP({ sound: e.target.checked })} /> Sounddesign (leise, synthetisch)</label>
          <p className="dim small">Nur Darstellung: der Showcase verändert keine Beleuchtung deiner Geräte – auch die Signature-Szenen werden nur virtuell berechnet. Präsentationsmodus: endlos im Vollbild, der Bildschirm bleibt an. Tasten: Leertaste Pause, Pfeile Szene, F Vollbild, Esc Beenden.</p>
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

/** Explosion im Showcase: derselbe Zwilling, Ablauf startet mit dem Einblenden der Szene. Ohne interaktive Explosion → Gehäuse. */
function ShowExplode({ sc, on, amb, dur, twin }: { sc: Scene; on: boolean; amb: AmbientState | null; dur: number; twin: ReturnType<typeof useTwinParts>['scene'] }) {
  const { pkg } = useTwinPkg('explode'); const x = useXAvail(pkg); const tele = useMemo(() => makeXTele(twin), [twin]);
  const [key, setKey] = useState(0); useEffect(() => { if (on) setKey(performance.now()); }, [on]);
  if (x === false) return <TwinVision parts={twin.parts} fans={twin.twinFans} mode="hw" labels={false} selected={null} onSelect={() => undefined} view="cinematic" airflow={false} profile="precision" />;
  if (!x) return null;
  const k = sc.x!; const play = k.play === 'hold' || !key ? null : { kind: k.play, key, dur: Math.max(3000, dur * 0.72) };
  return <ExplodedView pkg={pkg} st={amb ?? EMPTY} label={`Showcase: ${sc.title}`} style={k.style} bare tele={tele} play={play} initial={k.play === 'assemble' ? 1 : k.play === 'hold' ? 0.85 : 0} />;
}

function SceneVisual({ sc, on, amb, dur, twin, deskPkg, heroPkg }: { sc: Scene & { key?: string }; on: boolean; amb: AmbientState | null; dur: number; twin: ReturnType<typeof useTwinParts>['scene']; deskPkg: string; heroPkg?: string }) {
  const [start] = useState(() => performance.now());
  const camera = { key: `${sc.id}-${start}`, dur: dur + 1600, ...sc.cam };
  const reveal = useReveal(!!sc.reveal && on, 4200);
  const morph = useMorph(sc.asset === 'reveal' && on, dur);
  if (sc.asset === 'vision' || sc.asset === 'reveal') { const v = sc.vision!;
    return <TwinVision parts={twin.parts} fans={twin.twinFans} mode={v.mode} labels={!!v.labels} selected={on ? v.focus ?? null : null} onSelect={() => undefined} view="cinematic" airflow={!!v.airflow && twin.hasCaseFans} profile={v.profile} opacity={0.7}
      morph={sc.asset === 'reveal' ? morph ?? 0 : null} camera={on && !v.focus ? camera : null} studio={sc.cam.studio ? sc.cam.studio[1] : undefined} />; }
  if (sc.asset === 'explode') return <ShowExplode sc={sc} on={on} amb={amb} dur={dur} twin={twin} />;
  if (sc.asset === 'sig') return <SigDesk id={sc.sig!} on={on} amb={amb} camera={on ? camera : null} pkg={deskPkg} />;
  if (sc.asset === 'desk') return <DeskFinale amb={amb} camera={on ? camera : null} pkg={deskPkg} />;
  const pkg = sc.asset === 'hero' && heroPkg ? heroPkg : sc.pkg!;
  return <TwinPhoto st={amb ?? EMPTY} pkg={pkg} label={`Showcase: ${sc.title}`} camera={on ? camera : null} compact={sc.asset === 'detail'}
    vision={reveal != null ? { tint: false, rgb: true, parts: {}, reveal } : null} />;
}

/** Holographic Reveal im Gehäuse: real → Scan-Ebene wandert, Diagnose erscheint → halten → Ebene läuft zurück → real */
export function morphAt(k: number): number {
  const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
  if (k < 0.1) return 0; if (k < 0.48) return ease((k - 0.1) / 0.38); if (k < 0.72) return 1; if (k < 0.94) return 1 - ease((k - 0.72) / 0.22); return 0;
}
function useMorph(active: boolean, dur: number) {
  const [v, setV] = useState<number | null>(null);
  useEffect(() => {
    if (!active) { setV(null); return; }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setV(1); return; }
    let raf = 0, last = 0; const t0 = performance.now();
    const step = (now: number) => { if (now - last > 33) { last = now; setV(morphAt((now - t0) / dur)); } raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [active, dur]);
  return v;
}

/** Name einer Signature-Szene aus dem Katalog */
function sigName(amb: AmbientState | null, id?: string) { return (id && amb?.scenes.find(x => x.id === id)?.name) || 'Signature'; }

/** Signature-Szene am Arbeitsplatz: Farben werden vom Dienst nur berechnet (Vorschau), nie an die Geräte gesendet */
function SigDesk({ id, on, amb, camera, pkg }: { id: string; on: boolean; amb: AmbientState | null; camera: Parameters<typeof TwinPhoto>[0]['camera']; pkg: string }) {
  const [frame, setFrame] = useState<Record<string, Uint8Array> | null>(null);
  useEffect(() => {
    if (!on) return; let alive = true; const timers: number[] = []; let t0 = 0;
    const batch = async () => {
      const ts = Array.from({ length: 8 }, (_, k) => +(t0 + k * 0.125).toFixed(3)); t0 += 1;   // der Dienst rechnet höchstens 8 Bilder je Anfrage
      try { const r = await api.post<{ frames: Record<string, string>[] }>('/api/ambient/sceneframe', { id, t: ts });
        r.frames.forEach((f, k) => timers.push(window.setTimeout(() => alive && setFrame(decodeFrame(f)), k * 125))); } catch { /* nächster Versuch */ }
    };
    void batch(); const iv = window.setInterval(() => void batch(), 1000);
    return () => { alive = false; clearInterval(iv); timers.forEach(clearTimeout); };
  }, [on, id]);
  const canvas = useMemo(() => { const c = document.createElement('canvas'); c.width = 2048; c.height = 576; return c; }, []);
  const [ver, setVer] = useState(0); const ref = useMemo(() => ({ amb }), []); ref.amb = amb;
  useEffect(() => { const draw = () => { if (ref.amb) { drawScreen(canvas, ref.amb, 'command'); setVer(v => v + 1); } }; draw(); const t = setInterval(draw, 1000); return () => clearInterval(t); }, [canvas, ref]);
  return <TwinPhoto st={amb ?? EMPTY} pkg={pkg} label={`Showcase: ${sigName(amb, id)}`} camera={camera} fill frame={frame ?? undefined} ledGain={1.1} screen={amb ? { canvas, version: ver, gain: 0.55 } : null} />;
}

/** Holographic Reveal: Fortschritt 0…1 nach dem Einblenden (bei „Bewegung reduzieren“ sofort fertig) */
function useReveal(active: boolean, ms: number) {
  const [v, setV] = useState<number | null>(null);
  useEffect(() => {
    if (!active) { setV(null); return; }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setV(null); return; }
    let raf = 0; const t0 = performance.now() + 500;
    const step = () => { const k = Math.max(0, Math.min(1, (performance.now() - t0) / ms)); setV(k); if (k < 1) raf = requestAnimationFrame(step); else setTimeout(() => setV(null), 400); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [active, ms]);
  return v;
}

/** Großformatige Typografie: Titel, eine Zeile, eine Hauptkennzahl */
function Copy({ sc, s, twin, amb }: { sc: Scene; s?: Snapshot; twin: ReturnType<typeof useTwinParts>['scene']; amb: AmbientState | null }) {
  const big = heroMetric(sc.id, s, twin, amb);
  return (
    <div className={`sx-copy ${sc.side ?? 'left'} z-${sc.zone ?? 'bottom'}`}>
      {sc.id === 'intro' ? <div className="sx-brand">RØK1N</div> : <h1 className="sx-title">{sc.title || sigName(amb, sc.sig)}</h1>}
      {sc.id === 'intro' && <div className="sx-sys">{[s?.cpu?.name, s?.gpus?.[0]?.name].filter(Boolean).join('  ·  ')}</div>}
      <p className="sx-line">{sc.line || (sc.sig ? `${amb?.scenes.find(x => x.id === sc.sig)?.description ?? 'Signature-Szene'} · Vorschau, deine Beleuchtung bleibt unverändert` : '')}</p>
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
    case 'airflow': { const ch = fans; return ch.length ? { v: num(ch.reduce((a, f) => a + f.rpm!, 0) / ch.length), u: 'U/min', l: `Ø aus ${ch.length} gemessenen Lüftern` } : null; }
    case 'holo': { const p = twin.parts.find(x => x.id === 'cpu'); return p?.measured ? t(p.temp, `CPU · ${p.label}`) : null; }
    case 'blueprint': { const n = twin.parts.filter(p => p.measured).length; return { v: String(n), u: `/ ${twin.parts.length}`, l: 'Bauteile mit echtem Messwert' }; }
    case 'keyboard': { const d = amb?.devices.find(x => x.type === 'Keyboard'); return d ? { v: String(d.leds.length), u: 'LEDs', l: d.name } : null; }
    case 'mousepad': { const d = amb?.devices.find(x => /mouse/i.test(x.type)); return d ? { v: String(d.leds.length), u: 'LEDs', l: d.name } : null; }
    case 'wall': { const st = amb?.settings.strips ?? []; if (!st.length) return null; const n = st.map(stripLedCounts).reduce((u, x) => ({ p: u.p + x.physical, a: u.a + x.addressable, par: u.par || x.parallel }), { p: 0, a: 0, par: false });
      return n.par ? { v: String(n.p), u: 'LEDs', l: `physisch · ${n.a} unabhängig adressierbare Positionen (parallel verkabelt)` } : { v: String(n.a), u: 'LEDs', l: st.map(x => x.name).join(' · ') }; }
    case 'reveal': case 'holo-hud': { const m = twin.parts.filter(p => p.measured && has(p.temp)).sort((a, b) => b.temp! - a.temp!)[0]; return m ? { v: num(m.temp, 1), u: '°C', l: `wärmstes Bauteil: ${m.label}` } : null; }
    case 'focus-cpu': return t(c?.packageTemp, 'CPU-Temperatur (Sensor der CPU)');
    case 'focus-gpu': return t(g?.temp, 'Grafikkarte');
    case 'case-real': return has(s?.health?.score) ? { v: num(s!.health!.score), u: '/100', l: 'Systemzustand' } : null;
    case 'desk-wide': return has(s?.power?.estimatedTotalW) ? { v: '≈' + num(s!.power!.estimatedTotalW), u: 'W', l: 'Gesamtleistung, geschätzt' } : null;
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
  else if (id === 'airflow') body = <>
    <div className="sx-spins">{fans.slice(0, 3).map(f => <Spinner key={f.name} rpm={f.rpm!} label={f.name} />)}</div>
    {!fans.length && <p className="dim">Keine Lüfter mit Drehzahlsensor erkannt – der Luftstrom bleibt ruhig.</p>}
  </>;
  else if (id === 'thermal' || id === 'holo' || id === 'blueprint' || id === 'reveal' || id === 'holo-hud' || id === 'focus-cpu' || id === 'focus-gpu') {
    const ms = twin.parts.filter(p => p.measured && has(p.temp)).sort((a, b) => (b.temp! / (partLimit(b)?.limit ?? 100)) - (a.temp! / (partLimit(a)?.limit ?? 100)));
    body = <Bars rows={ms.slice(0, 5).map(p => [p.label.length > 18 ? p.label.slice(0, 17) + '…' : p.label, p.temp, partLimit(p)?.limit ?? 100, '°C'] as [string, number | undefined, number, string])} />;
    if (!ms.length) body = <p className="dim">Keine Temperatursensoren erkannt.</p>;
  }
  else if (id === 'wall') {
    const st = amb?.settings.strips ?? [];
    body = st.length ? <Kv rows={st.flatMap(x => { const n = stripLedCounts(x); return [['Physisch', `${n.physical} LEDs`], ['Adressierbar', `${n.addressable} Positionen`], ['Verkabelung', n.parallel ? `parallel (${n.copies}×)` : 'eine Kette']] as [string, string][]; })} />
      : <p className="dim">Noch keine LED-Leiste am Monitor eingerichtet.</p>;
  }
  else if (id.startsWith('sig-')) body = <Kv rows={[['Darstellung', 'Virtuelle Vorschau'], ['Deine Beleuchtung', 'unverändert']]} />;
  else if (id === 'keyboard' || id === 'mousepad' || id === 'case' || id === 'monitor' || id === 'case-real') {
    const scName = amb ? (amb.scenes.find(x => x.id === amb.effective.scene)?.name ?? DASH) : DASH;
    const light = amb ? (amb.settings.enabled ? 'Lichtsteuerung aktiv' : 'Lichtsteuerung aus') : DASH;
    body = <Kv rows={[['Szene', scName], ['Beleuchtung', light], ...(id === 'case' || id === 'monitor' || id === 'case-real' ? [['CPU', has(c?.packageTemp) ? `${num(c!.packageTemp)} °C` : DASH], ['GPU', has(g?.temp) ? `${num(g!.temp)} °C` : DASH]] as [string, string][] : [])]} />;
  }
  else if (id === 'intro' || id === 'finale' || id === 'desk-wide') body = <Kv big rows={[['CPU', has(c?.packageTemp) ? `${num(c!.packageTemp)} °C · ${num(c?.load)} %` : DASH], ['GPU', has(g?.temp) ? `${num(g!.temp)} °C · ${num(g?.load)} %` : DASH],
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
  return <TwinPhoto st={amb ?? EMPTY} pkg={pkg} label="Showcase: dein Arbeitsplatz" camera={camera} fill screen={amb ? { canvas, version: ver, gain: 1.0 } : null} />;
}

function pumpFan(s?: Snapshot) { return (s?.board?.fans ?? []).find(f => /pump/i.test(`${f.kind} ${f.name}`) && has(f.rpm) && f.rpm! > 0); }
/** Kühlmitteltemperatur nur, wenn ein entsprechender Sensor gemeldet wird (z. B. Temperaturfühler-Anschluss, AIO mit USB) */
function coolant(s?: Snapshot) { return (s?.board?.temps ?? []).find(t => has(t.value) && !t.flag && /coolant|liquid|water|wasser|k(ü|ue)hlmittel/i.test(t.name)); }
