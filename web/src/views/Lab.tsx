import { useEffect, useMemo, useState } from 'react';
import { api, downloadText } from '../lib/api';
import { store, useSnapshot } from '../lib/store';
import type { SensorReading } from '../lib/types';
import { has, num, DASH } from '../lib/format';
import { Seg } from '../components/Hud';

const TYPE_LABEL: Record<string, string> = {
  Temperature: 'Temperatur', Load: 'Auslastung', Clock: 'Takt', Power: 'Leistung', Voltage: 'Spannung', Fan: 'Lüfter', Control: 'Steuerung %',
  Data: 'Daten', SmallData: 'Daten (MB)', Throughput: 'Durchsatz', Level: 'Füllstand', Current: 'Strom', Factor: 'Faktor', Frequency: 'Frequenz',
  Flow: 'Durchfluss', TimeSpan: 'Zeit', Energy: 'Energie', Noise: 'Geräusch', Humidity: 'Feuchte', Timing: 'Timing', Conductivity: 'Leitfähigkeit',
};

const FLAG_LABEL: Record<string, string> = { unbestaetigt: 'Unbestätigt', auffaellig: 'Auffällig', statisch: 'Statisch', grenzwert: 'Grenzwert' };

export function LabView() {
  const s = useSnapshot();
  const [rows, setRows] = useState<SensorReading[]>([]);
  const [q, setQ] = useState('');
  const [hw, setHw] = useState('alle');
  const [type, setType] = useState('alle');
  const [sort, setSort] = useState<'hw' | 'value' | 'name'>('hw');
  const [err, setErr] = useState<string>();

  useEffect(() => {
    store.setClientState({ readings: true });
    let alive = true;
    const load = () => api.get<SensorReading[]>('/api/sensors').then(r => { if (alive) { setRows(r); setErr(undefined); } }).catch(e => setErr(String(e.message)));
    load(); const t = setInterval(load, 1500);
    return () => { alive = false; clearInterval(t); store.setClientState({ readings: false }); };
  }, []);

  const hardware = useMemo(() => ['alle', ...new Set(rows.map(r => r.hardware))], [rows]);
  const types = useMemo(() => ['alle', ...new Set(rows.map(r => r.sensorType))], [rows]);
  const filtered = useMemo(() => {
    const ql = q.toLowerCase();
    const f = rows.filter(r => (hw === 'alle' || r.hardware === hw) && (type === 'alle' || r.sensorType === type)
      && (!ql || `${r.hardware} ${r.name} ${r.sensorType}`.toLowerCase().includes(ql)));
    return f.sort((a, b) => sort === 'value' ? (b.value ?? -1e9) - (a.value ?? -1e9) : sort === 'name' ? a.name.localeCompare(b.name) : a.hardware.localeCompare(b.hardware) || a.sensorType.localeCompare(b.sensorType) || a.name.localeCompare(b.name, 'de', { numeric: true }));
  }, [rows, q, hw, type, sort]);

  const exportCsv = () => {
    const lines = ['hardware;typ;sensor;wert;min;max;mittel;einheit;hinweis', ...filtered.map(r => [r.hardware, r.sensorType, r.name, r.value, r.min, r.max, r.avg, r.unit, r.flag].map(x => x ?? '').join(';'))];
    downloadText(`rok1n-sensoren-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`, '﻿' + lines.join('\n'), 'text/csv');
  };

  const caps = s?.capabilities;
  return (
    <div className="page lab">
      <h1>Hardware Lab</h1>
      <p className="lead">Alle von LibreHardwareMonitor gemeldeten Sensoren in Rohform. Minimum, Maximum und Mittelwert zählen seit dem Start der App oder seit dem letzten Zurücksetzen.</p>
      {caps && caps.notes.length > 0 && <div className="note" style={{ marginBottom: 14 }}>{caps.notes.map(n => <div key={n}>{n}</div>)}</div>}
      {s && s.sensorFlags.length > 0 && (
        <div className="flags" style={{ marginBottom: 14 }}>
          <b>Auffällige oder unbestätigte Werte ({s.sensorFlags.length})</b>
          <span className="dim"> – werden angezeigt, fließen aber nicht in Health-Score, Warnungen und Wärmebild ein.</span>
          {s.sensorFlags.map(f => <div key={f.key} className="flag-row"><span className={`flag-badge ${f.level}`}>{FLAG_LABEL[f.level]}</span><span><b>{f.component} · {f.sensor}{has(f.value) ? ` = ${num(f.value, 1)} ${f.unit}` : ''}</b> – {f.reason}</span></div>)}
        </div>
      )}
      <div className="row lab-tools">
        <input className="input" placeholder="Sensor suchen …" value={q} onChange={e => setQ(e.target.value)} style={{ width: 260 }} aria-label="Sensor suchen" />
        <select className="input" value={hw} onChange={e => setHw(e.target.value)} aria-label="Hardware filtern">{hardware.map(h => <option key={h} value={h}>{h === 'alle' ? 'Alle Komponenten' : h}</option>)}</select>
        <select className="input" value={type} onChange={e => setType(e.target.value)} aria-label="Sensortyp filtern">{types.map(t => <option key={t} value={t}>{t === 'alle' ? 'Alle Sensortypen' : TYPE_LABEL[t] ?? t}</option>)}</select>
        <Seg value={sort} onChange={setSort} options={[['hw', 'Komponente'], ['name', 'Name'], ['value', 'Wert']]} />
        <span className="spacer" />
        <span className="dim">{filtered.length} von {rows.length} Sensoren</span>
        <button className="btn sm ghost" onClick={() => api.post('/api/sensors/reset-stats').then(() => setRows(r => r.map(x => ({ ...x, min: undefined, max: undefined, avg: undefined }))))}>Statistik zurücksetzen</button>
        <button className="btn sm" onClick={exportCsv}>CSV exportieren</button>
      </div>
      {err && <div className="note warn">Sensorliste nicht abrufbar: {err}</div>}
      {rows.length === 0 && !err ? (
        <div className="note">Sensoren werden gelesen … Ohne LibreHardwareMonitor-Zugriff bleibt die Liste leer; die Hauptansichten nutzen dann Windows-Leistungsindikatoren, NVML und WMI.</div>
      ) : (
        <table className="grid lab-table">
          <thead><tr><th>Komponente</th><th>Typ</th><th>Sensor</th><th className="r">Aktuell</th><th className="r">Min.</th><th className="r">Max.</th><th className="r">Mittel</th><th style={{ width: 160 }}>Bereich</th></tr></thead>
          <tbody>
            {filtered.map(r => {
              const span = has(r.min) && has(r.max) && r.max > r.min ? ((r.value ?? r.min) - r.min) / (r.max - r.min) : 0;
              return (
                <tr key={r.id} className={r.flag ? 'flagged' : undefined}>
                  <td className="dim ell" style={{ maxWidth: 260 }}>{r.hardware}</td>
                  <td className="dim">{TYPE_LABEL[r.sensorType] ?? r.sensorType}</td>
                  <td>{r.name}{r.flag && <span className={`flag-badge ${r.flag.startsWith('Grenzwert') ? 'grenzwert' : r.flag.startsWith('Statisch') ? 'statisch' : 'unbestaetigt'}`} title={r.flag}>{r.flag.split(' – ')[0]}</span>}</td>
                  <td className="r num">{has(r.value) ? `${num(r.value, r.unit === 'V' ? 3 : 1)} ${r.unit}` : DASH}</td>
                  <td className="r num dim">{has(r.min) ? num(r.min, r.unit === 'V' ? 3 : 1) : DASH}</td>
                  <td className="r num dim">{has(r.max) ? num(r.max, r.unit === 'V' ? 3 : 1) : DASH}</td>
                  <td className="r num dim">{has(r.avg) ? num(r.avg, r.unit === 'V' ? 3 : 1) : DASH}</td>
                  <td><div className="range"><i style={{ left: `${span * 100}%` }} /></div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
