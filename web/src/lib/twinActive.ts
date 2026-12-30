// Aktiver Rendersatz des digitalen Zwillings – EINE Quelle für alle Ansichten (Ambient, Thermal, Hybrid, Airflow, Explosion, Showcase).
// "default" = mitgelieferter Standard, "variant:<id>" = vorgerenderte Variante, "cache:<key>" = lokal mit Blender gerendert.
import { useEffect, useState } from 'react';
import { useAmbient, ambient } from './ambient';
import { NOCACHE } from '../views/ambient/photoGL';
import { api } from './api';

export type TwinView = 'cinematic' | 'editor' | 'explode' | 'desk';
export interface TwinVariant { id: string; title: string; note: string; config: unknown; pkg: Partial<Record<TwinView, string>> }
let variantsCache: TwinVariant[] | null = null; let variantsP: Promise<TwinVariant[]> | null = null;
export function loadVariants(): Promise<TwinVariant[]> {
  if (variantsCache) return Promise.resolve(variantsCache);
  variantsP ??= fetch('./twin/variants.json', NOCACHE).then(r => r.json()).then((j: { variants: TwinVariant[] }) => (variantsCache = j.variants)).catch(() => (variantsCache = []));
  return variantsP;
}
export function useVariants() {
  const [v, setV] = useState<TwinVariant[] | null>(variantsCache);
  useEffect(() => { if (!v) void loadVariants().then(setV); }, []);
  return v ?? [];
}
const DEFAULT_PKG: Record<TwinView, string> = { cinematic: './photo/case-v1/cinematic/', editor: './photo/case-v1/editor/', explode: './photo/case-v1/explode/', desk: './photo/desk-v2/cinematic/' };
export interface CacheInfo { key: string; views: string[] }

/** Paketpfad für eine Ansicht. `own` = true, wenn der Satz zur aktiven Auswahl gehört; false = Rückfall auf den Standard (z. B. Gesamtansicht einer Variante). */
export function resolvePkg(active: string | undefined, view: TwinView, variants: TwinVariant[], cacheViews?: Record<string, string[]>): { pkg: string; own: boolean } {
  const a = active ?? 'default';
  if (a.startsWith('variant:')) {
    const v = variants.find(x => x.id === a.slice(8));
    if (v?.pkg[view]) return { pkg: v.pkg[view]!, own: true };
    if (v && v.id !== 'default') return { pkg: DEFAULT_PKG[view], own: false };
  }
  if (a.startsWith('cache:')) {
    const key = a.slice(6); const views = cacheViews?.[key];
    if (!views || views.includes(view)) return { pkg: `/twin-cache/${key}/${view}/`, own: true };
    return { pkg: DEFAULT_PKG[view], own: false };
  }
  return { pkg: DEFAULT_PKG[view], own: true };
}

// Welche Ansichten ein lokaler Satz enthält (aus /api/twin), damit fehlende Ansichten sauber auf den Standard zurückfallen
const cacheViews: Record<string, string[]> = {};
let cacheListeners: (() => void)[] = [];
export function setCacheViews(list: { key: string; views: string[] }[]) {
  for (const c of list) cacheViews[c.key] = c.views;
  for (const f of cacheListeners) f();
}

/** Hook: Paket für eine Ansicht gemäß aktiver Auswahl. */
export function useTwinPkg(view: TwinView) {
  const st = useAmbient(); const variants = useVariants();
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick(x => x + 1); cacheListeners.push(f); return () => { cacheListeners = cacheListeners.filter(x => x !== f); }; }, []);
  useEffect(() => { if (!ambient.state) void ambient.reload(); }, []);
  const active = st?.settings.twinActive ?? 'default';
  useEffect(() => {
    if (active.startsWith('cache:') && !cacheViews[active.slice(6)])
      void api.get<{ cache: CacheInfo[] }>('/api/twin').then(r => setCacheViews(r.cache)).catch(() => { /* Standard bleibt */ });
  }, [active]);
  return { ...resolvePkg(active, view, variants, cacheViews), active };
}
/** true, wenn die aktive Auswahl eine Explosionsansicht enthält */
export function hasExplode(active: string, variants: TwinVariant[]) {
  if (active.startsWith('variant:')) return !!variants.find(v => v.id === active.slice(8))?.pkg.explode;
  if (active.startsWith('cache:')) return (cacheViews[active.slice(6)] ?? ['explode']).includes('explode');
  return true;
}

/** Lüfter des Modells (Lage/Richtung/Typ aus dem Manifest) – für Namen und Slot-Zuordnung außerhalb des Zwillings */
const manFansCache = new Map<string, Promise<Record<string, { pos?: string; dir?: string; type?: string; size?: number }>>>();
export function useManFans(pkg: string) {
  const [f, setF] = useState<Record<string, { pos?: string; dir?: string; type?: string; size?: number }> | undefined>();
  useEffect(() => {
    let alive = true;
    if (!manFansCache.has(pkg)) manFansCache.set(pkg, fetch(pkg + 'manifest.json').then(r => r.json()).then(m => m.fans ?? {}).catch(() => ({})));
    void manFansCache.get(pkg)!.then(v => { if (alive) setF(v); });
    return () => { alive = false; };
  }, [pkg]);
  return f;
}
