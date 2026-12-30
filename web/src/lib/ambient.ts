import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from './api';

/* AMBIENT STUDIO – Datentypen und Live-Zustand */

export interface GradStop { value: number; color: string }
export type Dynamics = 'calm' | 'balanced' | 'intense';
export interface ChoreoPhase { name: string; effect: string; duration: number; transition: number; colors: string[]; dynamics: Dynamics; speed: number; intensity: number; size: number; complexity: number; direction: number }
export interface ReactionRule { kind: string; enabled: boolean; threshold: number; hysteresis: number; smoothing: number; cooldown: number }
export interface AmbientLayer {
  /** Grundlicht 0..0,6 in baseColor (sonst erste Farbe) */
  base?: number; baseColor?: string | null;
  id: string; name: string; effect: string; enabled: boolean; solo: boolean; opacity: number; blend: string; devices?: string[] | null;
  colors: string[]; speed: number; size: number; direction: number; brightness: number; rpmSync?: boolean;
  /** Motion-Effekte */ dynamics?: Dynamics | null; complexity?: number; delays?: Record<string, number> | null;
  /** Motion Director (Effekt „choreo“) */ phases?: ChoreoPhase[] | null; repeat?: 'loop' | 'pingpong' | 'once'; variation?: number; trigger?: string | null; startColor?: string | null; endColor?: string | null;
  metric?: string | null; stops?: GradStop[] | null; display: 'fill' | 'bar'; smoothing: number;
  paint?: Record<string, Record<string, string>> | null;
  /** Ebene wirkt nur auf diese LEDs (Geräte-ID → LED-Indizes) */
  ledMask?: Record<string, number[]> | null;
  /** Lauflicht-Reihenfolge (LED-Indizes) */
  sequence?: number[] | null;
  /** Ebene der Schnellsteuerung: 'all', Gruppe oder Geräte-ID */
  quick?: string | null;
}
export interface AmbientScene { id: string; name: string; builtin: boolean; description?: string | null; brightness: number; layers: AmbientLayer[]; category?: string | null; origin?: string | null; scheme?: string | null; schemeBase?: AmbientLayer[] | null }
export interface GameRule { match: string; scene: string; enabled: boolean }
export interface FanChannel { deviceId: string; zone: string; fanCount: number; ledsPerFan: number; counterClockwise: boolean; startOffset: number; reverseOrder: boolean; mirrored: boolean; position: string }
export interface Placement { x: number; y: number; w: number; h: number; enabled: boolean; rot?: number }
export interface DeskLayout { name: string; layout: Record<string, Placement> }
export interface Zone { name: string; kind: string; start: number; count: number; matrixWidth: number; matrixHeight: number; min?: number; max?: number }
export interface StripEdge { edge: 'left' | 'top' | 'right' | 'bottom'; leds: number; reverse: boolean }
export interface StripConfig { deviceId: string; zone: string; name: string; location: 'monitor'; edges: StripEdge[]; mirror?: boolean; mirrorMode?: '' | 'tb' | 'tb-rev'; smoothMs?: number; separate?: boolean;
  brightness?: number; screenEdge?: 'both' | 'top' | 'bottom'; screenDepth?: number; screenSpread?: number; blackFilter?: number; screenSaturation?: number; powerLimitA?: number; maPerLed?: number }
