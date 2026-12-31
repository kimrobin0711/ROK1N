// Gehäuse in Echtzeit-3D (RØK1N-Engine): frei drehbar, Cinematic-Perspektiven, anklickbare Bauteile mit denselben Sensor-
// zuordnungen wie die Fotoansicht, Lüfter nach Drehzahl, LED-Farben live. Darstellungen Real, Thermal, Holographic, Blueprint auf
// derselben Szene; Explosion, Scheiben öffnen, Scan, Luftstrom, räumlich verankerte Werte. Technik nur im erweiterten Bereich.
import { usePvProfile } from './KeyboardPhoto';
import { rtPool } from '../../rt/pool';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three/webgpu';
import { ambient, useFramePolling, type AmbientState } from '../../lib/ambient';
/** LED-Farben der Engine abholen (in Thermal Vision läuft sonst kein Abruf) – eigene Komponente, damit die 3D-Szene nicht neu rendert */
function FramePoll({ on }: { on: boolean }) { useFramePolling(on); return null; }
import { fanSlots, segmentColors, type ManFans } from '../../lib/twin';
import { useSnapshot } from '../../lib/store';
import { api } from '../../lib/api';
import { pumpValuesFrom } from '../../rt/pumpDisplay';
import { useTwinParts, thermalColor } from '../Thermal';
import { PART_CODES } from '../TwinVision';
import { makeXTele } from '../../lib/explodeTele';
import { useTwinPkg } from '../../lib/twinActive';
import { has, num } from '../../lib/format';
import { RtEngine, QUALITY_LABEL, DISASSEMBLY, type Quality, type RtStats, type Mode } from '../../rt/engine';
import { accentRGB } from './photoGL';
import { Workspace, casePose, loadWsConfig, saveWsConfig, WS_DEFAULT, type WsConfig } from '../../rt/workspace';
import { useAssets, staleAssets } from '../../lib/assets';
import { setNameplate, useNameplate } from '../../lib/nameplate';
import { drawWs, loadWsScreen, saveWsScreen, type WsScreen } from './wsScreen';

