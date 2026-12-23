import type { N } from './types';

export const DASH = '—';
export const has = (v: N): v is number => typeof v === 'number' && Number.isFinite(v);

export function num(v: N, digits = 0): string {
  if (!has(v)) return DASH;
  return v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function bytesRate(bps: N): { v: string; u: string } {
  if (!has(bps)) return { v: DASH, u: '' };
  const bits = bps * 8;
  if (bits >= 1e9) return { v: num(bits / 1e9, 2), u: 'Gbit/s' };
  if (bits >= 1e6) return { v: num(bits / 1e6, bits >= 1e8 ? 0 : 1), u: 'Mbit/s' };
  if (bits >= 1e3) return { v: num(bits / 1e3, 0), u: 'kbit/s' };
  return { v: num(bits, 0), u: 'bit/s' };
}

export function diskRate(bps: N): { v: string; u: string } {
  if (!has(bps)) return { v: DASH, u: '' };
  if (bps >= 1e9) return { v: num(bps / 1e9, 2), u: 'GB/s' };
  if (bps >= 1e6) return { v: num(bps / 1e6, 1), u: 'MB/s' };
  if (bps >= 1e3) return { v: num(bps / 1e3, 0), u: 'kB/s' };
  return { v: num(bps, 0), u: 'B/s' };
}

export function bytes(b: N): string {
  if (!has(b)) return DASH;
  const u = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0; let v = b;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${num(v, v >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
}

export function gb(mb: N, digits = 1): string { return has(mb) ? `${num(mb / 1024, digits)} GB` : DASH; }

export function duration(sec: N): string {
  if (!has(sec)) return DASH;
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  if (d > 0) return `${d} T ${h} h ${String(m).padStart(2, '0')} min`;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m > 0) return `${m} min ${String(s).padStart(2, '0')} s`;
  return `${s} s`;
}

export function clock(sec: N): string {
  if (!has(sec)) return DASH;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function mhz(v: N): { v: string; u: string } {
  if (!has(v)) return { v: DASH, u: '' };
  return v >= 1000 ? { v: num(v / 1000, 2), u: 'GHz' } : { v: num(v, 0), u: 'MHz' };
}

export function money(v: N, currency = 'EUR'): string {
  if (!has(v)) return DASH;
  return v.toLocaleString('de-DE', { style: 'currency', currency });
}

export function dateTime(unixOrIso: number | string | undefined): string {
  if (unixOrIso === undefined) return DASH;
  const d = typeof unixOrIso === 'number' ? new Date(unixOrIso * 1000) : new Date(unixOrIso);
  return d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function clamp(v: number, a = 0, b = 1) { return Math.min(b, Math.max(a, v)); }
export function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }

/** Temperatur → Zustand relativ zu konfigurierbaren Grenzen. */
export function tempState(t: N, warn: number, crit: number): 'none' | 'ok' | 'warn' | 'crit' {
  if (!has(t)) return 'none';
  return t >= crit ? 'crit' : t >= warn ? 'warn' : 'ok';
}
