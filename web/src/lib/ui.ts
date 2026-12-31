import { useSyncExternalStore } from 'react';
import { api } from './api';
import { applyTheme, themeById } from './themes';
import type { LayoutProfile } from '../widgets/layout';
import { DEFAULT_PROFILES } from '../widgets/defaults';
import { DEFAULT_COCKPIT, type CockpitConfig } from './cockpit';

export interface UiSettings {
  theme: string;
  glow: number;              // 0..1.5 – Helligkeit leuchtstarker Elemente
  fpsCap: number;            // 0 = Bildschirmrate, sonst 30/60/120
  effects: 'full' | 'reduced' | 'minimal';
  reduceWhileGaming: boolean;
  sounds: boolean;
  soundVolume: number;
  oled: { pixelShift: boolean; shiftMinutes: number; dimAfterMin: number; dimLevel: number; screensaverAfterMin: number; hideStaticAfterMin: number };
  profiles: LayoutProfile[];
  activeProfile: string;
  screenBindings: Record<string, string>; // "5120x1440" → Profil-ID
  overlay: { style: 'bar' | 'stack' | 'minimal' | 'table'; scale: number; opacity: number; items: string[]; colors?: 'classic' | 'theme' };
  stealth: { items: string[] };
  energyPeriod: 'day' | 'week' | 'month' | 'year';
  bootAnimation: boolean;
  /** Dynamic Cockpit Engine: automatische Zustände, Nachtmodus */
  cockpit: CockpitConfig;
  /** Module der Cockpit-Flügel je Zustand (Widget-Typen aus der Registry) */
  wings: { idle: [string[], string[]]; gaming: [string[], string[]]; workload: [string[], string[]] };
  /** Immersive Mode: Navigation blendet sich nach n Sekunden ohne Mausbewegung aus */
  immersive: { navHideSec: number; content: 'cockpit' | 'grid' };
}

export const DEFAULT_UI: UiSettings = {
  theme: 'rok1n', glow: 1, fpsCap: 60, effects: 'full', reduceWhileGaming: true, sounds: false, soundVolume: 0.35,
  oled: { pixelShift: true, shiftMinutes: 3, dimAfterMin: 10, dimLevel: 0.35, screensaverAfterMin: 30, hideStaticAfterMin: 0 },
  profiles: DEFAULT_PROFILES, activeProfile: 'auto', screenBindings: {},
  overlay: { style: 'table', colors: 'classic', scale: 1, opacity: 0.85, items: ['clock', 'gpuTemp', 'gpu', 'gpuClock', 'vram', 'vramClock', 'gpuFans', 'cpuTemp', 'cpu', 'cpuClock', 'cpuPower', 'ram', 'fps', 'low1', 'frametime', 'ftGraph'] },
  stealth: { items: ['core', 'cpu', 'gpu', 'ram', 'net', 'fps', 'alerts'] },
  energyPeriod: 'day',
  bootAnimation: true,
  cockpit: DEFAULT_COCKPIT,
  wings: {
    idle: [['ram', 'storage'], ['power', 'network']],
    gaming: [['fps', 'session'], ['power', 'fans']],
    workload: [['processes', 'ram'], ['power', 'storage']],
  },
  immersive: { navHideSec: 2.5, content: 'cockpit' },
};

const KEY = 'rok1n.ui.v1';
let current: UiSettings = load();
let version = 0;
const listeners = new Set<() => void>();
let saveTimer: number | undefined;

function load(): UiSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return merge(JSON.parse(raw));
  } catch { /* privater Modus */ }
  return structuredClone(DEFAULT_UI);
}

function merge(p: Partial<UiSettings>): UiSettings {
  const d = structuredClone(DEFAULT_UI);
  const r = { ...d, ...p, oled: { ...d.oled, ...(p.oled ?? {}) }, overlay: { ...d.overlay, ...(p.overlay ?? {}) }, stealth: { ...d.stealth, ...(p.stealth ?? {}) },
    cockpit: { ...d.cockpit, ...(p.cockpit ?? {}) }, wings: { ...d.wings, ...(p.wings ?? {}) }, immersive: { ...d.immersive, ...(p.immersive ?? {}) } };
  if (!Array.isArray(r.profiles) || r.profiles.length === 0) r.profiles = d.profiles;
  // Neue Standardprofile ergänzen, ohne eigene zu überschreiben
  for (const def of d.profiles) if (!r.profiles.some(x => x.id === def.id)) r.profiles.push(def);
  return r;
}

/** Noch nicht beim Dienst angekommene Änderungen: überstehen Neuladen und Schließen, statt vom älteren Serverstand überschrieben zu werden */
const DIRTY = KEY + '.dirty';
const dirty = { get: () => { try { return localStorage.getItem(DIRTY) === '1'; } catch { return false; } }, set: (v: boolean) => { try { if (v) localStorage.setItem(DIRTY, '1'); else localStorage.removeItem(DIRTY); } catch { /* egal */ } } };
/** In dieser Sitzung (oder kurz vor dem Neuladen) geändert: Eine noch unterwegs befindliche ältere Serverantwort darf das nicht mehr überschreiben. */
let touched = dirty.get();
function push() { window.clearTimeout(saveTimer); const v = version; api.put('/api/ui', current).then(() => { if (v === version) dirty.set(false); }).catch(() => { /* offline: lokal gespeichert, wird beim nächsten Start übertragen */ }); }

export const ui = {
  get: () => current,
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  version: () => version,
  set(patch: Partial<UiSettings> | ((u: UiSettings) => Partial<UiSettings>)) {
    const p = typeof patch === 'function' ? patch(current) : patch;
    current = { ...current, ...p };
    version++;
    applyTheme(themeById(current.theme), current.glow);
    try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* ignore */ }
    window.clearTimeout(saveTimer);
    dirty.set(true); touched = true; saveTimer = window.setTimeout(push, 800);
    for (const l of listeners) l();
  },
  /** Serverseitige UI-Einstellungen übernehmen (gleiche Einstellungen in Desktop-App und Browser). */
  hydrate(server: Partial<UiSettings> | undefined) {
    if (dirty.get()) push();   // lokaler Stand ist neuer
    if (!touched && server && Object.keys(server).length > 0) { current = merge(server); version++; for (const l of listeners) l(); }
    applyTheme(themeById(current.theme), current.glow);
  },
};

export function useUi(): UiSettings {
  useSyncExternalStore(ui.subscribe, ui.version);
  return current;
}

export const screenKey = () => `${Math.round(screen.width * devicePixelRatio)}x${Math.round(screen.height * devicePixelRatio)}`;