const DEFAULT_BASE = './photo/rt/case-v1/';
const SHOTS: [string, string][] = [['cinematic', 'Cinematic'], ['editor', 'Innen'], ['cu_fans', 'Lüfter'], ['cu_gpu', 'Grafikkarte'], ['sc_board', 'Mainboard'], ['sc_aio', 'Pumpe'], ['sc_rad', 'Radiator'], ['sc_hero', 'Untersicht']];
export const MODES: [Mode, string][] = [['real', 'Real'], ['thermal', 'Thermal'], ['holo', 'Holographic'], ['blueprint', 'Blueprint']];
interface Prefs { quality: Quality; fps: number; spin: 'slow' | 'real' | 'off'; gaming: boolean; perf: boolean; look: 'ambient' | 'studio' }
const PKEY = 'rok1n.rt';
const loadPrefs = (): Prefs => { try { return { quality: 'high', fps: 60, spin: 'slow', gaming: true, perf: false, look: 'ambient', ...JSON.parse(localStorage.getItem(PKEY) ?? '{}') }; } catch { return { quality: 'high', fps: 60, spin: 'slow', gaming: true, perf: false, look: 'ambient' }; } };
const rgbLin = (s: string): [number, number, number] => { const m = s.match(/\d+/g)!.map(Number); return m.slice(0, 3).map(v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; };

/** 3D-Modell des aktiven Zwillings, falls exportiert; sonst das mitgelieferte Gehäuse */
function useRtBase() {
  const { pkg } = useTwinPkg('cinematic'); const cand = pkg.startsWith('./photo/') ? DEFAULT_BASE : pkg.replace(/cinematic\/?$/, 'rt/');
  const [base, setBase] = useState<string | null>(null);
  useEffect(() => { let al = true; if (cand === DEFAULT_BASE) { setBase(DEFAULT_BASE); return; }
    fetch(cand + 'case.json', { method: 'HEAD', cache: 'no-cache' }).then(r => al && setBase(r.ok ? cand : DEFAULT_BASE)).catch(() => al && setBase(DEFAULT_BASE)); return () => { al = false; }; }, [cand]);
  return base;
}

/** Von außen gesteuerte Darstellung (Thermal Vision: eigene Bedienleiste, keine doppelten Schalter in der 3D-Fläche) */
export interface Case3DCtl { mode: Mode; glass: boolean; air: boolean; vals: boolean; deg: number; scan: number }
/** variant „ambient“: reine Licht- und Hardwareansicht ohne Messwerte, Diagnose und Luftstrom */
/** tour: Showcase-Kamerafahrt (Index der Szene) – echte 3D-Fahrten zwischen den Perspektiven, ohne Bedienelemente */
export default function Case3D({ st, label, onFallback, initialMode = 'real', modes = true, ctl, variant = 'full', tour, workspace, onDevice }: { st: AmbientState; label: string; onFallback?: () => void; initialMode?: Mode; modes?: boolean; ctl?: Case3DCtl; variant?: 'full' | 'ambient'; tour?: number; workspace?: boolean; onDevice?: (d: string) => void }) {
  const base = useRtBase(); const [rev, setRev] = useState(0);
  return base ? <Case3DInner key={base + (workspace ? '|ws' + rev : '')} onReload={() => setRev(r => r + 1)} base={base} st={st} label={label} onFallback={onFallback} initialMode={ctl?.mode ?? initialMode} modes={modes && variant !== 'ambient'} ctl={ctl} amb={variant === 'ambient' || tour != null} tour={tour} ws={!!workspace} onDevice={onDevice} /> : <div className="rt3" />;
}
// Arbeitsplatz-Perspektiven in Tisch-Koordinaten (m): Benutzer vorne (−y), Wand hinten (+y)
const WS_SHOTS: Record<string, { lens: number; pos: number[]; target: number[] }> = {
  ws_front: { lens: 31, pos: [0.30, -1.60, 0.44], target: [0.165, 0.10, 0.225] },
  ws_top: { lens: 26, pos: [0.16, -0.30, 2.2], target: [0.16, 0.08, 0.0] },
  ws_side: { lens: 32, pos: [-1.10, -1.20, 0.50], target: [0.25, 0.12, 0.22] },
  ws_case: { lens: 40, pos: [0.34, -0.78, 0.36], target: [0.81, 0.09, 0.24] },
  ws_kb: { lens: 40, pos: [0.05, -0.66, 0.38], target: [0.07, -0.07, 0.02] },
  ws_pad: { lens: 32, pos: [0.06, -0.92, 0.55], target: [0.10, -0.03, 0.0] },
  ws_mon: { lens: 34, pos: [0.06, -0.62, 0.42], target: [0.06, 0.26, 0.29] },
  ws_back: { lens: 30, pos: [0.30, 1.35, 0.62], target: [0.10, 0.28, 0.28] },
  ws_strip: { lens: 36, pos: [-0.50, 0.75, 0.55], target: [0.06, 0.31, 0.30] },
  ws_macro: { lens: 50, pos: [0.63, -0.42, 0.38], target: [0.80, 0.02, 0.30] },
};
const WS_TOUR = ['ws_front', 'ws_kb', 'ws_back', 'ws_strip', 'ws_case', 'ws_macro', 'ws_front'];
const WS_DEV: Record<string, string> = { kb: 'ws_kb', mm: 'ws_pad', g9: 'ws_mon', case: 'ws_case' };
const SHOTS_WS: [string, string][] = [['ws_front', 'Arbeitsplatz'], ['ws_top', 'Draufsicht'], ['ws_side', 'Seitlich'], ['ws_back', 'Rückseite'], ['ws_case', 'PC']];
function spark(v: number[]) { const lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1; return v.map((x, i) => `${(i / Math.max(1, v.length - 1) * 120).toFixed(1)},${(26 - (x - lo) / r * 24).toFixed(1)}`).join(' '); }
const TOUR = ['cinematic', 'cu_fans', 'sc_aio', 'cu_gpu', 'sc_board', 'sc_rad', 'editor', 'sc_hero'];

function Case3DInner({ base, st, label, onFallback, initialMode, modes, ctl, amb, tour, ws, onReload, onDevice }: { onDevice?: (d: string) => void; onReload?: () => void; base: string; st: AmbientState; label: string; onFallback?: () => void; initialMode: Mode; modes: boolean; ctl?: Case3DCtl; amb: boolean; tour?: number; ws: boolean }) {
  const cv = useRef<HTMLCanvasElement | null>(null); const host = useRef<HTMLDivElement>(null); const eng = useRef<RtEngine | null>(null); const tags = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false); const [err, setErr] = useState<string>(); const [stage, setStage] = useState('3D-Modell wird geladen …');
  const [prefs, setPrefsS] = useState<Prefs>(loadPrefs); const setPrefs = (p: Partial<Prefs>) => setPrefsS(o => { const n = { ...o, ...p }; try { localStorage.setItem(PKEY, JSON.stringify(n)); } catch { /* egal */ } return n; });
  const [adv, setAdv] = useState(false); const [shot, setShot] = useState(ws ? 'ws_front' : 'cinematic');
  const wsRef = useRef<Workspace | null>(null); const [wall, setWall] = useState(true); const [wsScreen, setWsScreen] = useState<WsScreen>(loadWsScreen); const wsScreenRef = useRef(wsScreen); wsScreenRef.current = wsScreen; const [liveMsg, setLiveMsg] = useState<'ok' | 'off' | 'starting' | string>('ok'); const [wsCfg] = useState<WsConfig>(loadWsConfig); const [wsEdit, setWsEdit] = useState<WsConfig>(wsCfg); const assets = useAssets(); const stale = staleAssets(assets);
  const [mode, setMode] = useState<Mode>(initialMode); const [deg, setDeg] = useState(0); const [glass, setGlass] = useState(false);
  const [air, setAir] = useState(false); const [vals, setVals] = useState(false); const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<string | null>(null); const [stats, setStats] = useState<RtStats | null>(null);
  useEffect(() => { if (!ctl) return; setMode(ctl.mode); setGlass(ctl.glass); setAir(ctl.air); setVals(ctl.vals); setDeg(ctl.deg); }, [ctl?.mode, ctl?.glass, ctl?.air, ctl?.vals, ctl?.deg]);   // eslint-disable-line react-hooks/exhaustive-deps
  const scanSeen = useRef(ctl?.scan ?? 0); const modeRef = useRef(mode); modeRef.current = mode;
  const [wsTour, setWsTour] = useState(false); const [layout, setLayout] = useState(false); const [menu, setMenu] = useState<'cam' | 'model' | null>(null);
  // Kamerafahrt am Arbeitsplatz: Gesamtansicht → Tastatur → Rückseite → entlang der Monitorbeleuchtung → PC-Innenleben → Lüfter-Makro → Gesamtansicht
  useEffect(() => {
    const e = eng.current; if (!e || !ready || !wsTour) return; let i = 0; let t: ReturnType<typeof setTimeout>;
    const step = () => { const k = WS_TOUR[i]; e.drift = 0.02; e.flyTo(k, i === 0 ? 2500 : 5200); setShot(k); i++; if (i < WS_TOUR.length) t = setTimeout(step, 8200); else t = setTimeout(() => { e.drift = 0; setWsTour(false); }, 6000); };
    step(); return () => { clearTimeout(t); e.drift = 0; };
  }, [wsTour, ready]);
  const [loose, setLoose] = useState<Record<string, boolean>>({}); const histRef = useRef(new Map<string, number[]>()); const [hist, setHist] = useState<number[]>([]);
  const pollLed = (!!ctl || tour != null || ws) && mode === 'real';
  // Arbeitsplatz: LED-Farben der Tischgeräte und Streifen, Bildschirm (Command Center oder OLED-Schwarz) einmal pro Sekunde
  useEffect(() => {
    if (!ready || !ws) return; const w = wsRef.current; if (!w) return;
    const t = setInterval(() => { w.update(stRef.current, ambient.frame?.colors); eng.current?.markDirty(); }, 66);
    let liveBusy = false;
    const t2 = setInterval(() => { const scr = (w as unknown as { scr: HTMLCanvasElement }).scr; const m = wsScreenRef.current;
      if (m === 'live') {   // nur auf ausdrückliche Wahl: kleines Farbraster von Screen Sync, nicht gespeichert
        if (liveBusy) return; liveBusy = true;
        void api.get<{ ok: boolean; w?: number; h?: number; rgb?: string; reason?: string; error?: string | null }>('/api/ambient/screen-preview').then(r => {
          const live = r.ok && r.w && r.h && r.rgb ? { w: r.w, h: r.h, rgb: Uint8Array.from(atob(r.rgb), c => c.charCodeAt(0)) } : null;
          drawWs(scr, stRef.current, 'live', live); w.screenChanged(); setLiveMsg(live ? 'ok' : r.reason === 'off' ? 'off' : r.error || 'starting'); }).catch(() => setLiveMsg('Live-Bild nicht verfügbar')).finally(() => { liveBusy = false; });
        return;
      }
      drawWs(scr, stRef.current, m, null); w.screenChanged(); }, 250);
    return () => { clearInterval(t); clearInterval(t2); };
  }, [ready, ws]);
  useEffect(() => { wsRef.current?.showWall(wall); eng.current?.markDirty(); }, [wall, ready]);
  useEffect(() => { const e = eng.current; if (!e || !ready || tour == null) return; e.drift = 0.035; e.flyTo(TOUR[tour % TOUR.length], 3600); }, [tour, ready]);
  useEffect(() => { if (ctl && ctl.scan !== scanSeen.current) { scanSeen.current = ctl.scan; eng.current?.scan(); } }, [ctl?.scan]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [bench, setBench] = useState<{ q: Quality; fps: number; gpuMs: number | null; load?: number; game: boolean }[] | null>(null); const [benching, setBenching] = useState(false);
  const s = useSnapshot(); const { scene } = useTwinParts(); const tele = useMemo(() => makeXTele(scene), [scene]);
  const stRef = useRef(st); stRef.current = st; const sRef = useRef(s); sRef.current = s;
  const gaming = !!(st as { currentGame?: string | null }).currentGame;

  useEffect(() => {
    let alive = true; const { entry, reused } = rtPool.acquire(`${base}|${ws ? JSON.stringify(wsCfg) : ''}`, async c => {
      const e = new RtEngine(c); await e.init(base); let w: Workspace | null = null;
      if (ws) {   // Arbeitsplatz vor dem Vorbereiten der Shader einsetzen (eine Kompilierung für alles)
        const scr = document.createElement('canvas'); scr.width = 2048; scr.height = 576;
        drawWs(scr, stRef.current, wsScreenRef.current, null);
        const dm = await e.loadDesk('./photo/rt/desk-v1/');
        w = new Workspace(stRef.current, scr, wsCfg, dm); w.ir = e.deskIr as never; (w as unknown as { scr: HTMLCanvasElement }).scr = scr; e.addWorkspace(w.group, casePose(wsCfg), WS_SHOTS); e.shot('ws_front', true);
      }
      if (alive) setStage('Darstellung wird vorbereitet …'); e.resize(); await e.warm(); return { e, w };
    });
    const c = rtPool.canvasOf(entry); c.setAttribute('aria-label', label); cv.current = c; host.current!.appendChild(c);
    entry.view.then(({ e, w }) => {
      if (!alive) return; wsRef.current = w; eng.current = e; (c as HTMLCanvasElement & { __rt?: RtEngine }).__rt = e; e.setAccent(accentRGB(c));
      e.onPlayEnd = k => { setPlaying(false); setDeg(k === 'disassemble' ? 1 : 0); };
      if (reused) { e.selected = e.hovered = null; e.drift = 0; e.airflow = false; e.explode = {}; e.resize(); e.shot(ws ? 'ws_front' : 'cinematic', true); e.highlight(); e.start(); setReady(true); }
      else { e.onFirstFrame = () => { if (alive) setReady(true); }; e.resize(); e.start(); }
    }).catch(x => { if (alive) setErr(String(x?.message ?? x)); });
    const ro = new ResizeObserver(() => eng.current?.resize()); ro.observe(c);
    return () => { alive = false; ro.disconnect(); wsRef.current = null; eng.current = null; rtPool.release(entry); };
  }, [base]);
  // Rendern pausieren, wenn die Ansicht nicht sichtbar ist
  useEffect(() => {
    const c = cv.current; if (!c || !ready) return; let vis = true;
    const upd = () => { const e = eng.current; if (!e) return; if (vis && !document.hidden) e.start(); else e.stop(); };
    const io = new IntersectionObserver(es => { vis = es.some(x => x.isIntersecting); upd(); }); io.observe(c);
    document.addEventListener('visibilitychange', upd);
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', upd); };
  }, [ready]);
  const plate = useNameplate(); useEffect(() => { if (!ready || !wsRef.current) return; wsRef.current.nameplate.visible = plate; eng.current?.markDirty(); }, [plate, ready]);
  const pvp = usePvProfile(); useEffect(() => { if (ready) eng.current?.setProfile(pvp); }, [pvp, ready]);
  useEffect(() => {
    const e = eng.current; if (!e || !ready || benching) return; const g = gaming && prefs.gaming;
    e.setQuality(g ? 'low' : prefs.quality); e.setFps(g ? 10 : prefs.fps || 1000);
    e.spin = prefs.spin === 'off' ? 0 : prefs.spin === 'real' ? 1 : 0.1; e.setLook(prefs.look); e.setMeasure(prefs.perf || benching);
  }, [ready, prefs, gaming, benching]);
  // Darstellung, Explosion, Scheiben, Luftstrom
  useEffect(() => { const e = eng.current; if (e && ready) { e.setMode(mode); e.highlight(); } }, [mode, ready]);
  useEffect(() => {
    const e = eng.current; if (!e || !ready || playing) return; const ex: Record<string, number> = {};
    for (const g of Object.keys(e.info.groups)) ex[g] = g === 'shell' ? 0 : deg;
    if (glass) { ex.glass_side = Math.max(ex.glass_side ?? 0, 1); ex.glass_front = Math.max(ex.glass_front ?? 0, 1); }
    e.explode = ex; if (!e.selected) e.reframe();
  }, [deg, glass, ready, playing]);
  useEffect(() => { const e = eng.current; if (e) e.airflow = air; }, [air, ready]);
  // LED-Farben
  useEffect(() => {
    if (!ready) return; const e = eng.current!; const lut = new Uint8Array(256 * 4);
    const fansMan: ManFans = {}; for (const r of Object.values(e.info.rotors)) if (!r.gpu && r.slot != null) fansMan[String(r.slot)] = { pos: r.slot <= 2 ? 'side' : r.slot === 3 ? 'rear' : 'top', type: 'infinity' };
    const t = setInterval(() => {
      lut.fill(0); const fr = ambient.frame?.colors; const slots = fanSlots(stRef.current, fansMan);
      for (let f = 0; f < 7; f++) {
        const sl = slots[f]; const seg = segmentColors(sl, sl ? fr?.[sl.dev.id] : undefined, 24); const av = [0, 0, 0];
        seg?.forEach((c, q) => { const o = (f * 24 + q) * 4; lut[o] = c[0]; lut[o + 1] = c[1]; lut[o + 2] = c[2]; av[0] += c[0]; av[1] += c[1]; av[2] += c[2]; });
        if (seg?.length) { const o = (200 + f) * 4; lut[o] = av[0] / seg.length; lut[o + 1] = av[1] / seg.length; lut[o + 2] = av[2] / seg.length; }
      }
      e.setLed(lut);
    }, 66);
    return () => clearInterval(t);
  }, [ready]);
  // Drehzahlen und Wärme (nur echte Messwerte; ohne Sensor schraffiert)
  useEffect(() => {
    const e = eng.current; if (!e || !ready) return; const tf = scene.twinFans; const g = s?.gpus?.[0];
    e.rpm = { fan0: tf.slots[0]?.rpm, fan1: tf.slots[1]?.rpm, fan3: tf.slots[3]?.rpm, fan4: tf.slots[4]?.rpm, fan5: tf.slots[5]?.rpm, gpu_fanroot0: g?.fans?.[0]?.rpm, gpu_fanroot1: g?.fans?.[1]?.rpm ?? g?.fans?.[0]?.rpm };
    const h: Record<number, { color: [number, number, number] | null; status: number }> = {};
    for (const [code, id] of Object.entries(PART_CODES)) { const p = scene.parts.find(x => x.id === id); if (!p) continue; h[+code] = p.measured && has(p.temp) ? { color: rgbLin(thermalColor(p.temp!)), status: 1 } : { color: null, status: 0.5 }; }
    e.setHeat(h);
    e.setPumpDisplay(pumpValuesFrom(s));   // CPU-Temperatur, „CPU Fan“ (Radiatorlüfter), „Pump Fan“
  }, [ready, scene, s]);
  useEffect(() => { if (!prefs.perf || !ready) { setStats(null); return; } const t = setInterval(() => setStats({ ...eng.current!.getStats() }), 1000); return () => clearInterval(t); }, [prefs.perf, ready]);
  useEffect(() => { const e = eng.current; if (e) { e.selected = sel; e.highlight(); if (sel) e.focusGroup(sel); } }, [sel]);
  // Räumlich verankerte Werte: an der Oberkante jedes Bauteils, folgen Kamera und Explosion
  useEffect(() => {
    const e = eng.current; if (!e || !ready) return;
    // Sichtbarkeit je Bauteil (Strahlen gegen das Modell, gedrosselt): verdeckte Bauteile ohne Messwert – außer in Holographic/Blueprint
    const vis = new Map<string, number>(); let lastVis = 0;
    e.onFrame = () => {
      const box = tags.current; if (!box) return; const now = performance.now(); const xray = modeRef.current === 'holo' || modeRef.current === 'blueprint';
      const els = Array.from(box.children) as HTMLElement[];
      if (now - lastVis > 140) { lastVis = now; for (const el of els) vis.set(el.dataset.g!, xray ? 1 : e.visibility(el.dataset.g!)); }
      const W = box.clientWidth, H = box.clientHeight; const close = e.camDistance() < 0.5;
      // Lage je Bauteil; nur sichtbare; bei Nahaufnahmen nur die Bauteile nahe der Bildmitte (höchstens drei)
      let items = els.map(el => { const g = el.dataset.g!; const a = e.anchor(g); const [x, y, ok] = a ? e.toScreen(a) : [0, 0, false];
        return { el, x, y: y - 8, ok: ok && (vis.get(g) ?? 0) >= 0.4, w: el.offsetWidth || 110, h: el.offsetHeight || 34, d: Math.hypot(x - W / 2, y - H / 2) }; });
      if (close) { const keep = new Set(items.filter(i => i.ok).sort((p, q) => p.d - q.d).slice(0, 3).map(i => i.el)); items = items.map(i => ({ ...i, ok: i.ok && keep.has(i.el) && i.d < Math.max(W, H) * 0.42 })); }
      // Überlappung: einmal nach oben ausweichen, sonst das weniger zentrale Schild ausblenden
      const shown: typeof items = []; items.sort((p, q) => p.d - q.d);
      for (const it of items) {
        if (!it.ok) continue;
        const hitAt = (y: number) => shown.some(b => Math.abs(it.x - b.x) < (it.w + b.w) / 2 + 4 && Math.abs(y - b.y) < (it.h + b.h) / 2 + 3);
        if (hitAt(it.y)) { const up = it.y - it.h - 6; if (!hitAt(up)) it.y = up; else { it.ok = false; continue; } }
        shown.push(it);
      }
      for (const it of items) { it.el.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px) translate(-50%, -100%)`; it.el.style.opacity = it.ok ? '1' : '0'; }
    };
  }, [ready]);
  const tagGroups = useMemo(() => (vals || mode === 'thermal' || mode === 'holo') && eng.current ? Object.keys(eng.current.info.groups).filter(g => tele(g)?.headline) : [], [vals, mode, tele, ready]);   // eslint-disable-line react-hooks/exhaustive-deps

  const lastMove = useRef(0);
  const onMove = (ev: React.PointerEvent) => {
    const e = eng.current; if (!e || ev.buttons) return; const n = performance.now(); if (n - lastMove.current < 90) return; lastMove.current = n;
    const r = cv.current!.getBoundingClientRect(); const g = e.pick(ev.clientX - r.left, ev.clientY - r.top); if (g !== e.hovered) { e.hovered = g; e.highlight(); }
  };
  const down = useRef<[number, number] | null>(null);
  useEffect(() => { const c = cv.current; if (!c || !wsTour) return; const stop = () => setWsTour(false); c.addEventListener('pointerdown', stop, { once: true }); c.addEventListener('wheel', stop, { once: true }); return () => { c.removeEventListener('pointerdown', stop); c.removeEventListener('wheel', stop); }; }, [wsTour]);
  const onUp = (ev: React.PointerEvent) => {
    const e = eng.current; const d0 = down.current; down.current = null; if (!e || !d0 || Math.hypot(ev.clientX - d0[0], ev.clientY - d0[1]) > 4) return;
    const r = cv.current!.getBoundingClientRect();
    // Arbeitsplatz: Klick auf ein Gerät → weiche Kamerafahrt dorthin und dessen Beleuchtung bearbeiten; am PC selbst einzelne Bauteile
    if (ws && wsRef.current && shot !== 'ws_case' && !SHOTS.some(([k]) => k === shot)) {
      const d = e.pickDesk(ev.clientX - r.left, ev.clientY - r.top, wsRef.current.group);
      if (d && WS_DEV[d]) { setShot(WS_DEV[d]); setSel(null); e.flyTo(WS_DEV[d], 1800); onDevice?.(d); }
      return;
    }
    const g = e.pick(ev.clientX - r.left, ev.clientY - r.top); setSel(g && g !== 'shell' ? (g === sel ? null : g) : null);
  };
  const go = (k: string) => { setShot(k); setSel(null); eng.current?.shot(k); };
  const play = (k: 'disassemble' | 'assemble') => { const e = eng.current; if (!e) return; setSel(null); setPlaying(true); if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setPlaying(false); setDeg(k === 'disassemble' ? 1 : 0); return; } e.playAssembly(k); };
  // Leistungstest: jede Qualitätsstufe 8 s, Bildrate, GPU-Zeit und GPU-Last laut Treiber (auch während eines Spiels möglich)
  const runBench = async () => {
    const e = eng.current; if (!e) return; setBenching(true); setBench([]); const res: NonNullable<typeof bench> = []; const q0 = e.getQuality(); e.setFps(1000); e.setMeasure(true);
    const spin0 = e.spin; e.spin = 0.1; e.rpm = { ...e.rpm, fan0: e.rpm.fan0 ?? 900 };
    for (const q of ['low', 'medium', 'high', 'ultra'] as Quality[]) {
      e.setQuality(q); await new Promise(r => setTimeout(r, 2500)); const f0: number[] = [], gm: number[] = [], ld: number[] = [];
      for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 1000)); const st2 = e.getStats(); f0.push(st2.fps); if (st2.gpuMs != null) gm.push(st2.gpuMs); const l = sRef.current?.gpus?.[0]?.load; if (l != null) ld.push(l); }
      const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
      res.push({ q, fps: avg(f0), gpuMs: gm.length ? avg(gm) : null, load: ld.length ? avg(ld) : undefined, game: !!(stRef.current as { currentGame?: string | null }).currentGame }); setBench([...res]);
    }
    e.setQuality(q0); e.spin = spin0; setBenching(false);
  };
  const selT = sel ? tele(sel) : null; const selL = sel && eng.current ? eng.current.info.groups[sel]?.label ?? sel : '';
  const selPump = sel === 'cpu' ? pumpValuesFrom(s).pump ?? null : null;
  // Live-Verlauf des Hauptwerts (letzte Minute, 1 s Takt) – nur echte Werte, Lücken bleiben Lücken
  useEffect(() => {
    if (!sel || amb) { setHist([]); return; }
    const t = setInterval(() => { const v = tele(sel); const n = v?.temp ?? (v?.headline ? Number(v.headline.replace(/\./g, '').replace(',', '.').match(/[\d.]+/)?.[0]) : NaN);
      const h = histRef.current.get(sel) ?? []; if (Number.isFinite(n)) h.push(n); if (h.length > 60) h.shift(); histRef.current.set(sel, h); setHist([...h]); }, 1000);
    setHist([...(histRef.current.get(sel) ?? [])]); return () => clearInterval(t);
  }, [sel, amb, tele]);
  const parts = eng.current ? DISASSEMBLY.filter(g => eng.current!.info.groups[g]) : [];

  if (err) return (
    <div className="rt3 rt3-err"><p>Die 3D-Ansicht konnte nicht gestartet werden.</p>{onFallback && <button className="as-btn sm" onClick={onFallback}>Fotoansicht verwenden</button>}<p className="dim small">{err}</p></div>
  );
  return (
    <div className={`rt3 rt3-${mode}`}><FramePoll on={pollLed} />
      <div ref={host} className="rt3-host" data-ready={ready}
        onPointerMove={onMove} onPointerDown={ev => { down.current = [ev.clientX, ev.clientY]; }} onPointerUp={onUp} onPointerLeave={() => { const e = eng.current; if (e && e.hovered) { e.hovered = null; e.highlight(); } }} />
      <div ref={tags} className="rt3-tags" aria-hidden="true" style={{ visibility: ready ? undefined : "hidden" }}>
        {tour == null && tagGroups.map(g => { const t = tele(g)!; const pv = g === 'cpu' ? pumpValuesFrom(s) : null;
          // Pumpenblock: CPU-Temperatur ist ein Prozessorsensor (kein Pumpenmesswert) – getrennt von der gemessenen Pumpendrehzahl
          return <div key={g} data-g={g} className="rt3-tag"><b>{g === 'cpu' ? 'CPU-Temperatur' : eng.current!.info.groups[g].label}</b><span className="num">{g === 'cpu' ? t.headline?.replace(/^CPU\s*/, '') : t.headline}</span>
            {pv && pv.pump != null && <small className="num">Pumpe {Math.round(pv.pump).toLocaleString('de-DE')} U/min</small>}</div>; })}
      </div>
      {!ready && !err && <div className="rt3-load">{stage}</div>}
      {ready && tour == null && <>
        {amb && <div className="rt3-menus">
          <button className={`rt3-mbtn${menu === 'cam' ? ' on' : ''}`} aria-expanded={menu === 'cam'} onClick={() => setMenu(m => m === 'cam' ? null : 'cam')}>{wsTour ? 'Kamerafahrt' : ((ws ? SHOTS_WS : SHOTS).find(([k]) => k === shot)?.[1] ?? 'Perspektive')}</button>
          <button className={`rt3-mbtn${menu === 'model' ? ' on' : ''}`} aria-expanded={menu === 'model'} onClick={() => setMenu(m => m === 'model' ? null : 'model')}>Modell</button>
        </div>}
        <div className={`rt3-shots${amb ? ' rt3-pop' : ''}`} role="group" aria-label="Perspektive" hidden={amb && menu !== 'cam'}>
          {(ws ? SHOTS_WS : SHOTS).map(([k, l]) => <button key={k} aria-pressed={shot === k && !sel && !wsTour} onClick={() => { setWsTour(false); go(k); }}>{l}</button>)}
          {ws && <button aria-pressed={wsTour} onClick={() => setWsTour(v => !v)} title="Automatische Kamerafahrt über den Arbeitsplatz">{wsTour ? 'Fahrt stoppen' : 'Kamerafahrt'}</button>}
        </div>
        {!ctl && <div className={`rt3-ctl${amb ? ' rt3-pop rt3-pop-r' : ''}`} hidden={amb && menu !== 'model'}>
          {modes && <div className="rt3-seg" role="group" aria-label="Darstellung">{MODES.map(([k, l]) => <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}</div>}
          <label className="rt3-deg"><span>Explosion</span><input type="range" min={0} max={100} value={Math.round(deg * 100)} disabled={playing} aria-label="Explosionsgrad in Prozent" onChange={e => setDeg(+e.target.value / 100)} /><b className="num">{Math.round(deg * 100)} %</b></label>
          <div className="rt3-row">
            <button className="rt3-tg" aria-pressed={glass} onClick={() => setGlass(v => !v)}>Scheiben öffnen</button>
            {ws && <button className="rt3-tg" aria-pressed={!wall} onClick={() => setWall(v => !v)}>Wand ausblenden</button>}
            {ws && <button className="rt3-tg" aria-pressed={layout} onClick={() => setLayout(v => !v)}>Anordnen</button>}
            {!amb && <>
              <button className="rt3-tg" aria-pressed={air} onClick={() => setAir(v => !v)}>Luftstrom</button>
              <button className="rt3-tg" aria-pressed={vals} onClick={() => setVals(v => !v)}>Werte</button>
              <button className="rt3-tg" onClick={() => eng.current?.scan()}>Scan</button>
            </>}
            <button className="rt3-tg" disabled={playing} onClick={() => play(deg > 0.5 ? 'assemble' : 'disassemble')}>{deg > 0.5 ? 'Zusammenbau' : 'Demontage'}</button>
          </div>
        </div>}
        <button className="rt3-gear" aria-label="Erweiterte 3D-Einstellungen" aria-expanded={adv} onClick={() => setAdv(a => !a)}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm8.6 4.4-1.7-.3a7 7 0 0 0-.6-1.5l1-1.4-1.5-1.5-1.4 1a7 7 0 0 0-1.5-.6L14.6 3h-2.2l-.3 1.7a7 7 0 0 0-1.5.6l-1.4-1L7.7 5.8l1 1.4a7 7 0 0 0-.6 1.5L6.4 9v2.2l1.7.3c.1.5.3 1 .6 1.5l-1 1.4 1.5 1.5 1.4-1c.5.3 1 .5 1.5.6l.3 1.7h2.2l.3-1.7c.5-.1 1-.3 1.5-.6l1.4 1 1.5-1.5-1-1.4c.3-.5.5-1 .6-1.5l1.7-.3V10.6Z" transform="translate(0 1)" /></svg>
        </button>
        {adv && <div className="rt3-adv" role="dialog" aria-label="Erweiterte 3D-Einstellungen">
          <div className="rt3-field"><span>Qualität</span><div className="rt3-seg" role="group" aria-label="Qualität">{(Object.keys(QUALITY_LABEL) as Quality[]).map(q => <button key={q} aria-pressed={prefs.quality === q} onClick={() => setPrefs({ quality: q })}>{QUALITY_LABEL[q]}</button>)}</div></div>
          <div className="rt3-field"><span>Licht</span><div className="rt3-seg" role="group" aria-label="Licht">{([['ambient', 'Ambiente'], ['studio', 'Studio']] as const).map(([k, l]) => <button key={k} aria-pressed={prefs.look === k} title={k === 'ambient' ? 'Raum gedimmt – die Beleuchtung der Lüfter trägt die Szene' : 'Helles Studiolicht'} onClick={() => setPrefs({ look: k })}>{l}</button>)}</div></div>
          <label>Bildrate begrenzen<select value={prefs.fps} onChange={e => setPrefs({ fps: +e.target.value })}>{[[30, '30 fps'], [60, '60 fps'], [120, '120 fps'], [0, 'unbegrenzt']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label>Lüfterdrehung<select value={prefs.spin} onChange={e => setPrefs({ spin: e.target.value as Prefs['spin'] })}><option value="slow">nach Drehzahl, verlangsamt</option><option value="real">echte Drehzahl</option><option value="off">aus</option></select></label>
          <label className="rt3-chk"><input type="checkbox" checked={prefs.gaming} onChange={e => setPrefs({ gaming: e.target.checked })} /> Beim Spielen sparsam (10 fps, niedrige Qualität)</label>
          <label className="rt3-chk"><input type="checkbox" checked={prefs.perf} onChange={e => setPrefs({ perf: e.target.checked })} /> Leistung anzeigen</label>
          {ws && <div className="rt3-field"><span>Monitor</span><div className="rt3-seg" role="group" aria-label="Monitorinhalt">{([['off', 'Aus'], ['wallpaper', 'Hintergrund'], ['command', 'Command Center'], ['live', 'Live']] as const).map(([k, l]) => <button key={k} aria-pressed={wsScreen === k} title={k === 'live' ? 'Live-Vorschau des Desktops (kleines Farbraster von Screen Sync, wird nicht gespeichert)' : undefined} onClick={() => { setWsScreen(k); saveWsScreen(k); }}>{l}</button>)}</div></div>}
          {ws && <label className="rt3-field"><span>Namensschild</span><input type="checkbox" checked={plate} onChange={e => setNameplate(e.target.checked)} /></label>}
          {ws && wsScreen === 'live' && liveMsg === 'off' && <button className="rt3-tg" title="Der Bildschirm wird nur als kleines Farbraster gelesen und nicht gespeichert. Deine Lichtszene bleibt unverändert." onClick={() => void ambient.post('/api/ambient/settings', { screenEnabled: true })}>Screen Sync einschalten</button>}
          {ws && wsScreen === 'live' && liveMsg !== 'ok' && liveMsg !== 'off' && <p className="dim small">{liveMsg === 'starting' ? 'Live-Bild startet …' : liveMsg}</p>}

          {assets && <p className="rt3-asset dim small">Modellstand {assets.model}{stale.length ? ` · älter: ${stale.map(x => x.label).join(', ')} (${stale[0].model})` : ' · Foto, 3D, Explosion und Arbeitsplatz gleich'}</p>}
          <div className="rt3-bench">
            <button className="as-btn sm" disabled={benching} onClick={() => void runBench()}>{benching ? 'Leistungstest läuft …' : 'Leistungstest starten'}</button>
            {bench && bench.length > 0 && <table className="num"><thead><tr><th>Stufe</th><th>fps</th><th>GPU-Zeit</th><th>GPU-Last</th></tr></thead><tbody>
              {bench.map(b => <tr key={b.q}><td>{QUALITY_LABEL[b.q]}{b.game ? ' · Spiel' : ''}</td><td>{num(b.fps, 0)}</td><td>{b.gpuMs != null ? `${num(b.gpuMs, 1)} ms` : '–'}</td><td>{b.load != null ? `${num(b.load, 0)} %` : '–'}</td></tr>)}
            </tbody></table>}
          </div>
        </div>}
        {stats && <div className="rt3-perf num" aria-live="off">
          <span>{stats.backend}</span><span>{stats.fps.toFixed(0)} fps</span><span>GPU {stats.gpuMs != null ? `${stats.gpuMs.toFixed(1)} ms` : '–'}</span>
          <span>CPU {stats.cpuMs.toFixed(1)} ms</span><span>{stats.w}×{stats.h}</span>{s?.gpus?.[0]?.load != null && <span>GPU-Last {Math.round(s.gpus[0].load!)} %</span>}
          {gaming && prefs.gaming && <span>Spiel erkannt – sparsam</span>}
        </div>}
        {ws && layout && <div className="rt3-ws rt3-layout" role="dialog" aria-label="Aufstellung des Arbeitsplatzes">
            <div className="rt3-card-h"><b>Anordnen</b><button className="as-btn sm ghost" onClick={() => setLayout(false)} aria-label="Anordnen schließen">×</button></div><span>Tisch 160 × 72 cm (aus deinen Fotos gemessen)</span>
            {([['monitor', 'Monitor-Mitte', 60, 100, 'cm', 'Monitor-Mitte in cm von links'], ['monitorRot', 'Monitor drehen', -20, 20, '°', 'Drehung des Monitors in Grad'], ['pad', 'Mauspad-Mitte', 47, 113, 'cm', 'Mauspad-Mitte in cm von links'], ['padRot', 'Mauspad drehen', -20, 20, '°', 'Drehung von Mauspad, Tastatur und Maus in Grad'], ['caseWall', 'PC-Abstand zur Wand', 0, 20, 'cm', 'Abstand des PCs zur Wand in cm'], ['caseRot', 'PC drehen', -30, 30, '°', 'Drehung des PCs in Grad']] as const).map(([k, l, lo, hi, u, aria]) =>
              <label key={k}>{l}<input type="range" min={lo} max={hi} value={wsEdit[k]} onChange={e => setWsEdit({ ...wsEdit, [k]: +e.target.value })} aria-label={aria} /><b className="num">{wsEdit[k]} {u}</b></label>)}
            <div className="rt3-seg" role="group" aria-label="PC-Seite">{([['left', 'PC links'], ['right', 'PC rechts']] as const).map(([k, l]) => <button key={k} aria-pressed={wsEdit.caseSide === k} onClick={() => setWsEdit({ ...wsEdit, caseSide: k })}>{l}</button>)}</div>
            <div className="rt3-row"><button className="as-btn sm" disabled={JSON.stringify(wsEdit) === JSON.stringify(wsCfg)} onClick={() => { saveWsConfig(wsEdit); rtPool.clear(); onReload?.(); }}>Übernehmen</button>
              <button className="as-btn sm ghost" onClick={() => { saveWsConfig(WS_DEFAULT); rtPool.clear(); onReload?.(); }}>Wie auf den Fotos</button></div>
          </div>}
        {sel && <aside className="rt3-card" aria-live="polite">
          <div className="rt3-card-h"><h3>{selL}</h3><button className="as-btn sm ghost" onClick={() => { setSel(null); eng.current?.shot(shot); }} aria-label="Auswahl aufheben">×</button></div>
          {!amb && <>
            {sel === 'cpu' ? <div className="rt3-big2">
                <div><span className="rt3-big num">{selT?.temp != null ? `${selT.temp.toFixed(1).replace('.', ',')} °C` : '—'}</span><small>CPU-Temperatur · Prozessorsensor</small></div>
                <div><span className="rt3-big num">{selPump != null ? `${Math.round(selPump).toLocaleString('de-DE')}` : '—'}</span><small>Pumpe U/min · gemessen</small></div>
              </div>
              : selT?.headline ? <div><span className="rt3-big num">{selT.headline}</span><small>{selT.measured ? 'gemessen' : (sel === 'intake' || sel === 'rear' || sel === 'radfans') ? 'Drehzahlsensor' : 'Sensorwert'}</small></div> : <p className="dim small">Für dieses Bauteil gibt es keinen Sensor.</p>}
            {hist.length > 2 && <svg className="rt3-spark" viewBox="0 0 120 28" preserveAspectRatio="none" aria-label="Verlauf der letzten Minute"><polyline points={spark(hist)} /></svg>}
            {selT && selT.rows.length > 1 && <table><tbody>{selT.rows.slice(0, 5).map(([k, v]) => <tr key={k}><th>{k}</th><td className="num">{v}</td></tr>)}</tbody></table>}
          </>}
          {sel !== 'shell' && parts.includes(sel) && <button className="as-btn sm" onClick={() => { const e = eng.current; if (!e) return; const out = (e.explode[sel] ?? 0) > 0.5; e.explode = { ...e.explode, [sel]: out ? deg : 1 }; setLoose(l => ({ ...l, [sel]: !out })); setTimeout(() => e.focusGroup(sel), 650); }}>{loose[sel] ? 'Komponente einsetzen' : 'Komponente lösen'}</button>}
        </aside>}
      </>}
    </div>
  );
}
void THREE;