/** [index, name, zone, u, v, fan, ring, keyW, keyH] – keyW/keyH > 0, wenn ein echtes Tastaturlayout bekannt ist */
export type Led = [number, string, string, number, number, number?, number?, number?, number?];
export interface Device {
  id: string; providerId: string; name: string; vendor?: string; description?: string; type: string; simulated: boolean; directCapable: boolean;
  support: 'Full' | 'Partial' | 'Unsupported' | 'Untested' | 'Confirmed'; supportNote?: string; mirrorNote?: string; maxFps: number; hasBrightness: boolean;
  modes: string[]; activeMode?: string; zones: Zone[]; leds: Led[]; placement: Placement; inCase: boolean;
}
export interface Provider { id: string; name: string; simulated: boolean; state: string; message?: string; version?: string; devices: number; writeMs: number }
export interface EffectInfo { id: string; name: string; category: string; description: string; minColors: number; maxColors: number; speed: boolean; size: boolean; direction: boolean }
export interface Metric { key: string; label: string; unit: string; min: number; max: number; group?: string; value?: number | null }
export interface AmbientSettings {
  deskSurface?: string; stageView?: 'angled' | 'top'; stageLabels?: boolean; monitorDashboard?: boolean; deskLayouts?: DeskLayout[]; twinSensors?: Record<string, string>; twinActive?: string;
  enabled: boolean; openRgbEnabled: boolean; openRgbAutoStart: boolean; openRgbHost: string; openRgbPort: number; simulationEnabled: boolean; fps: number; brightness: number; reduceWhileGaming: boolean;
  activeScene: string; autoGameEnabled: boolean; autoGameScene: string; alertPulse: boolean; nightEnabled: boolean; nightFrom: number; nightTo: number; nightScene: string; bootOnEnable: boolean; reactiveKeys: boolean; fanChannels: FanChannel[]; strips?: StripConfig[]; monitorWidthCm?: number; deviceBrightness?: Record<string, number>; reducedMotion?: boolean; reactionsEnabled?: boolean; reactions?: ReactionRule[]; idleDim?: number;
  gameRules: GameRule[]; favoriteScenes: string[]; recentScenes: string[]; keyZones: { deviceId: string; name: string; leds: number[] }[];
  audioEnabled: boolean; audioMicrophone: boolean; screenEnabled: boolean; screenMonitor: number; screenFps: number; screenSaturation: number; mobileLightControl: boolean;
}
export interface AmbientState { stripPower?: Record<string, { amps: number; limited: boolean }>;
  available: boolean; demo: boolean; settings: AmbientSettings; effective: { scene: string; reason: string }; recentEvents?: { kind: string; ago: number }[];
  providers: Provider[]; openRgbRunning: boolean; openRgbExe: boolean; conflicts: string[]; devices: Device[]; scenes: AmbientScene[]; effects: EffectInfo[]; metrics: Metric[];
  currentGame?: string | null;
  audio?: { available: boolean; running: boolean; simulated: boolean; source?: string | null; error?: string | null; level?: number | null; bands?: number[] | null };
  screen?: { available: boolean; running: boolean; simulated: boolean; error?: string | null; monitors: string[] }; displays?: { name: string; width: number; height: number; refreshHz?: number }[] | null; recentGames?: string[];
}
export interface Frame { t: number; scene?: string; reason?: string; fps?: number; frameMs?: number; colors: Record<string, Uint8Array> }

export const SUPPORT_LABEL: Record<Device['support'], string> = {
  Full: 'Vollständig unterstützt', Confirmed: 'Auf deiner Hardware bestätigt', Partial: 'Teilweise unterstützt', Unsupported: 'Nicht unterstützt', Untested: 'Noch nicht getestet',
};
export const TYPE_LABEL: Record<string, string> = {
  Keyboard: 'Tastatur', Mousemat: 'Mauspad', Mouse: 'Maus', Motherboard: 'Mainboard', Ram: 'Arbeitsspeicher', Gpu: 'Grafikkarte', Cooler: 'CPU-Kühler',
  Fan: 'Lüfter', LedStrip: 'LED-Streifen', Headset: 'Headset', HeadsetStand: 'Headset-Ständer', Case: 'Gehäuse', Monitor: 'Monitor', Light: 'Licht', Keypad: 'Keypad', Unknown: 'Sonstiges',
};
export const DESK_W = 260, DESK_H = 110;

/* ---------- Live-Zustand (geteilt zwischen allen Ansichten) ---------- */
let state: AmbientState | null = null;
let frame: Frame | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());
export const ambient = {
  get state() { return state; },
  get frame() { return frame; },
  set(s: AmbientState) { state = s; emit(); },
  async reload() { try { state = await api.get<AmbientState>('/api/ambient'); emit(); } catch { /* nur lokal */ } return state; },
  async post(url: string, body?: unknown) { const s = await api.post<AmbientState>(url, body); if (s && 'devices' in s) { state = s; emit(); } return s; },
};
export function useAmbient() {
  return useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb); }, () => state);
}

/** Echte, von der Engine berechnete Farben abholen, solange eine Ansicht sie braucht. */
export function useFramePolling(active = true) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!active) return;
    let stop = false; let timer = 0;
    const tick = async () => {
      try {
        const f = await api.get<{ t: number; scene?: string; reason?: string; fps?: number; frameMs?: number; d?: Record<string, string> }>('/api/ambient/frame');
        const colors: Record<string, Uint8Array> = {};
        for (const [k, v] of Object.entries(f.d ?? {})) colors[k] = Uint8Array.from(atob(v), c => c.charCodeAt(0));
        frame = { t: f.t, scene: f.scene, reason: f.reason, fps: f.fps, frameMs: f.frameMs, colors };
        force(n => n + 1);
      } catch { /* nächster Versuch */ }
      if (!stop) timer = window.setTimeout(tick, document.hidden ? 1000 : 70);
    };
    void tick();
    const st = window.setInterval(() => { void ambient.reload(); }, 4000);
    return () => { stop = true; clearTimeout(timer); clearInterval(st); };
  }, [active]);
  return frame;
}

