/*
 * Diagnose-Scan der Thermal Vision: bewertet ausschließlich vorhandene Messwerte (Temperatur relativ zur Bauteilgrenze,
 * Verlauf der letzten Minute, Lüfterdrehzahl). Kein Belastungstest, keine Hardwareprüfung, nichts wird geschätzt.
 */
export type DiagLevel = 'ok' | 'note' | 'warn' | 'none';
export interface DiagPart { id: string; label: string; temp?: number; measured: boolean; flag?: string; limit?: number; hist?: { t: number; v: number }[] }
export interface DiagFan { id: string; label: string; rpm?: number; sensor?: string }
export interface DiagItem { id: string; label: string; level: DiagLevel; text: string }

const ok = (v?: number): v is number => typeof v === 'number' && isFinite(v);
const f1 = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

/** Anstieg in der letzten Minute (nur wenn mindestens 30 s Verlauf vorliegen). */
export function trend(hist: { t: number; v: number }[] | undefined, now: number): { delta: number; secs: number } | null {
  if (!hist || hist.length < 2) return null;
  const w = hist.filter(p => now - p.t <= 60_000); if (w.length < 2) return null;
  const secs = (w[w.length - 1].t - w[0].t) / 1000; if (secs < 30) return null;
  return { delta: w[w.length - 1].v - w[0].v, secs };
}

export function diagnosePart(p: DiagPart, now: number): DiagItem {
  if (!p.measured || !ok(p.temp)) return p.flag
    ? { id: p.id, label: p.label, level: 'none', text: 'Sensor unbestätigt – nicht bewertet' }
    : { id: p.id, label: p.label, level: 'none', text: 'Kein Sensor – nicht bewertet' };
  let level: DiagLevel = 'ok'; let text = `${f1(p.temp)} °C`;
  if (ok(p.limit) && p.limit > 0) {
    const r = p.temp / p.limit; const pc = Math.round(r * 100);
    if (r >= 0.95) { level = 'warn'; text += ` · ${pc} % der Grenze – sehr nah am Grenzwert`; }
    else if (r >= 0.85) { level = 'note'; text += ` · ${pc} % der Grenze – erhöht`; }
    else text += ` · ${pc} % der Grenze`;
  }
  const tr = trend(p.hist, now);
  if (tr && tr.delta >= 8) { if (level === 'ok') level = 'note'; text += ` · steigt (+${f1(tr.delta)} °C in ${Math.round(tr.secs)} s)`; }
  else if (tr && Math.abs(tr.delta) < 1.5) text += ' · stabil';
  return { id: p.id, label: p.label, level, text };
}

export function diagnoseFan(f: DiagFan): DiagItem {
  if (!ok(f.rpm)) return { id: f.id, label: f.label, level: 'none', text: 'Keine Drehzahl zugeordnet – nicht bewertet' };
  if (f.rpm <= 0) return { id: f.id, label: f.label, level: 'note', text: 'Steht (0 U/min) – bei Lüftern mit Stillstand im Leerlauf normal' };
  return { id: f.id, label: f.label, level: 'ok', text: `${Math.round(f.rpm).toLocaleString('de-DE')} U/min${f.sensor ? '' : ' · Zuordnung nach Anschlussreihenfolge'}` };
}

export function diagnose(parts: DiagPart[], fans: DiagFan[], now = Date.now()) {
  const items = [...parts.map(p => diagnosePart(p, now)), ...fans.map(diagnoseFan)];
  const count = (l: DiagLevel) => items.filter(i => i.level === l).length;
  return { items, ok: count('ok'), note: count('note'), warn: count('warn'), none: count('none'), at: now };
}

/** Sensoren der CPU selbst (Package, Tctl/Tdie, Kerne, CCD) – dürfen nicht als Pumpe/Kühlmittel erscheinen */
export function isCpuSensor(r: { id: string; hardware: string; hardwareType?: string; name: string }) {
  return /^\/(amdcpu|intelcpu)\//i.test(r.id) || /^cpu$/i.test(r.hardwareType ?? '') || /tctl|tdie|ccd|cpu package|core \(|core max|core average|^cpu\b|cpu socket/i.test(r.name);
}

