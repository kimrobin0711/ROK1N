import { useSyncExternalStore } from 'react';
import { normalize, type RemoteStatus, type Snapshot, type Status } from './types';

export type ConnState = 'connecting' | 'online' | 'offline' | 'unauthorized';

/** Ringpuffer für Live-Diagramme (clientseitig, ~10 min bei 1 Hz). */
export class Ring {
  readonly t: Float64Array; readonly v: Float32Array; head = 0; size = 0;
  constructor(readonly capacity = 720) { this.t = new Float64Array(capacity); this.v = new Float32Array(capacity); }
  push(t: number, v: number) { this.t[this.head] = t; this.v[this.head] = v; this.head = (this.head + 1) % this.capacity; this.size = Math.min(this.size + 1, this.capacity); }
  /** i = 0 → ältester Wert */
  at(i: number) { const k = (this.head - this.size + i + this.capacity) % this.capacity; return { t: this.t[k], v: this.v[k] }; }
  last() { return this.size ? this.at(this.size - 1) : undefined; }
  stats(sinceMs?: number) {
    let mn = Infinity, mx = -Infinity, sum = 0, n = 0;
    const cutoff = sinceMs ? Date.now() - sinceMs : -Infinity;
    for (let i = 0; i < this.size; i++) { const p = this.at(i); if (p.t < cutoff) continue; mn = Math.min(mn, p.v); mx = Math.max(mx, p.v); sum += p.v; n++; }
    return n ? { min: mn, max: mx, avg: sum / n, n } : undefined;
  }
}

type Listener = () => void;

/** Kennzahlen, die clientseitig als Live-Verlauf gepuffert werden. */
export const LIVE_METRICS: Record<string, (s: Snapshot) => number | undefined> = {
  'cpu.load': s => s.cpu?.load,
  'cpu.temp': s => s.cpu?.packageTemp,
  'cpu.power': s => s.cpu?.power,
  'cpu.clock': s => s.cpu?.maxClock,
  'gpu.load': s => s.gpus[0]?.load,
  'gpu.temp': s => s.gpus[0]?.temp,
  'gpu.hotspot': s => s.gpus[0]?.hotspotTemp,
  'gpu.power': s => s.gpus[0]?.power,
  'gpu.clock': s => s.gpus[0]?.coreClock,
  'gpu.vram': s => s.gpus[0]?.memoryLoad,
  'ram.load': s => s.memory?.load,
  'net.down': s => s.network?.downBps,
  'net.up': s => s.network?.upBps,
  'net.latency': s => s.network?.latencyMs,
  'fps': s => (s.frames?.available ? s.frames.fps : undefined),
  'fps.low1': s => (s.frames?.available ? s.frames.low1 : undefined),
  'frametime': s => (s.frames?.available ? s.frames.frameTimeMs : undefined),
  'power.est': s => s.power?.estimatedTotalW,
  'power.measured': s => s.power?.measuredW,
  'health': s => s.health?.score,
  'disk.read': s => (s.storage.some(d => d.readBps != null) ? s.storage.reduce((a, d) => a + (d.readBps ?? 0), 0) : undefined),
  'disk.write': s => (s.storage.some(d => d.writeBps != null) ? s.storage.reduce((a, d) => a + (d.writeBps ?? 0), 0) : undefined),
};

class Rok1nStore {
  snapshot?: Snapshot;
  conn: ConnState = 'connecting';
  status?: Status;
  remotes = new Map<string, Snapshot>();
  remoteStatus: RemoteStatus[] = [];
  live = new Map<string, Ring>();
  frameTimes = new Ring(600);
  version = 0;
  private listeners = new Set<Listener>();
  private ws?: WebSocket;
  private retry = 0;
  private timer?: number;
  private clientState = { visible: true, readings: false, kind: 'dashboard' as string };
  private lastFrameSeq = -1;

  subscribe = (l: Listener) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getVersion = () => this.version;
  private emit() { this.version++; for (const l of this.listeners) l(); }

  ring(key: string) { let r = this.live.get(key); if (!r) this.live.set(key, (r = new Ring())); return r; }

