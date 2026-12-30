import { useState } from 'react';
import { perfLog, usePerfLog, type PerfReport, type PerfRow } from '../lib/perfLog';
import { num } from '../lib/format';
import { navigate } from '../lib/router';

const ROUTE: Record<string, string> = { '/': 'Command Center', '/thermal': 'Thermal Vision', '/ambient': 'Ambient Studio', '/showcase': 'Showcase', '/twin': 'Digital Twin', '/cockpit': 'Cockpit', '/gaming': 'Gaming' };
const f1 = (v?: number, d = 1, u = '') => typeof v === 'number' ? `${num(v, d)}${u}` : '–';

/** Schwebende Anzeige, solange eine Messung läuft (in allen Ansichten) */
export function PerfPill() {
  const p = usePerfLog(); const r = p.running; if (!r) return null;
  return <button className="perf-pill" onClick={() => navigate('/settings')} title="Leistungsmessung läuft – zum Beenden in die Optionen">● Messung {Math.floor(r.secs / 60)}:{String(r.secs % 60).padStart(2, '0')}</button>;
}

/** Optionen → Leistungsmessung: starten, durch die Ansichten wechseln, beenden, zwei Protokolle vergleichen */
export function PerfLogSection({ version }: { version: string }) {
  const p = usePerfLog(); const reps = p.reports(); const [label, setLabel] = useState('');
  const [cmp, setCmp] = useState<[string, string] | null>(null);
  const a = cmp ? reps.find(r => r.id === cmp[0]) : reps[1], b = cmp ? reps.find(r => r.id === cmp[1]) : reps[0];
  return (
    <div className="perf-log">
      <p className="dim small">Misst auf diesem PC: Bildrate der Oberfläche, Zeichendauer des Zwillings, CPU-Anteil des RØK1N-Dienstes, CPU- und GPU-Auslastung – getrennt je Ansicht. Starten, dann in Ruhe durch die Ansichten wechseln (je mindestens 20 s), danach hier beenden. Die Protokolle bleiben lokal.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {p.running ? <button className="btn primary sm" onClick={() => p.stop(version)}>Messung beenden ({p.running.secs} s)</button>
          : <><input className="input" placeholder="Bezeichnung, z. B. „vor Treiberupdate“" value={label} onChange={e => setLabel(e.target.value)} aria-label="Bezeichnung der Messung" style={{ minWidth: 240 }} />
            <button className="btn sm" onClick={() => perfLog.start(label)}>Messung starten</button></>}
      </div>
      {reps.length > 0 && <ul className="perf-reps">{reps.map(r => <li key={r.id}><b>{r.label}</b><span className="dim small">{new Date(r.at).toLocaleString('de-DE')} · Version {r.version} · {r.secs} s</span>
        <button className="btn sm ghost" onClick={() => setCmp([r.id, reps[0].id === r.id ? reps[1]?.id ?? r.id : reps[0].id])} disabled={reps.length < 2}>Vergleichen</button>
        <button className="btn sm ghost" onClick={() => perfLog.remove(r.id)} aria-label={`Protokoll ${r.label} löschen`}>Löschen</button></li>)}</ul>}
      {b && <PerfTable a={a && a.id !== b.id ? a : undefined} b={b} />}
    </div>
  );
}

function PerfTable({ a, b }: { a?: PerfReport; b: PerfReport }) {
  const routes = [...new Set([...b.rows.map(r => r.route), ...(a?.rows.map(r => r.route) ?? [])])];
  const cell = (r: PerfRow | undefined, k: keyof PerfRow, d: number, u: string) => f1(r?.[k] as number | undefined, d, u);
  // relative Änderung für Bildrate/Zeichendauer; Auslastungen in Prozentpunkten (sonst wirken kleine Grundwerte riesig)
  const delta = (x?: number, y?: number, better: 'low' | 'high' = 'low', pp = false) => { if (typeof x !== 'number' || typeof y !== 'number' || (!pp && !x)) return null;
    const p = pp ? y - x : (y - x) / x * 100; if (Math.abs(p) < (pp ? 0.5 : 3)) return <small className="dim"> ±0{pp ? ' Pp.' : ' %'}</small>;
    const good = better === 'low' ? p < 0 : p > 0; return <small style={{ color: good ? 'var(--ok, #3ddc84)' : 'var(--hot, #ff5a6a)' }}> {p > 0 ? '+' : ''}{num(p, pp ? 1 : 0)}{pp ? ' Pp.' : ' %'}</small>; };
  return (
    <div className="perf-table-wrap">
      <p className="small">{a ? <>Vergleich: <b>{a.label}</b> → <b>{b.label}</b></> : <>Protokoll: <b>{b.label}</b></>}</p>
      <table className="perf-table">
        <thead><tr><th>Ansicht</th><th>Bilder/s Ø (min)</th><th>Zwilling ms/Bild</th><th>Zwilling Bilder/s</th><th>RØK1N-Dienst CPU</th><th>CPU gesamt</th><th>GPU</th></tr></thead>
        <tbody>{routes.map(rt => { const x = a?.rows.find(r => r.route === rt), y = b.rows.find(r => r.route === rt); return (
          <tr key={rt}><td>{ROUTE[rt] ?? rt}<small className="dim"> {y ? `${y.secs} s` : 'nicht gemessen'}</small></td>
            <td>{y ? `${num(y.fps, 0)} (${num(y.fpsMin, 0)})` : '–'}{delta(x?.fps, y?.fps, 'high')}</td>
            <td>{cell(y, 'twinMs', 2, ' ms')}{delta(x?.twinMs, y?.twinMs)}</td>
            <td>{cell(y, 'twinPerSec', 1, '')}</td>
            <td>{cell(y, 'agentCpu', 1, ' %')}{delta(x?.agentCpu, y?.agentCpu, 'low', true)}</td>
            <td>{cell(y, 'cpuLoad', 0, ' %')}{delta(x?.cpuLoad, y?.cpuLoad, 'low', true)}</td>
            <td>{cell(y, 'gpuLoad', 0, ' %')}{delta(x?.gpuLoad, y?.gpuLoad, 'low', true)}</td></tr>); })}</tbody>
      </table>
      <p className="dim small">CPU- und GPU-Auslastung gelten für das ganze System (auch andere Programme); Änderungen in Prozentpunkten (Pp.). Vergleiche nur Messungen unter ähnlichen Bedingungen.</p>
    </div>
  );
}
