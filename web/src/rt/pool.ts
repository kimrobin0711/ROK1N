import { RtEngine } from './engine';
import type { Workspace } from './workspace';
import { store } from '../lib/store';

/**
 * Fertig geladene 3D-Ansichten bleiben nach dem Schließen angehalten im Speicher und sind beim nächsten Öffnen sofort da.
 * Angehalten heißt: keine Bilder, keine GPU-Last – nur Grafikspeicher. Der wird freigegeben, nach 15 Minuten
 * ohne Nutzung (läuft ein Spiel: nach einer Minute), bei verlorener Grafikverbindung und ab der dritten Ansicht (die am längsten ungenutzte).
 */
export interface RtView { canvas: HTMLCanvasElement; e: RtEngine; w: Workspace | null }
interface Entry { key: string; view: Promise<RtView>; ready: RtView | null; used: boolean; dead: boolean; t: number }
const MAX = 2, IDLE_MS = 15 * 60_000, GAME_MS = 60_000;
let entries: Entry[] = []; let timer: ReturnType<typeof setInterval> | null = null;

function drop(x: Entry) {
  entries = entries.filter(q => q !== x);
  void x.view.then(v => { v.w?.dispose(); v.e.dispose(); v.canvas.remove(); }).catch(() => { /* nie fertig geworden */ });
}
function sweep() {
  const game = !!store.snapshot?.activeSession, now = Date.now();
  for (const x of [...entries]) if (!x.used && (x.dead || now - x.t > (game ? GAME_MS : IDLE_MS))) drop(x);
  const idle = entries.filter(x => !x.used).sort((a, b) => a.t - b.t); while (idle.length > MAX) drop(idle.shift()!);
  if (!entries.length && timer) { clearInterval(timer); timer = null; }
}
export const rtPool = {
  /** Vorhandene Ansicht übernehmen oder neu laden; reused = war schon fertig geladen */
  acquire(key: string, build: (canvas: HTMLCanvasElement) => Promise<Omit<RtView, 'canvas'>>): { entry: Entry; reused: boolean } {
    const old = entries.find(x => x.key === key && !x.used && !x.dead); if (old) { old.used = true; return { entry: old, reused: !!old.ready }; }
    const canvas = document.createElement('canvas'); canvas.className = 'rt3-gl'; canvas.setAttribute('role', 'img');
    const x: Entry = { key, used: true, dead: false, t: Date.now(), ready: null, view: null as never };
    canvas.addEventListener('webglcontextlost', () => { x.dead = true; });
    (x as { canvas?: HTMLCanvasElement }).canvas = canvas;
    x.view = build(canvas).then(v => (x.ready = { ...v, canvas })); x.view.catch(() => { x.dead = true; entries = entries.filter(q => q !== x); });
    entries.push(x); if (!timer) timer = setInterval(sweep, 10_000); return { entry: x, reused: false };
  },
  canvasOf: (x: Entry) => (x as { canvas?: HTMLCanvasElement }).canvas!,
  /** Ansicht geschlossen: anhalten und behalten (auch wenn sie noch lädt – dann ist sie beim nächsten Mal fertig) */
  release(x: Entry) {
    x.used = false; x.t = Date.now(); rtPool.canvasOf(x).remove();
    void x.view.then(v => { if (x.used) return; v.e.stop(); v.e.onFrame = v.e.onFirstFrame = v.e.onPlayEnd = undefined; }).catch(() => { /* egal */ });
    sweep();
  },
  /** Alles Ungenutzte verwerfen (z. B. nach geänderter Anordnung) */
  clear() { for (const x of [...entries]) if (!x.used) drop(x); },
  size: () => entries.length,
};
export type RtEntry = ReturnType<typeof rtPool.acquire>['entry'];
