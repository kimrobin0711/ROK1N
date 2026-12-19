import { useEffect, useRef, type ReactNode } from 'react';
import { useSnapshot } from '../lib/store';
import { useThresholds } from '../lib/metrics';
import { useUi } from '../lib/ui';
import { themeById } from '../lib/themes';
import { bytesRate, gb, has, mhz, num, DASH } from '../lib/format';
import { LiveChart, type ChartSeries } from './LiveChart';
import { Icon } from './Icons';
import type { NamedValue } from '../lib/types';
import { METRICS } from '../lib/metrics';
import { pcieState, PCIE_HINT } from '../lib/pcie';

const LBL: Record<string, string> = { 'cpu.load': 'Auslastung', 'cpu.temp': 'Temperatur', 'gpu.load': 'Auslastung', 'gpu.temp': 'Kern', 'gpu.hotspot': 'Hotspot', 'net.down': 'Download', 'net.up': 'Upload', 'power.est': 'System ≈', 'gpu.power': 'GPU', 'cpu.power': 'CPU', 'ram.load': 'Belegung', 'health': 'Health-Score' };

/** Widget-Typen, die per Klick eine Detailansicht öffnen. */
export const DETAIL_TYPES = new Set(['cpu', 'gpu', 'ram', 'storage', 'network', 'power', 'core', 'health', 'fans']);

const T: Record<string, string> = { cpu: 'Prozessor', gpu: 'Grafikkarte', ram: 'Arbeitsspeicher', storage: 'Laufwerke', network: 'Netzwerk', power: 'Leistung', core: 'System-Health', health: 'System-Health', fans: 'Kühlung' };

