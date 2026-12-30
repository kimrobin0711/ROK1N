// Live-Werte je Bauteil der Explosionsansicht – aus derselben Bauteilliste wie Thermal Vision (nur echte Messwerte).
import { has, num } from './format';
import type { XTele } from '../views/ambient/ExplodedView';
interface P { id: string; label: string; temp?: number; load?: number; measured: boolean; rows: [string, string][] }
interface F { rpm?: number; label: string; group?: number; lead?: boolean }
export interface XScene { parts: P[]; twinFans: { front: F[]; rear: F[]; top: F[] } }

export function makeXTele(scene: XScene | undefined): (g: string) => XTele | null {
  const by = (id: string) => scene?.parts.find(p => p.id === id);
  const head = (p?: P) => (p?.measured && has(p.temp) ? `${num(p.temp, 1)} °C` : undefined);
  // Lüfter am selben Sensor: eine Zeile mit gemeinsamem Wert statt scheinbar getrennter Einzelwerte
  const fans = (all: F[]): XTele => { const fs = all.filter(f => f.lead !== false);
    return { rows: fs.length ? fs.map((f, i) => [`${f.label || `Lüfter ${i + 1}`}${(f.group ?? 1) > 1 ? ` (${f.group} Lüfter, gemeinsam)` : ''}`, has(f.rpm) ? `${num(f.rpm)} U/min` : 'kein Drehzahlsignal']) : [['Drehzahl', 'kein Sensor zugeordnet']],
      measured: false, headline: fs.some(f => has(f.rpm)) ? fs.filter(f => has(f.rpm)).map(f => `${num(f.rpm)} U/min`).join(' · ') : undefined }; };
  const merge = (ids: string[], main?: string): XTele | null => {
    const ps = ids.map(by).filter(Boolean) as P[]; if (!ps.length) return null; const m = main ? by(main) : ps[0];
    const rows: [string, string][] = ps.length === 1 ? ps[0].rows : ps.flatMap(p => p.rows.map(([k, v]) => [`${p.label} · ${k}`, v] as [string, string]));
    return { rows, temp: m?.measured ? m.temp : undefined, measured: !!m?.measured && has(m.temp), headline: head(m) };
  };
  return (g: string) => {
    if (!scene) return null;
    switch (g) {
      case 'gpu': return merge(['gpu']);
      case 'cpu': { const t = merge(['cpu', 'cooler'], 'cpu'); return t && { ...t, headline: t.headline ? `CPU ${t.headline}` : undefined }; }
      case 'ram': { const ids = scene.parts.filter(p => p.id.startsWith('ram')).map(p => p.id); return merge(ids, ids[0]); }
      case 'board': return merge(['board', 'vrm', 'chipset', 'nvme0', 'nvme1'].filter(by), by('board')?.measured ? 'board' : 'chipset');
      case 'radiator': return merge(['radiator']);
      case 'psu': return merge(['psu']);
      case 'intake': return fans(scene.twinFans.front);
      case 'rear': return fans(scene.twinFans.rear);
      case 'radfans': return fans(scene.twinFans.top);
      default: return null;
    }
  };
}
