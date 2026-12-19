import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useSnapshot } from '../lib/store';
import type { Alert } from '../lib/types';
import { useThresholds } from '../lib/metrics';
import { dateTime, num } from '../lib/format';
import { navigate } from '../lib/router';

const SEV: Record<string, string> = { Critical: 'Kritisch', Warning: 'Warnung', Info: 'Hinweis' };

export function AlertsView() {
  const s = useSnapshot();
  const th = useThresholds();
  const [hist, setHist] = useState<Alert[]>([]);
  useEffect(() => { const l = () => api.get<Alert[]>('/api/alerts/history').then(setHist).catch(() => undefined); l(); const t = setInterval(l, 10000); return () => clearInterval(t); }, []);
  const active = s?.alerts ?? [];

  return (
    <div className="page alerts-page">
      <h1>Smart Alerts</h1>
      <p className="lead">Warnungen entstehen aus nachvollziehbaren Regeln und echten Messwerten. Ein Zustand muss mindestens {th.sustainSeconds} Sekunden anhalten, damit kurze Spitzen keinen Fehlalarm auslösen. Als „Hinweis“ markierte Meldungen sind Heuristiken und keine gesicherten Hardwarediagnosen.</p>
      <div className="cols">
      <div>
      <h2 style={{ marginTop: 0 }}>Aktiv</h2>
      {active.length === 0 ? <div className="note">Keine aktive Warnung. Alle gewerteten Messwerte liegen im Rahmen.</div> : (
        <ul className="alerts big">{active.map(a => (
          <li key={a.id} data-sev={a.severity}>
            <b>{a.title}</b>{a.isHeuristic && <em>Hinweis</em>}<span className="dim small"> · {SEV[a.severity]} · seit {new Date(a.since).toLocaleTimeString('de-DE')}</span>
            <p>{a.message}</p>
          </li>))}</ul>
      )}
      <h2>Verlauf (seit App-Start)</h2>
      {hist.length === 0 ? <p className="dim">Bisher keine Warnungen ausgelöst.</p> : (
        <table className="grid"><thead><tr><th>Zeitpunkt</th><th>Stufe</th><th>Meldung</th><th>Details</th></tr></thead>
          <tbody>{hist.map((a, i) => <tr key={i}><td>{dateTime(a.since)}</td><td className={a.severity === 'Critical' ? 'hot' : ''}>{SEV[a.severity]}{a.isHeuristic ? ' (Hinweis)' : ''}</td><td>{a.title}</td><td className="dim" style={{ whiteSpace: 'normal' }}>{a.message}</td></tr>)}</tbody></table>
      )}
      </div>
      <aside className="panel">
      <h2>Regeln & Grenzwerte</h2>
      <table className="grid rules">
        <thead><tr><th>Regel</th><th>Auslöser</th><th>Art</th></tr></thead>
        <tbody>
          <tr><td>CPU-Temperatur</td><td>Warnung ab {num(th.cpuTempWarn)} °C, kritisch ab {num(th.cpuTempCritical)} °C (Package bzw. Tctl/Tdie) – Herkunft der Grenzen siehe Einstellungen</td><td>Messwert</td></tr>
          <tr><td>GPU-Temperatur / Hotspot</td><td>{num(th.gpuTempWarn)}/{num(th.gpuTempCritical)} °C · Hotspot {num(th.gpuHotspotWarn)}/{num(th.gpuHotspotCritical)} °C</td><td>Messwert</td></tr>
          <tr><td>Grafikspeicher (VRAM)</td><td>{num(th.vramTempWarn)}/{num(th.vramTempCritical)} °C</td><td>Messwert</td></tr>
          <tr><td>RAM-Module</td><td>{num(th.ramTempWarn)}/{num(th.ramTempCritical)} °C</td><td>Messwert</td></tr>
          <tr><td>Laufwerkstemperatur</td><td>je Laufwerk dessen eigene Grenzen (NVMe), sonst {num(th.storageTempWarn)}/{num(th.storageTempCritical)} °C</td><td>Messwert</td></tr>
          <tr><td>Spannungswandler / Chipsatz</td><td>VRM {num(th.vrmTempWarn)}/{num(th.vrmTempCritical)} °C · Chipsatz {num(th.chipsetTempWarn)}/{num(th.chipsetTempCritical)} °C (als unbestätigt gekennzeichnete Werte ausgenommen)</td><td>Messwert</td></tr>
          <tr><td>PCIe-Verbindung</td><td>Grafikkarte unter Last (≥ 50 %, Volllast-Takt) mit weniger Lanes oder niedrigerer Generation als möglich; Absenkung im Leerlauf wird ignoriert</td><td>Hinweis</td></tr>
          <tr><td>Thermal Throttling</td><td>Intel: Abstand zu TjMax ≤ 1 °C · NVIDIA: Drosselungsgrund thermisch/HW-Slowdown laut NVML</td><td>Messwert</td></tr>
          <tr><td>Arbeitsspeicher</td><td>{num(th.ramLoadWarn)} % / {num(th.ramLoadCritical)} % belegt</td><td>Messwert</td></tr>
          <tr><td>Freier Speicherplatz</td><td>unter {num(th.diskFreePercentWarn)} % / {num(th.diskFreePercentCritical)} % je Laufwerk</td><td>Messwert</td></tr>
          <tr><td>SMART</td><td>Windows-Status „Warnung/Fehler“, Medienfehler, neu zugewiesene Sektoren, Restlebensdauer &lt; 30 %</td><td>Hinweis</td></tr>
          <tr><td>Netzwerk</td><td>Latenz ab {num(th.latencyWarnMs)} ms, Paketverlust ab {num(th.packetLossWarn)} %, kein aktiver Adapter</td><td>Messwert</td></tr>
          <tr><td>Leistungsaufnahme</td><td>geschätzter Systemverbrauch ab {num(th.powerWarnW)} W</td><td>Hinweis (Schätzung)</td></tr>
          <tr><td>CPU-/GPU-Limitierung</td><td>nur während eines Spiels: GPU &lt; 75 % bei einem CPU-Thread &gt; 92 % bzw. GPU &gt; 97 %</td><td>Hinweis</td></tr>
        </tbody>
      </table>
      <button className="btn sm" style={{ marginTop: 12 }} onClick={() => navigate('/settings#thresholds')}>Grenzwerte anpassen</button>
      </aside>
      </div>
    </div>
  );
}
