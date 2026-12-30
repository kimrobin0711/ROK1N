import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from '../../lib/api';
import type { AmbientScene, AmbientState } from '../../lib/ambient';
import { TwinPhoto } from './TwinPhoto';
import { useTwinPkg } from '../../lib/twinActive';

/*
 * Szenengalerie: Vorschaubilder aus dem digitalen Zwilling.
 * Die LED-Farben rechnet der Server mit denselben Effekten und derselben Geräteanordnung wie live, aber ohne die Hardware zu berühren.
 * Ein einziger, unsichtbarer Renderer erzeugt die Bilder nacheinander; sie bleiben bis zum Neuladen im Speicher.
 */
const cache = new Map<string, string>();
const queue: { key: string; sc: AmbientScene }[] = [];
const subs = new Set<() => void>();
let version = 0;
const emit = () => { version++; subs.forEach(f => f()); };

function hash(s: string) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
export function shotKey(sc: AmbientScene, st: AmbientState) {
  return `${sc.id}:${hash(JSON.stringify([sc.brightness, sc.layers.map(l => [l.effect, l.enabled, l.colors, l.devices, l.speed, l.size, l.brightness, l.opacity, l.blend, l.metric]), st.settings.strips ?? [], st.devices.length]))}`;
}

/** Vorschaubild einer Szene (undefined, solange es noch berechnet wird) */
export function useSceneShot(sc: AmbientScene, st: AmbientState): string | undefined {
  useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => version);
  const key = shotKey(sc, st);
  const url = cache.get(key);
  useEffect(() => {
    if (cache.has(key) || queue.some(q => q.key === key)) return;
    queue.push({ key, sc }); emit();
  }, [key, sc]);
  return url;
}

export const decodeFrame = (d: Record<string, string>) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Uint8Array.from(atob(v), c => c.charCodeAt(0))]));

/** unsichtbarer Renderer – nur so lange eingehängt, wie die Galerie sichtbar ist */
export function SceneShotRenderer({ st }: { st: AmbientState }) {
  useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => version);
  const desk = useTwinPkg('desk');
  const [job, setJob] = useState<{ key: string; frame: Record<string, Uint8Array> } | null>(null);
  const jobRef = useRef(job); jobRef.current = job;
  const busy = useRef(false);
  useEffect(() => {
    if (busy.current || job || !queue.length) return;
    const next = queue[0]; busy.current = true;
    api.post<{ frames: Record<string, string>[] }>('/api/ambient/sceneframe', { scene: next.sc, t: [4.2] })
      .then(r => { setJob({ key: next.key, frame: decodeFrame(r.frames[0] ?? {}) }); })
      .catch(() => { queue.shift(); emit(); })
      .finally(() => { busy.current = false; });
  });
  const onDrawn = (cv: HTMLCanvasElement) => {
    const j = jobRef.current; if (!j) return;
    const c = document.createElement('canvas'); c.width = 560; c.height = Math.round(560 * cv.height / Math.max(1, cv.width));
    c.getContext('2d')!.drawImage(cv, 0, 0, c.width, c.height);
    cache.set(j.key, c.toDataURL('image/jpeg', 0.84));
    const i = queue.findIndex(q => q.key === j.key); if (i >= 0) queue.splice(i, 1);
    setJob(null); emit();
  };
  if (!job) return null;
  return (
    <div aria-hidden="true" style={{ position: 'fixed', left: 0, top: 0, width: 760, height: 380, opacity: 0.01, pointerEvents: 'none', zIndex: -1 }}>
      <TwinPhoto st={st} pkg={desk.pkg} label="" fill frame={job.frame} onDrawn={onDrawn} ledGain={1.35} studio={1.3} />
    </div>
  );
}
