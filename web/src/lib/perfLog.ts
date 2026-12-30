// Leistungsmessung auf dem eigenen PC: zeichnet je Sekunde Bildrate der Oberfläche, Zeichendauer des Zwillings,
// CPU-Anteil des RØK1N-Dienstes sowie CPU- und GPU-Auslastung auf – getrennt nach Ansicht. Nur echte Messwerte,
// gespeichert lokal im Browser (höchstens 10 Protokolle), nichts wird übertragen.
import { useEffect, useState } from 'react';
import { store } from './store';
import { twinPerfSnapshot } from './twinPerf';

export interface PerfRow { route: string; secs: number; fps: number; fpsMin: number; twinMs?: number; twinPerSec: number; agentCpu?: number; cpuLoad?: number; gpuLoad?: number }
export interface PerfReport { id: string; label: string; version: string; at: number; secs: number; rows: PerfRow[] }
interface Sample { route: string; fps: number; twinMs?: number; twinPerSec: number; agentCpu?: number; cpuLoad?: number; gpuLoad?: number }

const KEY = 'rok1n.perflog';
let running: { t0: number; samples: Sample[]; label: string; stop: () => void } | null = null;
const subs = new Set<() => void>(); const emit = () => subs.forEach(f => f());
const avg = (v: (number | undefined)[]) => { const x = v.filter((n): n is number => typeof n === 'number' && isFinite(n)); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : undefined; };
const pct = (v: number[], q: number) => { const x = [...v].sort((a, b) => a - b); return x.length ? x[Math.min(x.length - 1, Math.floor(q * x.length))] : 0; };

/** Proben nach Ansicht zusammenfassen (exportiert für Tests) */
export function summarize(samples: Sample[]): PerfRow[] {
  const by = new Map<string, Sample[]>(); for (const s of samples) { const l = by.get(s.route) ?? []; l.push(s); by.set(s.route, l); }
  return [...by.entries()].map(([route, l]) => ({ route, secs: l.length, fps: avg(l.map(x => x.fps)) ?? 0, fpsMin: pct(l.map(x => x.fps), 0.05), twinMs: avg(l.map(x => x.twinMs)),
    twinPerSec: avg(l.map(x => x.twinPerSec)) ?? 0, agentCpu: avg(l.map(x => x.agentCpu)), cpuLoad: avg(l.map(x => x.cpuLoad)), gpuLoad: avg(l.map(x => x.gpuLoad)) }));
}

export const perfLog = {
  get running() { return running ? { secs: Math.round((performance.now() - running.t0) / 1000) } : null; },
  start(label = '') {
    if (running) return; let frames = 0, raf = 0, prev = twinPerfSnapshot(), last = performance.now();
    const tick = () => { frames++; raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick);
    const samples: Sample[] = [];
    const iv = window.setInterval(() => {
      const now = performance.now(), dt = (now - last) / 1000; last = now; const cur = twinPerfSnapshot(); const dd = cur.draws - prev.draws, dm = cur.ms - prev.ms; prev = cur;
      const s = store.snapshot; if (document.hidden || location.pathname === '/settings') { frames = 0; return; }   // Optionen (Bedienung der Messung) nicht mitzählen
      samples.push({ route: location.pathname, fps: frames / dt, twinMs: dd > 0 ? dm / dd : undefined, twinPerSec: dd / dt, agentCpu: s?.self?.cpuPercent, cpuLoad: s?.cpu?.load, gpuLoad: s?.gpus?.[0]?.load });
      frames = 0; emit();
    }, 1000);
    running = { t0: performance.now(), samples, label, stop: () => { clearInterval(iv); cancelAnimationFrame(raf); } }; emit();
  },
  stop(version: string): PerfReport | null {
    if (!running) return null; running.stop(); const r: PerfReport = { id: Math.random().toString(36).slice(2, 9), label: running.label || `Messung ${new Date().toLocaleString('de-DE')}`, version, at: Date.now(), secs: running.samples.length, rows: summarize(running.samples) };
    running = null; const all = [r, ...perfLog.reports()].slice(0, 10); try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* voll */ } emit(); return r;
  },
  reports(): PerfReport[] { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } },
  remove(id: string) { try { localStorage.setItem(KEY, JSON.stringify(perfLog.reports().filter(r => r.id !== id))); } catch { /* egal */ } emit(); },
};
export function usePerfLog() { const [, f] = useState(0); useEffect(() => { const s = () => f(v => v + 1); subs.add(s); const t = setInterval(s, 1000); return () => { subs.delete(s); clearInterval(t); }; }, []); return perfLog; }