/** Aktuelle Ansicht der aktiven Szene (gespeichert = was die Engine rendert). */
export function sceneById(s: AmbientState | null, id?: string) {
  return s?.scenes.find(x => x.id === (id ?? s.settings.activeScene)) ?? s?.scenes[0];
}

export function newLayer(effect: string, info?: EffectInfo): AmbientLayer {
  const base: AmbientLayer = { id: Math.random().toString(36).slice(2, 10), name: info?.name ?? effect, effect, enabled: true, solo: false, opacity: 1, blend: 'normal', devices: null,
    colors: ['#00E5FF', '#8A5CFF'].slice(0, Math.max(1, info?.minColors ?? 1)), speed: 1, size: 1, direction: 0, brightness: 1, display: 'fill', smoothing: 1.5 };
  if (effect === 'telemetry') return { ...base, name: 'GPU-Temperatur', metric: 'gpu.temp', stops: [{ value: 30, color: '#00E5FF' }, { value: 50, color: '#2F6BFF' }, { value: 65, color: '#8A5CFF' }, { value: 75, color: '#FF8A1F' }, { value: 85, color: '#FF1E3C' }], colors: [] };
  if (effect === 'paint') return { ...base, name: 'Einzelne LEDs', paint: {}, colors: [] };
  return base;
}

/** Szene speichern; mitgelieferte werden als eigene Kopie gespeichert und aktiviert. */
export async function saveScene(sc: AmbientScene, activate = true) {
  const r = await api.put<{ id: string; state: AmbientState }>('/api/ambient/scenes', sc);
  state = r.state; emit();
  if (activate && state.settings.activeScene !== r.id) await ambient.post('/api/ambient/scene', { id: r.id });
  return r.id;
}

/** Entprellt speichern (Live-Vorschau beim Bearbeiten). */
export function useDebouncedSave() {
  const t = useRef(0);
  return (sc: AmbientScene, cb?: (id: string) => void) => { clearTimeout(t.current); t.current = window.setTimeout(() => { void saveScene(sc).then(id => cb?.(id)); }, 350); };
}

