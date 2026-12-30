// Lüftergruppen: mehrere physische Lüfter können an einem Drehzahlsensor hängen (Splitter, Hub, AIO-Kabelbaum).
// Alle Lüfter einer Gruppe drehen in der Darstellung mit dem gemeinsamen Wert – angezeigt wird er als gemeinsamer
// Sensorwert, nie als unabhängig gemessene Einzeldrehzahl. Es wird nur angezeigt, nichts gesteuert.
import { has, num } from './format';

/** Lüfterplätze des Modells: 0/1 seitlich (Ansaugen), 3 hinten, 4/5 Radiator oben */
export const FAN_SLOTS = [0, 1, 3, 4, 5] as const;
export const SLOT_NAME: Record<number, string> = { 0: 'Seite oben', 1: 'Seite unten', 3: 'Hinten', 4: 'Radiator hinten', 5: 'Radiator vorne' };

export interface TwinFan {
  rpm?: number; label: string;
  /** Sensorkennung (Name des Anschlusses) – gleiche Kennung = gleiche Gruppe */
  key: string;
  /** auto = aus der Anschlussreihenfolge angenommen (unbestätigt), mine = vom Benutzer zugeordnet */
  src: 'auto' | 'mine';
  /** Anzahl der Lüfter am selben Sensor (1 = eigener Sensor) */
  group: number;
  /** erster Lüfter der Gruppe – trägt das Gruppenschild */
  lead: boolean;
  /** Plätze derselben Gruppe */
  members: number[];
}
export type FanSlots = Partial<Record<number, TwinFan>>;
export interface TwinFans { front: TwinFan[]; rear: TwinFan[]; top: TwinFan[]; slots: FanSlots }

interface Header { name: string; rpm?: number }

/**
 * Automatische Annahme: Gehäuselüfter-Plätze (Seite oben, Seite unten, hinten) bekommen die aktiven Gehäuse-
 * Anschlüsse in Reihenfolge. Gibt es weniger aktive Anschlüsse als Plätze, hängen die übrigen Plätze am letzten
 * aktiven Anschluss (typisch: Gehäuse-Hub an einem SYS_FAN). Die Radiatorlüfter hängen am CPU-Lüfteranschluss.
 * Alles bleibt „unbestätigt“, bis der Benutzer die Zuordnung übernimmt oder ändert.
 */
export function autoFanSlots(caseHeaders: Header[], cpuFan?: Header, aio = true): FanSlots {
  const out: FanSlots = {}; const act = caseHeaders.filter(h => has(h.rpm) && h.rpm! > 0);
  const mk = (h: Header): TwinFan => ({ rpm: h.rpm, label: h.name, key: h.name.toLowerCase(), src: 'auto', group: 1, lead: true, members: [] });
  if (act.length) [0, 1, 3].forEach((slot, i) => { out[slot] = mk(act[Math.min(i, act.length - 1)]); });
  if (cpuFan && aio) { out[4] = mk(cpuFan); out[5] = mk(cpuFan); }
  return finalize(out);
}

/** Vom Benutzer zugeordnete Sensoren ersetzen die Annahme je Platz; danach werden die Gruppen neu gebildet. */
export function applyFanOverrides(slots: FanSlots, ov: Partial<Record<number, { rpm?: number; label: string; key: string }>>): FanSlots {
  const out: FanSlots = { ...slots };
  for (const [k, v] of Object.entries(ov)) if (v) out[+k] = { ...v, src: 'mine', group: 1, lead: true, members: [] };
  return finalize(out);
}

function finalize(s: FanSlots): FanSlots {
  const by = new Map<string, number[]>();
  for (const n of FAN_SLOTS) { const f = s[n]; if (f) by.set(f.key, [...(by.get(f.key) ?? []), n]); }
  const out: FanSlots = {};
  for (const n of FAN_SLOTS) { const f = s[n]; if (!f) continue; const m = by.get(f.key)!; out[n] = { ...f, group: m.length, lead: m[0] === n, members: m }; }
  return out;
}

export function toTwinFans(s: FanSlots): TwinFans {
  const pick = (ns: number[]) => ns.map(n => s[n]).filter((f): f is TwinFan => !!f);
  // Listen für Übersichten; platzgenaue Zuordnung immer über `slots`
  return { front: pick([0, 1]), rear: pick([3]), top: pick([4, 5]), slots: s };
}

/** Kurzwert für Schilder: gemeinsame Werte sind als solche gekennzeichnet */
export function fanValue(f?: { rpm?: number; group?: number }): string {
  if (!f || !has(f.rpm)) return 'keine Drehzahl';
  return (f.group ?? 1) > 1 ? `${num(f.rpm)} U/min · gemeinsam` : `${num(f.rpm)} U/min`;
}

/** Gruppen für Übersichten: je Sensor eine Zeile mit den angeschlossenen Plätzen */
export function fanGroups(s: FanSlots): { key: string; label: string; rpm?: number; slots: number[]; src: 'auto' | 'mine' }[] {
  const seen = new Set<string>(); const out: { key: string; label: string; rpm?: number; slots: number[]; src: 'auto' | 'mine' }[] = [];
  for (const n of FAN_SLOTS) { const f = s[n]; if (!f || seen.has(f.key)) continue; seen.add(f.key);
    out.push({ key: f.key, label: f.label, rpm: f.rpm, slots: f.members, src: f.members.every(m => s[m]?.src === 'mine') ? 'mine' : 'auto' }); }
  return out;
}
