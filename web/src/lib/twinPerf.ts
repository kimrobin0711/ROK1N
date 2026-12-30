// Messbarer Ressourcenbedarf der Zwillingsansichten: Zeichendauer (CPU-seitig), Neuzeichnungen pro Sekunde,
// geschätzter Texturspeicher. Gezeichnet wird nur bei Änderung; beim Spielen höchstens 10-mal pro Sekunde.
import { createContext, useEffect, useState } from 'react';
/** Obergrenze der Bildrate für alle Zwillingsansichten darunter (Showcase/Präsentationsmodus); undefiniert = unbegrenzt */
export const TwinFpsContext = createContext<number | undefined>(undefined);

interface Inst { name: string; texBytes: number; draws: number; ms: number; lastDraw: number }
const insts = new Map<number, Inst>(); let nextId = 1;
const total = { draws: 0, ms: 0, maxTex: 0, maxMs: 0 };
export const twinPerf = {
  register(name: string, texBytes: number) { const id = nextId++; insts.set(id, { name, texBytes, draws: 0, ms: 0, lastDraw: 0 }); let t = 0; for (const i of insts.values()) t += i.texBytes; total.maxTex = Math.max(total.maxTex, t); return id; },
  unregister(id: number) { insts.delete(id); },
  draw(id: number, ms: number) { const i = insts.get(id); if (!i) return; i.draws++; i.ms += ms; i.lastDraw = performance.now(); total.draws++; total.ms += ms; total.maxMs = Math.max(total.maxMs, ms); },
  /** Beim Spielen ruhiger: mindestens 100 ms zwischen zwei Bildern */
  allow(id: number, gaming: boolean) { const i = insts.get(id); return !i || !gaming || performance.now() - i.lastDraw >= 100; },
};

export interface TwinPerfStats { views: number; texMb: number; drawsPerSec: number; avgMs: number; totalDraws: number; totalAvgMs: number; maxMs: number; maxTexMb: number }
export function useTwinPerf(): TwinPerfStats {
  const [st, setSt] = useState<TwinPerfStats>(() => ({ views: 0, texMb: 0, drawsPerSec: 0, avgMs: 0, ...tot() }));
  useEffect(() => {
    let prev = snap(); const t = setInterval(() => {
      const cur = snap(); const dd = cur.draws - prev.draws, dm = cur.ms - prev.ms, dt = (cur.t - prev.t) / 1000; prev = cur;
      setSt({ views: insts.size, texMb: cur.tex / 1048576, drawsPerSec: dt > 0 ? dd / dt : 0, avgMs: dd > 0 ? dm / dd : 0, ...tot() });
    }, 1000);
    return () => clearInterval(t);
  }, []);
  return st;
}
function snap() { let draws = 0, ms = 0, tex = 0; for (const i of insts.values()) { draws += i.draws; ms += i.ms; tex += i.texBytes; } return { draws, ms, tex, t: performance.now() }; }
function tot() { return { totalDraws: total.draws, totalAvgMs: total.draws ? total.ms / total.draws : 0, maxMs: total.maxMs, maxTexMb: total.maxTex / 1048576 }; }

/** Zähler aller geöffneten Zwillingsansichten (für die Leistungsmessung) */
export function twinPerfSnapshot() { return { draws: total.draws, ms: total.ms }; }   // fortlaufend, unabhängig vom Schließen einzelner Ansichten
