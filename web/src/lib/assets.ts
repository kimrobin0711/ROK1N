// Asset-Versionierung: welcher Modellstand steckt in welchem Bildpaket bzw. im 3D-Modell (assets.json, von tools/assets.py erzeugt)
import { useEffect, useState } from 'react';
export interface AssetInfo { model: string; generated: string; packages: Record<string, { label: string; model: string; sha: string }> }
let cache: Promise<AssetInfo | null> | null = null;
export function loadAssets() { return cache ??= fetch('./photo/assets.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() as Promise<AssetInfo> : null).catch(() => null); }
export function useAssets() { const [a, setA] = useState<AssetInfo | null>(null); useEffect(() => { void loadAssets().then(setA); }, []); return a; }
/** Pakete des Standardmodells, deren Stand vom aktuellen Modell abweicht (Varianten zählen nicht) */
export function staleAssets(a: AssetInfo | null) { return a ? Object.entries(a.packages).filter(([, p]) => p.model !== a.model && p.model !== 'variante').map(([k, p]) => ({ key: k, ...p })) : []; }
