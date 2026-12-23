// Hybrid-Instrumente um den Zwilling: oben eine Instrumentenleiste, unten aktive Warnungen – die Hardware bleibt frei.
// Ausschließlich Live-Messwerte; fehlt ein Sensor, steht dort ein Strich.
import type { Snapshot } from '../lib/types';
import { has, num, DASH } from '../lib/format';
import { TempGauge } from './Thermal';
import { partLimit } from './TwinVision';

function Ring({ value, label, unit = '%' }: { value?: number; label: string; unit?: string }) {
  const r = 26, c = 2 * Math.PI * r, v = has(value) ? Math.max(0, Math.min(100, value!)) : 0;
  return (
    <svg className="hh-ring" viewBox="0 0 72 72" role="img" aria-label={`${label}: ${has(value) ? `${num(value)} ${unit}` : 'kein Messwert'}`}>
      <circle cx="36" cy="36" r={r} className="bg" />
      {has(value) && <circle cx="36" cy="36" r={r} className="fg" strokeDasharray={`${c * v / 100} ${c}`} transform="rotate(-90 36 36)" />}
      <text x="36" y="38" textAnchor="middle" className="v">{has(value) ? num(value) : DASH}</text>
      <text x="36" y="50" textAnchor="middle" className="u">{unit}</text>
    </svg>
  );
}

export function HybridHud({ s, scene }: { s: Snapshot | null | undefined; scene: { parts: { id: string; kind: string; temp?: number; measured: boolean }[] } }) {
  const c = s?.cpu, g = s?.gpus?.[0], p = s?.power;
  const cpuPart = scene.parts.find(x => x.id === 'cpu'), gpuPart = scene.parts.find(x => x.id === 'gpu');
  const fans = (s?.board?.fans ?? []).filter(f => has(f.rpm));
  const hs = s?.health?.score;
  return (
    <div className="hh-top" aria-label="Live-Instrumente">
      <div className="hh-cell"><span className="hh-k">CPU</span><div className="hh-g">
        <TempGauge value={c?.packageTemp} limit={cpuPart ? partLimit(cpuPart as never)?.limit : undefined} label="Temperatur" size={78} /><Ring value={c?.load} label="CPU-Auslastung" /></div></div>
      <div className="hh-cell"><span className="hh-k">Grafikkarte</span><div className="hh-g">
        <TempGauge value={g?.temp} limit={gpuPart ? partLimit(gpuPart as never)?.limit : undefined} label="Temperatur" size={78} /><Ring value={g?.load} label="GPU-Auslastung" /></div></div>
      <div className="hh-cell"><span className="hh-k">Leistung</span>
        <div className="hh-big num">{has(p?.estimatedTotalW) ? `≈${num(p!.estimatedTotalW)}` : DASH}<small>W</small></div>
        <span className="hh-s num">CPU {has(c?.power) ? `${num(c!.power)} W` : DASH} · GPU {has(g?.power) ? `${num(g!.power)} W` : DASH}</span></div>
      <div className="hh-cell"><span className="hh-k">Lüfter</span>
        {fans.length ? <div className="hh-fans">{fans.slice(0, 4).map(f => <span key={f.name} className="num"><b>{num(f.rpm)}</b> {f.name}</span>)}</div> : <span className="hh-s dim">keine Drehzahlsensoren</span>}</div>
      <div className="hh-cell"><span className="hh-k">Systemzustand</span>
        <div className="hh-big num" style={{ color: has(hs) ? (hs! >= 85 ? 'var(--ok, #3ddc84)' : hs! >= 65 ? 'var(--warn, #ffb840)' : 'var(--hot)') : undefined }}>{has(hs) ? num(hs) : DASH}<small>/100</small></div>
        <span className="hh-s">{s?.health?.grade ?? ''}</span></div>
    </div>
  );
}

export function HybridAlerts({ s }: { s: Snapshot | null | undefined }) {
  const al = (s?.alerts ?? []).filter(a => a.severity !== 'Info');
  return (
    <div className={`hh-alerts ${al.length ? 'on' : ''}`} role="status">
      {al.length ? al.slice(0, 3).map(a => <span key={a.id} className={`hh-al ${String(a.severity).toLowerCase()}`}><b>{a.title}</b> {a.message}</span>)
        : <span className="dim">Keine aktiven Warnungen</span>}
    </div>
  );
}
