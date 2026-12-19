import type { GpuInfo } from './types';

/**
 * PCIe-Verbindung einordnen. Grafikkarten senken im Leerlauf Generation und/oder Lane-Anzahl (ASPM) – kein Fehler.
 * „Leerlauf“ wird am Energiezustand erkannt (niedriger Kerntakt bzw. geringe Leistung), nicht an der Auslastung:
 * Desktop-Fenster erzeugen oft 20–40 % Auslastung, während die Karte im Sparzustand bleibt.
 */
export type PcieState = 'unknown' | 'full' | 'saving' | 'reduced';
export function pcieState(g?: GpuInfo): PcieState {
  const p = g?.pcie;
  if (!p?.generation || !p.width) return 'unknown';
  const lower = (p.maxGeneration ?? p.generation) > p.generation || (p.maxWidth ?? p.width) > p.width;
  if (!lower) return 'full';
  const lowPower = (g?.power ?? Infinity) < Math.max(40, (g?.powerLimit ?? 200) * 0.3);
  const lowClock = (g?.coreClock ?? Infinity) < 1200;
  return lowPower || lowClock ? 'saving' : 'reduced';
}
export const PCIE_HINT: Record<PcieState, string> = {
  unknown: 'PCIe-Verbindung laut Treiber',
  full: 'Volle PCIe-Verbindung',
  saving: 'Normal im Leerlauf: Die Grafikkarte senkt PCIe-Generation bzw. Lane-Anzahl zum Stromsparen. Unter Last geht sie wieder auf das Maximum.',
  reduced: 'Unter Last unter dem Maximum: Sitz der Karte, Riser-Kabel oder BIOS-Einstellung (PCIe-Generation/Lanes) prüfen.',
};