  ingest(raw: Snapshot) {
    const s = normalize(raw);
    const t = Date.parse(s.timestamp) || Date.now();
    for (const [k, f] of Object.entries(LIVE_METRICS)) { const v = f(s); if (typeof v === 'number' && Number.isFinite(v)) this.ring(k).push(t, v); }
    if (s.frames?.available && s.sequence !== this.lastFrameSeq) {
      this.lastFrameSeq = s.sequence;
      for (const ft of s.frames.recentFrameTimes.slice(-30)) this.frameTimes.push(t, ft);
    }
    this.snapshot = s;
    this.emit();
  }

  setClientState(patch: Partial<typeof this.clientState>) {
    Object.assign(this.clientState, patch);
    this.sendState();
  }
  private sendState() {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'state', ...this.clientState }));
  }

  async connect() {
    window.clearTimeout(this.timer);
    try {
      const r = await fetch('/api/status', { credentials: 'same-origin' });
      if (r.status === 401) { this.conn = 'unauthorized'; this.emit(); return; }
      if (r.ok) { this.status = await r.json(); }
    } catch { this.scheduleReconnect(); return; }
    void this.prefill();
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;
    this.conn = 'connecting'; this.emit();
    ws.onopen = () => { this.retry = 0; this.conn = 'online'; this.sendState(); this.emit(); };
    ws.onmessage = ev => {
      try {
        const m = JSON.parse(ev.data);
        if (m.type === 'snapshot') this.ingest(m.data);
        else if (m.type === 'remote' && m.systemId) { this.remotes.set(m.systemId, normalize(m.data)); this.emit(); }
      } catch { /* ignorieren */ }
    };
    ws.onclose = () => { if (this.ws === ws) { this.conn = 'offline'; this.emit(); this.scheduleReconnect(); } };
    ws.onerror = () => ws.close();
  }

  /** Füllt die Live-Verläufe nach dem (Neu-)Laden aus der Server-Historie (5-s-Auflösung, letzte 10 min). */
  private prefilled = false;
  private async prefill() {
    if (this.prefilled) return; this.prefilled = true;
    const map: Record<string, string> = { 'cpu.load': 'cpu.load', 'cpu.temp': 'cpu.temp', 'cpu.power': 'cpu.power', 'gpu.load': 'gpu.load', 'gpu.temp': 'gpu.temp', 'gpu.hotspot': 'gpu.hotspot', 'gpu.power': 'gpu.power', 'ram.load': 'ram.load', 'net.down': 'net.down', 'net.up': 'net.up', 'net.latency': 'net.latency', 'fps': 'fps', 'fps.low1': 'fps.low1', 'power.est': 'power.est', 'health': 'health' };
    const to = Math.floor(Date.now() / 1000), from = to - 600;
    try {
      const r = await fetch(`/api/history?metric=${Object.keys(map).join(',')}&from=${from}&to=${to}&points=120`);
      if (!r.ok) return;
      const series = await r.json() as { metric: string; points: { t: number; avg: number }[] }[];
      for (const s of series) {
        // Live-Werte, die schon vor der Antwort eingetroffen sind, bleiben erhalten: Historie davor einsortieren
        const key = map[s.metric]; const old = this.ring(key);
        const live = Array.from({ length: old.size }, (_, i) => old.at(i));
        const first = live.length ? live[0].t : Infinity;
        const ring = new Ring(old.capacity);
        for (const p of s.points) if (p.t * 1000 < first) ring.push(p.t * 1000, p.avg);
        for (const p of live) ring.push(p.t, p.v);
        this.live.set(key, ring);
      }
      this.emit();
    } catch { /* ohne Historie weiter */ }
  }

  private scheduleReconnect() {
    this.conn = this.conn === 'unauthorized' ? 'unauthorized' : 'offline';
    this.emit();
    const delay = Math.min(10000, 500 * 2 ** this.retry++);
    this.timer = window.setTimeout(() => this.connect(), delay);
  }

  async refreshStatus() {
    try { const r = await fetch('/api/status'); if (r.ok) { this.status = await r.json(); this.emit(); } } catch { /* offline */ }
  }
}

export const store = new Rok1nStore();

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => store.setClientState({ visible: document.visibilityState === 'visible' }));
}

/** Re-rendert bei jedem neuen Snapshot. */
export function useStore() {
  useSyncExternalStore(store.subscribe, store.getVersion);
  return store;
}
export function useSnapshot() { return useStore().snapshot; }