function Kv({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return <dl className="dd-kv">{rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl>;
}
const t1 = (v?: number) => (has(v) ? `${num(v, 1)} °C` : DASH);
const flagged = (v: NamedValue) => (v.flag ? <span className="flag-badge unbestaetigt" title={v.flag}>unbestätigt</span> : null);

/**
 * Detailansicht eines Instruments: Verlauf der letzten 10 Minuten und alle zugehörigen Messwerte.
 * Öffnet sich per Klick auf ein Instrument im Command Center; Esc oder Klick daneben schließt.
 */
export function DetailDrawer({ type, onClose }: { type: string | null; onClose: () => void }) {
  const s = useSnapshot();
  const th = useThresholds();
  const theme = themeById(useUi().theme);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!type) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', k); ref.current?.focus();
    return () => removeEventListener('keydown', k);
  }, [type, onClose]);
  if (!type) return null;

  const c = s?.cpu, g = s?.gpus[0], m = s?.memory, n = s?.network, p = s?.power, b = s?.board;
  let charts: ChartSeries[] = []; let body: ReactNode = null; let min: number | undefined = 0;
  switch (type) {
    case 'cpu': {
      charts = [{ key: 'cpu.load', color: theme.c.a1 }, { key: 'cpu.temp', color: theme.c.hot, fill: false }];
      const tj = s?.thresholdSources.find(x => x.key === 'cpu');
      body = <>
        <Kv rows={[
          ['Auslastung', has(c?.load) ? `${num(c!.load, 1)} %` : DASH], ['Temperatur (Tctl/Package)', t1(c?.packageTemp)],
          ...(c?.ccdTemps ?? []).map(v => [v.name, t1(v.value)] as [string, string]),
          ['Leistung', has(c?.power) ? `${num(c!.power, 1)} W` : DASH],
          ['Ø effektiver Takt', has(c?.avgEffectiveClock) ? `${mhz(c!.avgEffectiveClock).v} ${mhz(c!.avgEffectiveClock).u}` : DASH],
          ['Max. gemeldeter Takt', has(c?.maxClock) ? `${mhz(c!.maxClock).v} ${mhz(c!.maxClock).u}` : DASH],
          ['Kerne / Threads', `${c?.physicalCores ?? DASH} / ${c?.logicalProcessors ?? DASH}`],
          ['Grenzen', tj ? `Warnung ${num(tj.warn)} °C · kritisch ${num(tj.critical)} °C` : DASH],
        ]} />
        {tj && <p className="dim small">{tj.source}</p>}
        {(c?.cores.length ?? 0) > 0 && <table className="grid dd-table"><thead><tr><th>Kern</th><th className="r">Last</th><th className="r">Threads</th><th className="r">Takt gemeldet</th><th className="r">Takt effektiv</th><th className="r">VID</th></tr></thead>
          <tbody>{c!.cores.map(k => <tr key={k.index}><td>C{k.index}</td><td className="r num">{has(k.load) ? `${num(k.load)} %` : DASH}</td>
            <td className="r num">{k.threads?.map(x => (has(x) ? num(x) : '–')).join(' / ') ?? DASH}</td>
            <td className="r num">{has(k.clock) ? `${num(k.clock)} MHz` : DASH}</td><td className="r num">{has(k.effectiveClock) ? `${num(k.effectiveClock)} MHz` : DASH}</td>
            <td className="r num">{has(k.voltage) ? `${num(k.voltage, 3)} V` : DASH}</td></tr>)}</tbody></table>}
        <p className="dim small">Gemeldeter Takt = Momentaufnahme des Kerns. Effektiver Takt = Mittel inkl. Schlafzuständen – im Leerlauf deutlich niedriger, das ist normal.</p>
      </>;
      break;
    }
    case 'gpu': {
      charts = [{ key: 'gpu.load', color: theme.c.a3 }, { key: 'gpu.temp', color: theme.c.hot, fill: false }, { key: 'gpu.hotspot', color: theme.c.a1, fill: false }];
      body = <Kv rows={[
        ['Modell', g?.name ?? DASH], ['Auslastung', has(g?.load) ? `${num(g!.load)} %` : DASH],
        ['Kern / Hotspot', `${t1(g?.temp)} / ${t1(g?.hotspotTemp)}`], ['Grafikspeicher (VRAM)', t1(g?.memoryTemp)],
        ['Grenzen GPU', `${num(th.gpuTempWarn)} / ${num(th.gpuTempCritical)} °C`],
        ['Leistung', has(g?.power) ? `${num(g!.power)} W${has(g?.powerLimit) ? ` von ${num(g!.powerLimit)} W` : ''}` : DASH],
        ['Takt Kern / Speicher', `${has(g?.coreClock) ? num(g!.coreClock) : DASH} / ${has(g?.memoryClock) ? num(g!.memoryClock) : DASH} MHz`],
        ['VRAM belegt', has(g?.memoryUsedMb) ? `${gb(g!.memoryUsedMb)} von ${gb(g?.memoryTotalMb, 0)}` : DASH],
        ['Spannung', has(g?.voltage) ? `${num(g!.voltage, 3)} V` : DASH],
        ['Lüfter', g?.fans.length ? g.fans.map(f => (has(f.rpm) ? `${num(f.rpm)} U/min` : `${num(f.percent)} %`)).join(' · ') : DASH],
        ['PCIe', g?.pcie?.generation ? <span title={PCIE_HINT[pcieState(g)]}>{`Gen${g.pcie.generation} x${g.pcie.width} (max. Gen${g.pcie.maxGeneration ?? '?'} x${g.pcie.maxWidth ?? '?'})`}{pcieState(g) === 'saving' ? ' · Stromsparmodus' : pcieState(g) === 'reduced' ? ' · unter Last reduziert' : ''}</span> : DASH],
        ['Drosselung', g?.throttling === undefined ? DASH : g.throttling ? g.throttleReason ?? 'ja' : 'nein'],
        ['Treiber', g?.driverVersion ?? DASH],
      ]} />;
      break;
    }
    case 'ram': {
      charts = [{ key: 'ram.load', color: theme.c.a2 }];
      body = <>
        <Kv rows={[
          ['Belegt', has(m?.usedMb) ? `${gb(m!.usedMb)} von ${gb(m?.totalMb, 0)} (${num(m?.load)} %)` : DASH],
          ['Takt', has(m?.clockMhz) ? `${num(m!.clockMhz)} MT/s` : DASH], ['Modultemperatur (max.)', t1(m?.temp)],
          ['Grenzen laut Modul', has(m?.tempHighLimit) ? `${num(m!.tempHighLimit)} / ${num(m!.tempCriticalLimit)} °C` : DASH],
          ['Auslagerungsdatei', has(m?.pageFileUsedMb) ? `${gb(m!.pageFileUsedMb)} von ${gb(m?.pageFileTotalMb)}` : DASH],
        ]} />
        {(m?.modules.length ?? 0) > 0 && <table className="grid dd-table"><thead><tr><th>Steckplatz</th><th>Modul</th><th className="r">Größe</th><th className="r">Takt</th><th className="r">Temp.</th></tr></thead>
          <tbody>{m!.modules.map(x => <tr key={x.slot}><td>{x.slot}</td><td>{[x.manufacturer, x.partNumber].filter(Boolean).join(' ')}</td><td className="r num">{gb(x.capacityMb, 0)}</td><td className="r num">{num(x.configuredSpeedMhz ?? x.speedMhz)}</td><td className="r num">{t1(x.temp)}</td></tr>)}</tbody></table>}
      </>;
      break;
    }
    case 'storage':
      charts = [];
      body = <>{(s?.storage ?? []).map(d => <section key={d.id} className="dd-sec"><h4>{d.volumes.join(' ')} {d.model ?? d.name}</h4>
        <Kv rows={[['Temperatur', `${t1(d.temp)}${has(d.warnTempLimit) ? ` (Grenzen laut Laufwerk ${num(d.warnTempLimit)} / ${num(d.criticalTempLimit)} °C)` : ''}`],
          ['Frei', has(d.freeGb) ? `${num(d.freeGb)} GB von ${num(d.capacityGb)} GB` : DASH], ['Restlebensdauer', has(d.healthPercent) ? `${num(d.healthPercent)} %` : d.healthStatus ?? DASH],
          ['Betriebsstunden', has(d.powerOnHours) ? num(d.powerOnHours) : DASH], ['Geschrieben', has(d.dataWrittenGb) ? `${num(d.dataWrittenGb / 1024, 1)} TB` : DASH],
          ...d.smart.map(a => [a.name, <span className={a.warning ? 'hot' : undefined}>{num(a.value)} {a.unit}</span>] as [string, ReactNode])]} /></section>)}</>;
      break;
    case 'network': {
      charts = [{ key: 'net.down', color: theme.c.a1 }, { key: 'net.up', color: theme.c.a3, fill: false }];
      const d = bytesRate(n?.downBps), u = bytesRate(n?.upBps);
      body = <>
        <Kv rows={[['Download', `${d.v} ${d.u}`], ['Upload', `${u.v} ${u.u}`], [`Ping ${n?.pingTarget ?? ''}`, has(n?.latencyMs) ? `${num(n!.latencyMs)} ms (Jitter ${num(n?.jitterMs, 1)} ms)` : DASH],
          ['Paketverlust', has(n?.packetLoss) ? `${num(n!.packetLoss, 1)} %` : DASH]]} />
        <table className="grid dd-table"><thead><tr><th>Adapter</th><th>Typ</th><th className="r">Verbindung</th><th>IPv4</th></tr></thead>
          <tbody>{(n?.adapters ?? []).map(a => <tr key={a.name} className={a.isUp ? '' : 'dim'}><td>{a.description ?? a.name}</td><td>{a.kind}</td><td className="r num">{a.isUp ? (has(a.linkMbps) ? `${num(a.linkMbps)} Mbit/s` : 'aktiv') : 'getrennt'}</td><td className="num">{a.ipv4 ?? DASH}</td></tr>)}</tbody></table>
      </>;
      break;
    }
    case 'power':
      charts = [{ key: 'power.est', color: theme.c.a2 }, { key: 'gpu.power', color: theme.c.a3, fill: false }, { key: 'cpu.power', color: theme.c.a1, fill: false }];
      body = <><Kv rows={[['System gesamt (Schätzung)', has(p?.estimatedTotalW) ? `≈ ${num(p!.estimatedTotalW)} W` : DASH], ['CPU gemessen', has(p?.cpuW) ? `${num(p!.cpuW, 1)} W` : DASH],
        ['GPU gemessen', has(p?.gpuW) ? `${num(p!.gpuW, 1)} W` : DASH], ['Warnschwelle', `${num(th.powerWarnW)} W`]]} />
        <p className="dim small">{p?.estimateMethod}</p></>;
      break;
    case 'fans':
      charts = [];
      body = <table className="grid dd-table"><thead><tr><th>Anschluss</th><th className="r">Drehzahl</th><th className="r">Steuerung</th></tr></thead>
        <tbody>{[...(b?.fans ?? []), ...(g?.fans ?? []).map(f => ({ ...f, name: `GPU ${f.name}` }))].map(f => <tr key={f.name}><td>{f.name}</td><td className="r num">{has(f.rpm) ? `${num(f.rpm)} U/min` : DASH}</td><td className="r num">{has(f.percent) ? `${num(f.percent)} %` : DASH}</td></tr>)}</tbody>
        {!!b?.silentFanHeaders && <tfoot><tr><td colSpan={3} className="dim">{b.silentFanHeaders} Anschlüsse mit Steuersignal, aber ohne Drehzahl – vermutlich nicht belegt.</td></tr></tfoot>}</table>;
      break;
    default: {
      charts = [{ key: 'health', color: theme.c.a1 }]; min = undefined;
      const h = s?.health;
      body = <>
        {h?.capReason && <div className="cap-note">{h.capReason}.</div>}
        <table className="grid dd-table"><thead><tr><th>Faktor</th><th className="r">Abzug</th><th>Begründung</th></tr></thead>
          <tbody>{h?.factors.map(f => <tr key={f.key} className={f.evaluated ? '' : 'dim'}><td>{f.label}</td><td className="r num">{f.evaluated ? (f.penalty > 0 ? `−${num(f.penalty, 1)}` : '±0') : 'n/a'}</td><td style={{ whiteSpace: 'normal' }}>{f.detail}</td></tr>)}</tbody></table>
        {(b?.temps.length ?? 0) + (b?.vrmTemps.length ?? 0) > 0 && <><h4>Mainboard-Temperaturen</h4>
          <Kv rows={[...(b?.vrmTemps ?? []), ...(b?.temps ?? [])].map(v => [<>{v.name}{flagged(v)}</>, t1(v.value)] as [ReactNode, string])} /></>}
      </>;
    }
  }

  return (
    <div className="dd-scrim" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="dd" ref={ref} tabIndex={-1} role="dialog" aria-label={`Details: ${T[type] ?? type}`}>
        <header><h2>{T[type] ?? type}</h2><span className="dim small">Live · letzte 10 Minuten</span><button className="btn sm ghost" onClick={onClose} aria-label="Details schließen"><Icon.close /></button></header>
        {/* Je Einheit ein eigenes Diagramm – nie Temperatur auf einer %-Achse */}
        {[...new Set(charts.map(c => METRICS[c.key]?.unit ?? ''))].map(unit => {
          const group = charts.filter(c => (METRICS[c.key]?.unit ?? '') === unit);
          return <div key={unit} className="dd-chart-wrap">
            <div className="legend dd-legend">{group.map(c => <span key={c.key}><i style={{ background: c.color }} />{LBL[c.key] ?? METRICS[c.key]?.label ?? c.key}</span>)}<span className="dim">{unit}</span></div>
            <div className="dd-chart"><LiveChart series={group.map((c, i) => ({ ...c, fill: i === 0 }))} windowSec={600} min={unit === '°C' ? undefined : min} /></div>
          </div>;
        })}
        <div className="dd-body">{body}</div>
      </aside>
    </div>
  );
}
