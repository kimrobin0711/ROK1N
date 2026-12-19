import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from './api';

/* AMBIENT STUDIO – Datentypen und Live-Zustand */

export interface GradStop { value: number; color: string }
export interface AmbientLayer {
  id: string; name: string; effect: string; enabled: boolean; solo: boolean; opacity: number; blend: string; devices?: string[] | null;
  colors: string[]; speed: number; size: number; direction: number; brightness: number;
  metric?: string | null; stops?: GradStop[] | null; display: 'fill' | 'bar'; smoothing: number;
  paint?: Record<string, Record<string, string>> | null;
}
export interface AmbientScene { id: string; name: string; builtin: boolean; description?: string | null; brightness: number; layers: AmbientLayer[] }
export interface Placement { x: number; y: number; w: number; h: number; enabled: boolean }
export interface Zone { name: string; kind: string; start: number; count: number; matrixWidth: number; matrixHeight: number }
/** [index, name, zone, u, v] */
export type Led = [number, string, string, number, number];
export interface Device {
  id: string; providerId: string; name: string; vendor?: string; description?: string; type: string; simulated: boolean; directCapable: boolean;
  support: 'Full' | 'Partial' | 'Unsupported' | 'Untested'; supportNote?: string; mirrorNote?: string; maxFps: number; hasBrightness: boolean;
  modes: string[]; activeMode?: string; zones: Zone[]; leds: Led[]; placement: Placement; inCase: boolean;
}
export interface Provider { id: string; name: string; simulated: boolean; state: string; message?: string; version?: string; devices: number; writeMs: number }
export interface EffectInfo { id: string; name: string; category: string; description: string; minColors: number; maxColors: number; speed: boolean; size: boolean; direction: boolean }
export interface Metric { key: string; label: string; unit: string; min: number; max: number; value?: number | null }
export interface AmbientSettings {
  enabled: boolean; openRgbEnabled: boolean; openRgbHost: string; openRgbPort: number; simulationEnabled: boolean; fps: number; brightness: number; reduceWhileGaming: boolean;
  activeScene: string; autoGameEnabled: boolean; autoGameScene: string; alertPulse: boolean; nightEnabled: boolean; nightFrom: number; nightTo: number; nightScene: string; bootOnEnable: boolean;
}
export interface AmbientState {
  available: boolean; demo: boolean; settings: AmbientSettings; effective: { scene: string; reason: string };
  providers: Provider[]; openRgbRunning: boolean; conflicts: string[]; devices: Device[]; scenes: AmbientScene[]; effects: EffectInfo[]; metrics: Metric[];
}
export interface Frame { t: number; scene?: string; reason?: string; fps?: number; frameMs?: number; colors: Record<string, Uint8Array> }

export const SUPPORT_LABEL: Record<Device['support'], string> = {
  Full: 'Vollständig unterstützt', Partial: 'Teilweise unterstützt', Unsupported: 'Nicht unterstützt', Untested: 'Noch nicht getestet',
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