/* ---------- Farbhelfer ---------- */
export const hex2rgb = (h: string): [number, number, number] => { const n = parseInt(h.replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const rgb2hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
export function rgb2hsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0; if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(((h * 60) + 360) % 360), Math.round(mx ? d / mx * 100 : 0), Math.round(mx * 100)];
}
export function hsv2rgb(h: number, s: number, v: number): [number, number, number] {
  s /= 100; v /= 100; const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/* ---------- Live-Steuerung: ungespeicherte Änderungen landen in der Szene „u-live“ ---------- */
export const LIVE_ID = 'u-live';
const uid = () => Math.random().toString(36).slice(2, 10);
let chain: Promise<unknown> = Promise.resolve();
let pending: AmbientScene | null = null; let pendTimer = 0;

/** Ändert die aktuell aktive Szene als ungespeicherte Live-Anpassung (Ursprung bleibt erhalten, bis gespeichert oder verworfen wird). */
export function liveEdit(fn: (sc: AmbientScene) => AmbientScene, debounce = 90) {
  const st = state; if (!st) return;
  const cur = sceneById(st); if (!cur) return;
  const base: AmbientScene = cur.id === LIVE_ID ? cur : { ...structuredClone(cur), id: LIVE_ID, builtin: false, name: `${cur.name} · angepasst`, origin: cur.id, category: cur.category };
  const next = { ...fn(structuredClone(base)), schemeBase: null };
  // sofort lokal zeigen
  state = { ...st, settings: { ...st.settings, activeScene: LIVE_ID }, scenes: [...st.scenes.filter(x => x.id !== LIVE_ID), next] }; emit();
  pending = next; clearTimeout(pendTimer);
  pendTimer = window.setTimeout(() => {
    const sc = pending; pending = null; if (!sc) return;
    chain = chain.then(async () => {
      try {
        const r = await api.put<{ id: string; state: AmbientState }>('/api/ambient/scenes', sc);
        if (r.state.settings.activeScene !== LIVE_ID) { const s2 = await api.post<AmbientState>('/api/ambient/scene', { id: LIVE_ID }); if (!pending) { state = s2; emit(); } }
        else if (!pending) { state = r.state; emit(); }
      } catch { /* nächster Versuch beim nächsten Eingriff */ }
    });
  }, debounce);
}

export function liveScene(st: AmbientState | null) { return st?.scenes.find(x => x.id === LIVE_ID && st.settings.activeScene === LIVE_ID) ?? null; }

/** Live-Anpassung verwerfen: zurück zur Ursprungsszene. */
export async function discardLive() {
  const st = state; const live = liveScene(st); if (!live) return;
  await chain;
  await ambient.post('/api/ambient/scene', { id: live.origin && st!.scenes.some(x => x.id === live.origin) ? live.origin : 'gaming-reactor' });
  const s2 = await api.del<AmbientState>(`/api/ambient/scenes/${LIVE_ID}`); state = s2; emit();
}

/** Live-Anpassung speichern – als neue Szene oder in die eigene Ursprungsszene. */
export async function commitLive(mode: 'new' | 'origin', name?: string) {
  const st = state; const live = liveScene(st); if (!live) return;
  await chain;
  const origin = st!.scenes.find(x => x.id === live.origin);
  const keep = mode === 'origin' && origin && !origin.builtin;
  const sc: AmbientScene = { ...structuredClone(live), id: keep ? origin!.id : '', name: keep ? origin!.name : (name?.trim() || live.name).replace(/( \(eigene\))+( \(eigene\))$/, ' (eigene)'), origin: null, builtin: false, category: keep ? origin!.category : 'Eigene' };
  const r = await api.put<{ id: string; state: AmbientState }>('/api/ambient/scenes', sc);
  state = r.state; emit();
  await ambient.post('/api/ambient/scene', { id: r.id });
  const s2 = await api.del<AmbientState>(`/api/ambient/scenes/${LIVE_ID}`); state = s2; emit();
  return r.id;
}

/* ---------- Schnellsteuerung ---------- */
export type Target = string; // 'all' | '@desk' | '@case' | Geräte-ID
export const quickLayer = (sc: AmbientScene | undefined | null, target: Target) => sc?.layers.find(l => l.quick === target) ?? null;

/** Ebene, die für ein Ziel gerade sichtbar „oben“ liegt (zum Vorbelegen der Regler). */
export function layerFor(sc: AmbientScene | undefined | null, target: Target, devs: Device[]): AmbientLayer | null {
  if (!sc) return null;
  const q = quickLayer(sc, target); if (q) return q;
  const dev = devs.find(d => d.id === target);
  const hits = (l: AmbientLayer) => {
    if (!l.enabled || l.effect === 'paint' || l.effect === 'telemetry') return false;
    if (!l.devices?.length) return true;
    if (target === 'all') return false;
    return l.devices.some(m => m === target || (dev && (m === dev.id || (m === '@case' && dev.inCase) || (m === '@desk' && !dev.inCase) || m === `@type:${dev.type}`)));
  };
  return [...sc.layers].reverse().find(hits) ?? null;
}

/** scope: Schnellsteuerung nur für einen Teil eines Geräts (z. B. ein ARGB-Anschluss), Schlüssel = target */
export function setQuick(target: Target, patch: Partial<AmbientLayer>, info?: EffectInfo, from?: AmbientLayer | null, scope?: { device: string; ledMask: Record<string, number[]> }) {
  liveEdit(sc => {
    const cur = quickLayer(sc, target);
    const seed = cur ?? (from ? { ...structuredClone(from), id: uid(), solo: false, enabled: true, opacity: 1, blend: 'normal', ledMask: null, paint: null } : newLayer('static', info));
    let l: AmbientLayer = { ...seed, ...patch, quick: target, devices: target === 'all' ? null : [scope?.device ?? target], ledMask: scope ? scope.ledMask : seed.ledMask ?? null };
    if (patch.effect && info) {
      // Farbanzahl an den Effekt anpassen
      const cols = l.colors.length ? l.colors : ['#00E5FF', '#8A5CFF'];
      l = { ...l, name: info.name, colors: info.maxColors === 0 ? [] : Array.from({ length: Math.max(info.minColors, Math.min(info.maxColors, cols.length || 1)) }, (_, i) => cols[i] ?? cols[cols.length - 1] ?? '#00E5FF') };
    }
    if (target === 'all') {
      // „Alle Geräte“ ersetzt die Szene – einzeln eingestellte Geräte bleiben obenauf
      return { ...sc, layers: [l, ...sc.layers.filter(x => x.quick && x.quick !== 'all')] };
    }
    // bearbeitete Schnellsteuerung liegt immer obenauf – sonst überdecken spätere Szenen-Ebenen die Änderung (z. B. Helligkeit)
    return { ...sc, layers: [...sc.layers.filter(x => x.quick !== target), l] };
  });
}

export function clearQuick(target: Target) { liveEdit(sc => ({ ...sc, layers: sc.layers.filter(l => l.quick !== target) })); }

/* ---------- Miniatur-Vorschauen (echte Effekte, kleines Modell) ---------- */
export type RigLed = [kind: number, u: number, v: number, fan: number];
const want = new Map<string, { n: number; layers?: AmbientLayer[] }>();
const minis = new Map<string, Uint8Array>();
let rig: RigLed[] | null = null; let pollOn = false;
async function pollMinis() {
  if (pollOn) return; pollOn = true;
  while (want.size) {
    const scenes: string[] = []; const layers: Record<string, AmbientLayer[]> = {};
    for (const [k, v] of want) { if (k.startsWith('s:')) scenes.push(k.slice(2)); else if (v.layers) layers[k.slice(2)] = v.layers; }
    try {
      const r = await api.post<{ rig?: RigLed[]; d: Record<string, string> }>('/api/ambient/preview', { scenes, layers, rig: !rig });
      if (r.rig) rig = r.rig;
      for (const [k, v] of Object.entries(r.d)) minis.set(k, Uint8Array.from(atob(v), c => c.charCodeAt(0)));
    } catch { await new Promise(res => setTimeout(res, 1500)); }
    await new Promise(res => setTimeout(res, document.hidden ? 1000 : 110));
  }
  pollOn = false;
}
/** Miniatur einer Szene ('s:<id>') oder eines Ebenen-Satzes ('l:<key>') anfordern, solange die Komponente sichtbar ist. */
export function useMini(key: string | null, layers?: AmbientLayer[]) {
  const json = layers ? JSON.stringify(layers) : '';
  useEffect(() => {
    if (!key) return;
    const e = want.get(key); want.set(key, { n: (e?.n ?? 0) + 1, layers });
    void pollMinis();
    return () => { const x = want.get(key); if (!x) return; if (x.n <= 1) want.delete(key); else want.set(key, { ...x, n: x.n - 1 }); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (key && layers) { const e = want.get(key); if (e) e.layers = layers; } }, [key, json]); // eslint-disable-line react-hooks/exhaustive-deps
}
export const miniData = (key: string) => minis.get(key);
export const miniRig = () => rig;

/* ---------- Effekt-Gruppen und Beschriftungen ---------- */
export const EFFECT_GROUPS: { id: string; label: string; test?: (e: EffectInfo) => boolean; planned?: string }[] = [
  { id: 'static', label: 'Statisch', test: e => e.id === 'static' || e.id === 'off' },
  { id: 'anim', label: 'Animiert', test: e => (e.category === 'Klassisch' || e.category === 'RØK1N') && e.id !== 'static' && e.id !== 'off' },
  { id: 'space', label: 'Raum', test: e => e.category === 'Raum' },
  { id: 'motion', label: 'Motion', test: e => e.category === 'Motion' && e.id !== 'choreo' },
  { id: 'fans', label: 'Lüfter', test: e => e.category === 'Lüfter' },
  { id: 'react', label: 'Reaktiv', test: e => e.id.startsWith('react-') },
  { id: 'tele', label: 'Telemetrie', test: e => e.id === 'telemetry' },
  { id: 'audio', label: 'Audio', test: e => e.category === 'Audio' },
  { id: 'screen', label: 'Bildschirm', test: e => e.category === 'Bildschirm' },
  { id: 'custom', label: 'Benutzerdefiniert', test: e => e.id === 'paint' || e.id === 'sequence' },
];
/** Für die Schnellsteuerung im einfachen Modus. */
export const QUICK_EFFECTS = ['off', 'static', 'breathing', 'gradient', 'wave', 'rainbow', 'spectrum', 'aurora', 'reactor', 'comet', 'twinkle'];

export const isDeskDev = (d: Device) => !d.inCase;
export function targetLabel(st: AmbientState, t: Target) {
  if (t === 'all') return 'Alle Geräte';
  if (t === '@desk') return 'Schreibtisch';
  if (t === '@case') return 'Im PC';
  return st.devices.find(d => d.id === t)?.name ?? t;
}

/** Tastenbeschriftung: OpenRGB benennt Tasten nach US-Position – für QWERTZ übersetzen. */
const DE: Record<string, string> = {
  Escape: 'Esc', 'Left Control': 'Strg', 'Right Control': 'Strg', 'Left Shift': '⇧', 'Right Shift': '⇧', 'Left Windows': 'Win', 'Right Windows': 'Win', 'Left Alt': 'Alt', 'Right Alt': 'Alt Gr',
  Space: '', Enter: '⏎', Backspace: '⌫', Tab: '⇥', 'Caps Lock': '⇪', 'Print Screen': 'Druck', 'Scroll Lock': 'Rollen', 'Pause/Break': 'Pause', Pause: 'Pause', Insert: 'Einfg', Home: 'Pos1',
  'Page Up': 'Bild↑', Delete: 'Entf', End: 'Ende', 'Page Down': 'Bild↓', 'Up Arrow': '↑', 'Down Arrow': '↓', 'Left Arrow': '←', 'Right Arrow': '→', 'Num Lock': 'Num', Menu: 'Menü',
  'Right Fn': 'Fn', 'Left Fn': 'Fn', Fn: 'Fn', '/ (ABNT)': 'ABNT', '\\ (ANSI)': '\\', 'Number Pad Enter': '⏎', 'Number Pad /': '/', 'Number Pad *': '*', 'Number Pad -': '−', 'Number Pad +': '+', 'Number Pad .': ',',
  Umschalt: '⇧', 'Umschalt R': '⇧', Leertaste: '', Rück: '⌫', Feststell: '⇪', 'Strg R': 'Strg', Hoch: '↑', Runter: '↓', Links: '←', Rechts: '→', BildAuf: 'Bild↑', BildAb: 'Bild↓',
};
const US2DE: Record<string, string> = { Z: 'Y', Y: 'Z', ';': 'Ö', "'": 'Ä', '[': 'Ü', ']': '+', '-': 'ß', '=': '´', '`': '^', '\\': '#', '#': '#', '/': '-', '\\ (ISO)': '<', '\\ (ANSI)': '#' };
export function keyLabel(name: string, qwertz: boolean, simulated: boolean) {
  const n = name.replace(/^Key: /, '');
  if (DE[n] !== undefined) return DE[n];
  const np = /^Number Pad (\d)$/.exec(n); if (np) return np[1];
  if (qwertz && !simulated && US2DE[n] !== undefined) return US2DE[n];
  return n.length > 6 ? n.slice(0, 6) : n;
}

/** Leer beginnen: alles aus – als ungespeicherte Live-Anpassung der aktuellen Szene. */
export function startEmpty(info?: EffectInfo) {
  // nichts mehr von der vorigen Szene übrig → eigener Name statt „Regenbogen · angepasst“
  liveEdit(sc => ({ ...sc, name: 'Eigene Szene', description: undefined, origin: null, layers: [{ ...newLayer('off', info), quick: 'all', name: 'Aus', colors: [] }] }), 0);
}

/* ---------- Farbschemas: eine Szene mit einem Klick umfärben ---------- */
export const SCHEMES: [string, string[]][] = [
  ['RØK1N', ['#00E5FF', '#8A5CFF']], ['Feuer', ['#FF1E00', '#FF7A00', '#FFD000']], ['Ozean', ['#00E5FF', '#2F6BFF', '#0B1E8A']],
  ['Eis', ['#FFFFFF', '#9FE8FF', '#2F6BFF']], ['Wald', ['#0B6B3A', '#38F5B4', '#B6FF00']], ['Synthwave', ['#FF2E88', '#8A5CFF', '#00E5FF']],
  ['Gold', ['#FFC400', '#FF9A1F', '#7A3A00']], ['Sonnenuntergang', ['#FF2E88', '#FF7A00', '#FFC400']], ['Rot', ['#FF1E3C', '#8A0010']],
  ['Lila', ['#B040FF', '#6A3DFF', '#FF2E88']], ['Weiß', ['#FFFFFF', '#CFE8FF']],
];
export async function applyScheme(name: string | null, colors: string[] | null) {
  // nicht ewig auf hängende Live-Anfragen warten
  await Promise.race([chain, new Promise(r => setTimeout(r, 1500))]);
  const s2 = await api.post<AmbientState>('/api/ambient/scheme', { name, colors });
  state = s2; emit();
}
