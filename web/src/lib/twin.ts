/*
 * Digitaler Zwilling – gemeinsame Hardware-Definitionen (public/twin/registry.json).
 * Eine Quelle für Modell, Asset-Paket, Beleuchtungsart und Sensorzuordnung; alle Ansichten fragen hier nach.
 */
import { useEffect, useState } from 'react';

export interface TwinComponent {
  id: string; kind: string; vendor: string; model: string; match: string[];
  sizeMm?: number[]; views?: Record<string, string>; layers?: Record<string, string>;
  lighting?: { type: string; leds?: number; zones?: string[]; note?: string; mapping?: string; source?: string };
  sensors?: string[]; contains?: string[]; status: 'ready' | 'planned';
}
export interface TwinRegistry { version: number; components: TwinComponent[] }

let cache: Promise<TwinRegistry> | null = null;
export function loadTwin(): Promise<TwinRegistry> {
  return cache ??= fetch('./twin/registry.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<TwinRegistry>; }).catch(e => { cache = null; throw e; });
}
/** Passendes Modell für ein erkanntes Gerät (Name, Typ) – oder undefined. Nur Modelle mit fertigen Assets zählen als „ready“. */
export function matchTwin(reg: TwinRegistry, name: string, kind: string): TwinComponent | undefined {
  return reg.components.find(c => c.kind === kind && c.match.length > 0 && c.match.every(m => new RegExp(m, 'i').test(name)))
    ?? reg.components.find(c => c.kind === kind && c.match.some(m => new RegExp(m, 'i').test(name)));
}
export function useTwin(): TwinRegistry | undefined { return useTwinState().reg; }
/** Registry samt Fehlerzustand – damit eine Ansicht nicht endlos „wird geladen“ zeigt. */
export function useTwinState(): { reg?: TwinRegistry; error?: string } {
  const [st, setSt] = useState<{ reg?: TwinRegistry; error?: string }>({});
  useEffect(() => { let a = true; loadTwin().then(x => a && setSt({ reg: x }), e => a && setSt({ error: (e as Error).message })); return () => { a = false; }; }, []);
  return st;
}

/** Zonenfarbe aus den echten LED-Farben: LEDs der passenden Zone (Name) mitteln; sonst nach Lage (links/rechts). null = keine LED → aus. */
export function zoneColors(dev: { leds: [number, string, string, number, number, ...unknown[]][] } | undefined, rgb: Uint8Array | undefined,
  zones: { match?: string[]; side?: 'left' | 'right' | null; controllable?: boolean }[]): (number[] | null)[] {
  return zones.map(z => {
    if (!dev || !rgb || z.controllable === false) return null;
    const rx = (z.match ?? []).map(m => new RegExp(m, 'i'));
    let leds = dev.leds.filter(l => rx.some(r => r.test(l[2]) || r.test(l[1])));
    if (!leds.length && z.side) leds = dev.leds.filter(l => z.side === 'left' ? l[3] < 0.5 : l[3] >= 0.5);
    if (!leds.length) return null;
    const s = [0, 0, 0]; let n = 0;
    for (const l of leds) { const i = l[0] * 3; if (i + 2 >= rgb.length) continue; s[0] += rgb[i]; s[1] += rgb[i + 1]; s[2] += rgb[i + 2]; n++; }
    return n ? s.map(v => Math.round(v / n)) : null;
  });
}
/** LED-Indizes einer Zone (für Auswahl und Einfärben im Editor). */
export function zoneLeds(dev: { leds: [number, string, string, number, number, ...unknown[]][] }, z: { match?: string[]; side?: 'left' | 'right' | null }): number[] {
  const rx = (z.match ?? []).map(m => new RegExp(m, 'i'));
  let leds = dev.leds.filter(l => rx.some(r => r.test(l[2]) || r.test(l[1])));
  if (!leds.length && z.side) leds = dev.leds.filter(l => z.side === 'left' ? l[3] < 0.5 : l[3] >= 0.5);
  return leds.map(l => l[0]);
}

type DevLike = { id: string; type: string; inCase: boolean; zones: { name: string; start: number; count: number }[]; leds: [number, string, string, number, number, number?, number?, ...unknown[]][] };
export interface FanSlot { dev: DevLike; leds: number[]; ring: number[]; /** keine eigene Zuordnung – zeigt die Farben der zugeordneten Kette mit */ assumed?: boolean }
export type ManFans = Record<string, { pos?: string; dir?: string; type?: string; size?: number }> | undefined;
/** Slots des Modells: 0–2 Ansaugung (seitlich bzw. vorne), 3 hinten, 4–6 oben/Radiator, 6 auch Kühlerlüfter.
 *  Aus der Lüfter-Einrichtung zugeordnet (nur beleuchtete Lüfter des aktiven Modells); ohne Einrichtung der Reihe nach. */
export function fanSlots(st: { devices: DevLike[]; settings: { fanChannels: { deviceId: string; zone: string; fanCount: number; mirrored: boolean; position: string }[] } }, present?: ManFans): (FanSlot | null)[] {
  const out: (FanSlot | null)[] = Array.from({ length: 7 }, (): FanSlot | null => null);
  const lit = present ? Object.keys(present).map(Number).filter(n => present[String(n)]?.type !== 'minimal').sort((x, y) => x - y) : [0, 1, 3, 4, 5];
  const grp = (n: number) => present?.[String(n)]?.pos === 'cooler' ? 'cooler' : n <= 2 ? 'side' : n === 3 ? 'rear' : 'top';
  const slotOf: Record<string, number[]> = { side: [], rear: [], top: [], cooler: [] };
  for (const n of lit) slotOf[grp(n)].push(n);
  const used: Record<string, number> = {};
  for (const c of st.settings.fanChannels) {
    const d = st.devices.find(x => x.id === c.deviceId); const z = d?.zones.find(q => q.name === c.zone); if (!d || !z) continue;
    for (let fi = 0; fi < Math.max(1, c.fanCount); fi++) {
      let pos = c.position === 'radiator' ? 'top' : c.position in slotOf ? c.position : 'side';   // Front/Unten → Ansauglüfter
      if (pos === 'top' && !slotOf.top.length && slotOf.cooler.length) pos = 'cooler';
      const k = used[pos] ?? 0; used[pos] = k + 1; let g: number | undefined = slotOf[pos][k];
      // Mehr Lüfter in der Kette als Plätze dieser Position: weitere Lüfter derselben Kette auf den nächsten freien Platz
      // (z. B. der hintere Lüfter am Ende der Seitenlüfter-Kette) statt sie unbeleuchtet zu lassen
      if (g == null) g = ['rear', 'top', 'side', 'cooler'].flatMap(q => slotOf[q]).find(n => out[n] == null && !Object.entries(used).some(([q, c]) => q !== pos && slotOf[q].slice(0, c).includes(n)));
      if (g == null) continue;
      const ls = d.leds.filter(l => l[0] >= z.start && l[0] < z.start + z.count && (c.mirrored || l[5] === fi));
      out[g] = { dev: d, leds: ls.map(l => l[0]), ring: ls.map(l => l[6] ?? -1) };
    }
  }
  if (!out.some(x => x != null)) {
    const fd = st.devices.filter(d => d.inCase && d.leds.some(l => (l[6] ?? -1) >= 0) || d.type === 'Fan');
    const order = lit; let k = 0;
    for (const d of fd) {
      const byFan = d.leds.some(l => (l[5] ?? -1) >= 0); const nf = byFan ? Math.max(1, ...d.leds.map(l => (l[5] ?? 0) + 1)) : Math.max(1, d.zones.length);
      for (let fi = 0; fi < nf && k < order.length; fi++, k++) {
        const ls = byFan ? d.leds.filter(l => (l[5] ?? 0) === fi) : d.leds.filter(l => { const z = d.zones[fi]; return z && l[0] >= z.start && l[0] < z.start + z.count; });
        out[order[k]] = { dev: d, leds: ls.map(l => l[0]), ring: ls.map(l => l[6] ?? -1) };
      }
    }
  }
  // Beleuchtete Plätze ohne eigene Zuordnung zeigen die Farben der zugeordneten Kette mit (die Lüfter sind meist durchgeschleift);
  // sie sind damit ausdrücklich keine eigene, unabhängig steuerbare Zone
  const src = out.find(x => x != null); if (src) for (const n of lit) if (out[n] == null) out[n] = { ...src, assumed: true };
  return out;
}
/** Farbe je Ringsegment (0 = oben, im Uhrzeigersinn): LED mit der nächstgelegenen Ringposition, sonst nach Reihenfolge. */
export function segmentColors(slot: FanSlot | null, rgb: Uint8Array | undefined, nseg: number): number[][] | null {
  if (!slot || !rgb || !slot.leds.length) return null;
  const out: number[][] = [];
  for (let s = 0; s < nseg; s++) {
    const t = (s + 0.5) / nseg; let li = slot.leds[Math.min(slot.leds.length - 1, Math.floor(s * slot.leds.length / nseg))];
    if (slot.ring.every(r => r >= 0)) { let bd = 9; slot.ring.forEach((r, i) => { const d = Math.min(Math.abs(r - t), 1 - Math.abs(r - t)); if (d < bd) { bd = d; li = slot.leds[i]; } }); }
    out.push([rgb[li * 3] ?? 0, rgb[li * 3 + 1] ?? 0, rgb[li * 3 + 2] ?? 0]);
  }
  return out;
}

/** Lesbarer Lüftername aus Slot und Modell (Lage aus der Konfiguration) */
export function fanName(i: number, present?: ManFans): string {
  const f = present?.[String(i)]; const pos = f?.pos ?? (i <= 2 ? 'side' : i === 3 ? 'rear' : 'top');
  const sameGroup = Object.entries(present ?? { 0: {}, 1: {}, 3: {}, 4: {}, 5: {} }).filter(([k, v]) => (v?.pos ?? (+k <= 2 ? 'side' : +k === 3 ? 'rear' : 'top')) === pos).map(([k]) => +k).sort((a, b) => a - b);
  const idx = sameGroup.indexOf(i), n = sameGroup.length;
  const ord = n <= 1 ? '' : n === 2 ? (pos === 'top' ? [' hinten', ' vorne'][idx] : [' oben', ' unten'][idx]) : pos === 'top' ? [' hinten', ' Mitte', ' vorne'][idx] ?? '' : [' oben', ' Mitte', ' unten'][idx] ?? '';
  const base = pos === 'side' ? 'Lüfter seitlich' : pos === 'front' ? 'Lüfter vorne' : pos === 'rear' ? 'Lüfter hinten' : pos === 'cooler' ? 'CPU-Kühlerlüfter' : 'Lüfter oben';
  return base + ord;
}
