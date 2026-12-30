import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Hud, Bar, Empty } from '../components/Hud';
import { RadialGauge } from '../components/RadialGauge';
import { LiveChart } from '../components/LiveChart';
import { api } from '../lib/api';
import { pcieState, PCIE_HINT } from '../lib/pcie';
import { SystemCore } from '../components/SystemCore';
import { CpuDie, GpuCard, NvmeDrive, RamSticks, Rotor } from '../components/Hardware';
import { STATE_TITLE } from '../views/Gaming';
import { FrameTimeGraph, NetworkFlow } from '../components/Flows';
import { store, useStore, LIVE_METRICS as LIVE_KEYS } from '../lib/store';
import type { Snapshot } from '../lib/types';
import { METRICS, useThresholds } from '../lib/metrics';
import { bytesRate, diskRate, duration, gb, has, mhz, num, DASH } from '../lib/format';
import { themeById } from '../lib/themes';
import { useUi } from '../lib/ui';
import { TwinWidget } from './TwinWidget';

export interface WidgetProps { s?: Snapshot; config: Record<string, unknown>; color?: string; w: number; h: number }
export interface WidgetDef { type: string; name: string; description: string; minW: number; minH: number; defW: number; defH: number; render: (p: WidgetProps) => ReactNode; configurable?: 'metric' | 'metrics' }

/** Liefert den Snapshot höchstens alle `ms` Millisekunden neu (individuelles Aktualisierungsintervall je Widget). */
export function useThrottledSnapshot(ms = 0) {
  const st = useStore();
  const [snap, setSnap] = useState(st.snapshot);
  const last = useRef(0);
  useEffect(() => {
    if (!ms) { setSnap(st.snapshot); return; }
    const now = Date.now();
    if (now - last.current >= ms) { last.current = now; setSnap(st.snapshot); }
  }, [st.version, ms]);
  return ms ? snap : st.snapshot;
}

function Stat({ v, u, l, accent, big }: { v: ReactNode; u?: string; l: ReactNode; accent?: string; big?: boolean }) {
  return <div className={`stat ${big ? 'big' : ''}`}><span className="v" style={accent ? { color: accent } : undefined}>{v}{u && v !== DASH && <span className="unit">{u}</span>}</span><span className="l">{l}</span></div>;
}

function MinMax({ k }: { k: string }) {
  const r = store.live.get(k); const s = r?.stats();
  const unit = METRICS[k]?.unit ?? '';
  if (!s) return null;
  return <span className="minmax num">↓{num(s.min, 0)} Ø{num(s.avg, 0)} ↑{num(s.max, 0)}{unit === '°C' ? '°' : ''}</span>;
}

/** Aktuelle Theme-Farbe als Hex (Canvas kann keine CSS-Variablen auflösen). */
function themeVar(k: 'a1' | 'a2' | 'a3' | 'hot') { return getComputedStyle(document.documentElement).getPropertyValue(`--${k}`).trim() || '#00e5ff'; }

/* ---------------- System-Core ---------------- */
function CoreWidget({ s }: WidgetProps) {
  const h = s?.health;
  const crit = s?.alerts.filter(a => a.severity === 'Critical').length ?? 0;
  const warn = s?.alerts.filter(a => a.severity === 'Warning').length ?? 0;
  const state = s?.activeSession ? `Gaming · ${s.activeSession.game}` : (Math.max(s?.cpu?.load ?? 0, s?.gpus[0]?.load ?? 0) > 35 ? 'Unter Last' : 'Leerlauf');
  return (
    <Hud frameless>
      <div className="core-wrap">
        <SystemCore />
        <div className="core-center">
          <div className="core-score num" data-grade={h?.grade}>{h ? h.score : DASH}</div>
          <div className="core-grade">{h ? h.grade : 'Keine Daten'}</div>
          <div className="core-sub">System-Health · {h ? `${h.evaluatedFactors} Faktoren gewertet` : ''}</div>
          {h?.coverage && <div className={`core-cov ${h.capReason ? 'capped' : ''}`} title={h.capReason ?? 'Anteil der für dieses System erwartbaren Sensoren, die unauffällig messen'}>Sensorabdeckung <b className="num">{h.coverage.score}%</b>{h.capReason && ' · eingeschränkt'}</div>}
        </div>
        <div className="core-legend">
          <span><i style={{ background: 'var(--a1)' }} />CPU <b className="num">{num(s?.cpu?.load)}%</b></span>
          <span><i style={{ background: 'var(--a3)' }} />GPU <b className="num">{num(s?.gpus[0]?.load)}%</b></span>
          <span><i style={{ background: 'var(--a2)' }} />RAM <b className="num">{num(s?.memory?.load)}%</b></span>
        </div>
        <div className="core-state">
          <span>{state}</span>
          {(crit > 0 || warn > 0) && <span className="hot">{crit > 0 ? `${crit} kritisch` : `${warn} Warnung${warn > 1 ? 'en' : ''}`}</span>}
        </div>
      </div>
    </Hud>
  );
}

/* ---------------- CPU ---------------- */
function CpuWidget({ s, color }: WidgetProps) {
  const c = s?.cpu;
  const ck = mhz(c?.maxClock), eff = mhz(c?.avgEffectiveClock ?? c?.avgClock);
  return (
    <Hud title={c?.name ?? 'Prozessor'} code="CPU" accent={color}>
      <div className="split">
        <div className="split-vis"><CpuDie cpu={c} /></div>
        <div className="split-data">
          <Stat big v={num(c?.load)} u="%" l="Gesamtauslastung" />
          <div className="stat-grid">
            <Stat v={num(c?.packageTemp, 1)} u="°C" l={<>Package <MinMax k="cpu.temp" /></>} />
            <Stat v={num(c?.power, 1)} u="W" l="Leistung" />
            <Stat v={ck.v} u={ck.u} l="Max. Kerntakt (gemeldet)" />
            {has(c?.avgEffectiveClock)
              ? <Stat v={eff.v} u={eff.u} l={<span title="Mittlerer Takt aller Kerne inkl. Leerlauf- und Schlafzeiten. Im Leerlauf deutlich niedriger als der gemeldete Takt – das ist normal.">Ø effektiver Takt</span>} />
              : <Stat v={eff.v} u={eff.u} l="Ø Kerntakt (gemeldet)" />}
            <Stat v={num(c?.voltage, 3)} u="V" l="Kernspannung" />
            <Stat v={c?.throttling === undefined ? DASH : c.throttling ? 'Aktiv' : 'Nein'} accent={c?.throttling ? 'var(--hot)' : undefined} l="Throttling" />
          </div>
        </div>
      </div>
    </Hud>
  );
}

/* ---------------- GPU ---------------- */
function GpuWidget({ s, color }: WidgetProps) {
  const g = s?.gpus[0];
  if (!g) return <Hud title="Grafikkarte" code="GPU"><Empty title="Keine GPU erkannt" /></Hud>;
  const ck = mhz(g.coreClock);
  return (
    <Hud title={g.name ?? 'Grafikkarte'} code={g.driverVersion ? `TREIBER ${g.driverVersion}` : 'GPU'} accent={color ?? 'var(--a3)'}>
      <div className="gpu-wrap">
        <GpuCard gpu={g} />
        <div className="stat-grid wide">
          <Stat v={num(g.load)} u="%" l="Auslastung" accent="var(--a3)" />
          <Stat v={num(g.temp, 0)} u="°C" l={<>Core <MinMax k="gpu.temp" /></>} />
          <Stat v={num(g.hotspotTemp, 0)} u="°C" l="Hotspot" />
          <Stat v={num(g.memoryTemp, 0)} u="°C" l="VRAM-Temp." />
          <Stat v={num(g.power, 0)} u="W" l={has(g.powerLimit) ? `von ${num(g.powerLimit, 0)} W Limit` : 'Leistung'} />
          <Stat v={ck.v} u={ck.u} l="Core-Takt" />
          <Stat v={has(g.memoryUsedMb) ? num(g.memoryUsedMb / 1024, 1) : DASH} u={has(g.memoryTotalMb) ? `/ ${num(g.memoryTotalMb / 1024, 0)} GB` : 'GB'} l="VRAM" />
          <Stat v={g.pcie?.generation ? `Gen${g.pcie.generation} x${g.pcie.width}` : DASH} accent={pcieState(g) === 'reduced' ? 'var(--hot)' : undefined}
            l={<span title={PCIE_HINT[pcieState(g)]}>{g.pcie?.maxGeneration ? `${pcieState(g) === 'saving' ? 'Stromsparmodus · ' : pcieState(g) === 'reduced' ? 'Reduziert! · ' : 'PCIe · '}max. Gen${g.pcie.maxGeneration} x${g.pcie.maxWidth}` : 'PCIe-Link'}</span>} />
        </div>
        <div className="mini-bars">
          <label>VRAM</label><Bar value={g.memoryLoad} color="var(--a3)" seg /><span className="num">{num(g.memoryLoad)}%</span>
          <label>Power</label><Bar value={g.power} max={g.powerLimit ?? 450} color="var(--a3)" seg /><span className="num">{has(g.power) && has(g.powerLimit) ? `${num(g.power / g.powerLimit * 100)}%` : DASH}</span>
          <label>Encoder</label><Bar value={g.encoderLoad} color="var(--a2)" /><span className="num">{num(g.encoderLoad)}%</span>
          <label>Decoder</label><Bar value={g.decoderLoad} color="var(--a2)" /><span className="num">{num(g.decoderLoad)}%</span>
        </div>
      </div>
    </Hud>
  );
}

/* ---------------- Radiales Instrument ---------------- */
function GaugeWidget({ s, config, color }: WidgetProps) {
  const th = useThresholds();
  const key = String(config.metric ?? 'cpu.load');
  const m = METRICS[key];
  const v = s ? LIVE_KEYS[key]?.(s) : undefined;
  const peak = store.live.get(key)?.stats()?.max;
  const max = m?.max === 'auto' ? Math.max(10, (peak ?? 0) * 1.25) : m?.max ?? 100;
  return (
    <Hud frameless>
      <RadialGauge value={v} min={m?.min ?? 0} max={max} label={m?.label ?? key} unit={m?.unit} digits={m?.kind === 'temp' ? 0 : 0}
        warn={m?.warn?.(th)} crit={m?.crit?.(th)} color={color ?? (key.startsWith('gpu') ? 'var(--a3)' : undefined)} peak={peak} compact />
    </Hud>
  );
}

/* ---------------- RAM ---------------- */
function RamWidget({ s, color }: WidgetProps) {
  const m = s?.memory;
  return (
    <Hud title="Arbeitsspeicher" code={has(m?.clockMhz) ? `${num(m!.clockMhz)} MT/s` : 'RAM'} accent={color ?? 'var(--a2)'}>
      <div className="ram-wrap">
        <RamSticks mem={m} />
        <div className="ram-data">
          <Stat v={num(m?.load)} u="%" l="belegt" accent="var(--a2)" big />
          <Stat v={gb(m?.usedMb)} l={`von ${gb(m?.totalMb, 0)}`} />
          <Stat v={gb(m?.availableMb)} l="verfügbar" />
          <Stat v={has(m?.pageFileUsedMb) ? `${num(m!.pageFileUsedMb! / 1024, 1)} GB` : DASH} l="Auslagerung" />
          {has(m?.temp) && <Stat v={num(m!.temp, 0)} u="°C" l="DIMM max." />}
        </div>
      </div>
    </Hud>
  );
}

/* ---------------- Laufwerke ---------------- */
function StorageWidget({ s, color }: WidgetProps) {
  const th = useThresholds();
  const disks = s?.storage ?? [];
  return (
    <Hud title="Laufwerke" code={`${disks.length} ERKANNT`} accent={color ?? 'var(--a2)'}>
      <div className="disks">
        {disks.length === 0 && <Empty title="Keine Laufwerke erkannt" />}
        {disks.map(d => {
          const usedPct = has(d.capacityGb) && has(d.freeGb) ? (1 - d.freeGb / d.capacityGb) * 100 : undefined;
          const freePct = usedPct === undefined ? undefined : 100 - usedPct;
          const low = freePct !== undefined && freePct < th.diskFreePercentWarn;
          const r = diskRate(d.readBps), w = diskRate(d.writeBps);
          return (
            <div className="disk" key={d.id}>
              <div className="disk-head">
                {/nvme/i.test(`${d.kind} ${d.model}`) ? <NvmeDrive temp={d.temp} warn={d.warnTempLimit ?? th.storageTempWarn} crit={d.criticalTempLimit ?? th.storageTempCritical} active={d.activity} /> :
                <i className={`led ${has(d.activity) && d.activity > 2 ? 'on' : ''}`} style={{ opacity: has(d.activity) ? 0.3 + Math.min(1, d.activity / 30) * 0.7 : 0.3 }} />}
                <b>{d.volumes.join(' ') || d.kind}</b><span className="dim ell">{d.model}</span>
                <span className="num">{has(d.temp) ? `${num(d.temp)}°` : ''}</span>
              </div>
              <Bar value={usedPct} color={low ? 'var(--hot)' : 'var(--a2)'} seg />
              <div className="disk-foot dim">
                <span className={low ? 'hot' : ''}>{has(d.freeGb) ? `${num(d.freeGb, 0)} GB frei` : 'Belegung unbekannt'}</span>
                <span>{has(d.healthPercent) ? `Leben ${num(d.healthPercent)}%` : d.healthStatus === 'Good' ? 'Zustand gut' : d.healthStatus ?? ''}</span>
                <span className="num">R {r.v}{r.u && ` ${r.u}`} · W {w.v}{w.u && ` ${w.u}`}</span>
              </div>
            </div>
          );
        })}
        {disks.length > 0 && <div className="fill-chart" aria-label="Lese- und Schreibrate, letzte 5 Minuten">
          <span className="fill-legend"><span><i style={{ background: 'var(--a2)' }} />Lesen</span><span><i style={{ background: 'var(--a3)' }} />Schreiben</span></span>
          <LiveChart series={[{ key: 'disk.read', color: themeVar('a2') }, { key: 'disk.write', color: themeVar('a3'), fill: false }]} windowSec={300} min={0} />
        </div>}
      </div>
    </Hud>
  );
}

/* ---------------- Netzwerk ---------------- */
function NetworkWidget({ s, color }: WidgetProps) {
  const n = s?.network;
  const d = bytesRate(n?.downBps), u = bytesRate(n?.upBps);
  const ad = n?.adapters.find(a => a.isUp);
  return (
    <Hud title="Netzwerk" code={ad ? `${ad.kind?.toUpperCase() ?? ''} ${has(ad.linkMbps) ? `${num(ad.linkMbps! >= 1000 ? ad.linkMbps! / 1000 : ad.linkMbps, ad.linkMbps! >= 1000 ? 1 : 0)} ${ad.linkMbps! >= 1000 ? 'G' : 'M'}` : ''}` : 'OFFLINE'} accent={color}>
      <div className="net-wrap">
        <div className="net-flow"><NetworkFlow /></div>
        <div className="stat-row">
          <Stat v={d.v} u={d.u} l="Download" accent="var(--a1)" />
          <Stat v={u.v} u={u.u} l="Upload" accent="var(--a3)" />
          <Stat v={num(n?.latencyMs, 0)} u="ms" l={`Ping ${n?.pingTarget ?? ''}`} />
          <Stat v={num(n?.packetLoss, 1)} u="%" l="Verlust" accent={has(n?.packetLoss) && n!.packetLoss! > 0 ? 'var(--hot)' : undefined} />
        </div>
      </div>
    </Hud>
  );
}

/** Ohne laufendes Spiel: Status plus die letzten Sessions statt einer leeren Fläche. */
function FpsIdle({ title, reason }: { title: string; reason: string }) {
  const [rows, setRows] = useState<{ id: number; game: string; start: number; avgFps?: number; low1?: number; durationSeconds: number }[]>([]);
  useEffect(() => { api.get<typeof rows>('/api/sessions?limit=4').then(r => setRows(r.filter(x => x.avgFps != null))).catch(() => undefined); }, []);
  return (
    <div className="fps-idle">
      <div><b>{title}</b><p className="dim">{reason}</p></div>
      {rows.length > 0 && <table className="grid compact"><thead><tr><th>Letzte Sessions</th><th className="r">Dauer</th><th className="r">Ø FPS</th><th className="r">1% Low</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.id}><td className="ell" style={{ maxWidth: 220 }}>{r.game}</td><td className="r num">{duration(r.durationSeconds)}</td><td className="r num">{num(r.avgFps)}</td><td className="r num">{num(r.low1)}</td></tr>)}</tbody></table>}
    </div>
  );
}

/* ---------------- FPS ---------------- */
function FpsWidget({ s, color }: WidgetProps) {
  const f = s?.frames;
  const sess = s?.activeSession;
  return (
    <Hud title={f?.available ? (sess?.game ?? f.processName ?? 'Spiel') : 'Bildrate'} code={f?.available ? f.source?.toUpperCase() : 'FPS'} accent={color}>
      {f?.available ? (
        <div className="fps-wrap">
          <div className="fps-main">
            <div className="fps-num num">{num(f.fps)}</div>
            <div className="fps-side">
              <Stat v={num(f.low1)} l={f.low1Preliminary ? '1% Low · vorläufig' : '1% Low'} />
              <Stat v={num(f.frameTimeMs, 1)} u="ms" l="Frametime" />
            </div>
          </div>
          <div className="fps-graph"><FrameTimeGraph /></div>
        </div>
      ) : (
        <FpsIdle title={STATE_TITLE[f?.state ?? 'no_source'] ?? 'Keine FPS-Daten'} reason={f?.reason ?? 'PresentMon ist nicht aktiv.'} />
      )}
    </Hud>
  );
}

/* ---------------- Leistungsaufnahme ---------------- */
function PowerWidget({ s, color }: WidgetProps) {
  const p = s?.power;
  const total = p?.estimatedTotalW;
  const rest = has(total) && has(p?.measuredW) ? Math.max(0, total - p!.measuredW!) : undefined;
  return (
    <Hud title="Leistung" code="SCHÄTZUNG" accent={color ?? 'var(--a2)'}>
      <div className="power-wrap">
        <Stat big v={has(total) ? `≈${num(total, 0)}` : DASH} u="W" l="System gesamt (geschätzt)" />
        {has(total) && (
          <div className="power-stack" title={p?.estimateMethod}>
            <i style={{ flex: p?.cpuW ?? 0, background: 'var(--a1)' }} />
            <i style={{ flex: p?.gpuW ?? 0, background: 'var(--a3)' }} />
            <i style={{ flex: rest ?? 0, background: 'repeating-linear-gradient(135deg, var(--dim) 0 2px, transparent 2px 5px)' }} />
          </div>
        )}
        <div className="kv">
          <dt>CPU gemessen</dt><dd>{has(p?.cpuW) ? `${num(p!.cpuW, 0)} W` : DASH}</dd>
          <dt>GPU gemessen</dt><dd>{has(p?.gpuW) ? `${num(p!.gpuW, 0)} W` : DASH}</dd>
          <dt>Rest (Schätzung)</dt><dd>{has(rest) ? `${num(rest, 0)} W` : DASH}</dd>
        </div>
        <div className="fill-chart" aria-label="Leistung, letzte 5 Minuten">
          <span className="fill-legend"><span><i style={{ background: 'var(--a2)' }} />System ≈</span><span><i style={{ background: 'var(--a3)' }} />GPU</span><span><i style={{ background: 'var(--a1)' }} />CPU</span></span>
          <LiveChart series={[{ key: 'power.est', color: themeVar('a2') }, { key: 'gpu.power', color: themeVar('a3'), fill: false }, { key: 'cpu.power', color: themeVar('a1'), fill: false }]} windowSec={300} min={0} />
        </div>
      </div>
    </Hud>
  );
}

/* ---------------- Lüfter & Pumpen ---------------- */
function FansWidget({ s, color }: WidgetProps) {
  const fans = [...(s?.board?.fans ?? []), ...(s?.gpus[0]?.fans ?? []).map(f => ({ ...f, name: `GPU ${f.name}` }))];
  return (
    <Hud title="Kühlung" code={`${fans.length} KANÄLE`} accent={color}>
      {fans.length === 0 ? <Empty title="Keine Lüftersensoren">Mainboard-Lüfter benötigen PawnIO und Adminrechte.</Empty> : (
        <div className="fans">
          {fans.map(f => (
            <div className="fan" key={f.name}>
              <Rotor rpm={f.rpm ?? (has(f.percent) ? f.percent * 25 : undefined)} pump={f.kind === 'pump'} />
              <span className="ell">{f.name}</span>
              <b className="num">{has(f.rpm) ? num(f.rpm) : has(f.percent) ? `${num(f.percent)}%` : DASH}</b>
            </div>
          ))}
        </div>
      )}
    </Hud>
  );
}

/* ---------------- Diagramm ---------------- */
function ChartWidget({ config, color }: WidgetProps) {
  const theme = themeById(useUi().theme);
  const th = useThresholds();
  const metrics = (config.metrics as string[] | undefined) ?? ['cpu.load', 'gpu.load'];
  const windowSec = Number(config.window ?? 300);
  const palette = [color ?? theme.c.a1, theme.c.a3, theme.c.a2, theme.c.ok];
  const first = METRICS[metrics[0]];
  return (
    <Hud title={metrics.map(k => METRICS[k]?.short ?? k).join(' · ')} code={`${Math.round(windowSec / 60)} MIN`} accent={color}
      extra={<span className="legend">{metrics.map((k, i) => <span key={k}><i style={{ background: palette[i] }} />{METRICS[k]?.short}</span>)}</span>}>
      <LiveChart series={metrics.map((k, i) => ({ key: k, color: palette[i % palette.length] }))} windowSec={windowSec}
        min={first?.min} max={first?.max} threshold={metrics.length === 1 ? first?.warn?.(th) : undefined} />
    </Hud>
  );
}

/* ---------------- Prozesse ---------------- */
function ProcessesWidget({ s }: WidgetProps) {
  const [by, setBy] = useState<'cpu' | 'ram' | 'gpu'>('cpu');
  const p = s?.processes;
  const list = by === 'cpu' ? p?.topCpu : by === 'ram' ? p?.topRam : p?.topGpu;
  return (
    <Hud title="Top-Prozesse" code={p ? `${p.count} AKTIV` : ''}
      extra={<div className="seg-ctl mini">{(['cpu', 'ram', 'gpu'] as const).map(k => <button key={k} className={by === k ? 'on' : ''} onClick={() => setBy(k)}>{k.toUpperCase()}</button>)}</div>}>
      <div className="scroll-y">
        <table className="grid"><thead><tr><th>Prozess</th><th className="r">CPU</th><th className="r">RAM</th><th className="r">GPU</th></tr></thead>
          <tbody>{(list ?? []).map(e => (
            <tr key={e.pid + e.name}><td className="ell" style={{ maxWidth: 180 }}>{e.name}</td><td className="r num">{has(e.cpuPercent) ? `${num(e.cpuPercent, 1)}%` : DASH}</td>
              <td className="r num">{has(e.ramMb) ? (e.ramMb > 1024 ? `${num(e.ramMb / 1024, 1)} GB` : `${num(e.ramMb)} MB`) : DASH}</td><td className="r num">{has(e.gpuPercent) ? `${num(e.gpuPercent, 1)}%` : DASH}</td></tr>
          ))}</tbody></table>
        {(!list || list.length === 0) && <Empty title="Keine Daten" />}
      </div>
    </Hud>
  );
}

/* ---------------- Warnungen ---------------- */
function AlertsWidget({ s }: WidgetProps) {
  const a = s?.alerts ?? [];
  return (
    <Hud title="Warnungen" code={a.length ? `${a.length} AKTIV` : 'NOMINAL'} accent={a.length ? 'var(--hot)' : undefined}>
      {a.length === 0 ? <Empty title="Alles im Rahmen">Keine aktive Warnung.</Empty> : (
        <ul className="alerts scroll-y">{a.map(x => (
          <li key={x.id} data-sev={x.severity}><b>{x.title}</b>{x.isHeuristic && <em>Hinweis</em>}<p>{x.message}</p></li>
        ))}</ul>
      )}
    </Hud>
  );
}

/* ---------------- Health-Aufschlüsselung ---------------- */
function HealthWidget({ s }: WidgetProps) {
  const h = s?.health;
  return (
    <Hud title={`Health-Score ${h?.score ?? ''}`} code="TRANSPARENT">
      <div className="health scroll-y">
        {h?.capReason && <div className="cap-note">{h.capReason}. Die Note kann deshalb höchstens „STABIL“ sein.</div>}
        {h?.factors.map(f => (
          <div key={f.key} className={`hf ${f.evaluated ? '' : 'skip'}`}>
            <span>{f.label}</span>
            <b className="num">{f.evaluated ? (f.penalty > 0 ? `−${num(f.penalty, 1)}` : '±0') : 'n/a'}</b>
            <small>{f.detail}</small>
          </div>
        ))}
        <p className="dim small">Score = 100 − Summe der Abzüge. Fehlende Sensoren ergeben keinen Abzug, wichtige fehlende Sensoren begrenzen aber die Note.</p>
        {h?.coverage && <>
          <h4 className="cov-h">Sensorabdeckung <b className="num">{h.coverage.score}%</b> <small className="dim">({h.coverage.present} von {h.coverage.expected} Messgrößen vorhanden)</small></h4>
          <ul className="cov">
            {h.coverage.items.map(i => <li key={i.key} className={i.state} title={i.detail}>
              <i aria-hidden />{i.label}{i.important && <em> · wichtig</em>}<span>{i.state === 'ok' ? 'misst' : i.state === 'fehlt' ? 'fehlt' : 'auffällig'}</span></li>)}
          </ul>
        </>}
      </div>
    </Hud>
  );
}

/* ---------------- System ---------------- */
function SystemWidget({ s }: WidgetProps) {
  const o = s?.os; const c = s?.capabilities;
  return (
    <Hud title={o?.machineName ?? 'System'} code={o?.name ?? ''}>
      <dl className="kv">
        <dt>Windows</dt><dd>{o?.version ?? DASH} {o?.build ? `(${o.build})` : ''}</dd>
        <dt>Laufzeit</dt><dd>{duration(o?.uptimeSeconds)}</dd>
        <dt>Letzter Neustart</dt><dd>{o?.bootTime ? new Date(o.bootTime).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : DASH}</dd>
        <dt>Mainboard</dt><dd title={s?.board?.model}>{s?.board?.model ?? DASH}</dd>
        <dt>Monitore</dt><dd>{o?.displays.map(d => `${d.width}×${d.height}@${num(d.refreshHz)}`).join(', ') || DASH}</dd>
        <dt>Prozesse</dt><dd>{s?.processes?.count ?? DASH}</dd>
        {o?.battery && <><dt>Akku</dt><dd>{num(o.battery.chargePercent)}% {o.battery.onAc ? '· Netz' : ''}</dd></>}
        <dt>Sensoren</dt><dd>{[c?.hardwareMonitor && 'LHM', c?.nvml && 'NVML', c?.presentMon && 'PresentMon'].filter(Boolean).join(' · ') || DASH}</dd>
      </dl>
    </Hud>
  );
}

/* ---------------- Aktuelle Session ---------------- */
function SessionWidget({ s }: WidgetProps) {
  const a = s?.activeSession;
  return (
    <Hud title={a ? a.game : 'Gaming-Session'} code={a?.detection?.toUpperCase()}>
      {!a ? <Empty title="Kein Spiel erkannt">Sessions starten automatisch, sobald ein Spiel im Vordergrund läuft.</Empty> : (
        <div className="stat-grid">
          <Stat v={duration(a.durationSeconds)} l="Dauer" />
          <Stat v={num(a.avgFps)} l="Ø FPS" />
          <Stat v={has(a.energyWh) ? num(a.energyWh, 0) : DASH} u="Wh" l="Energie (geschätzt)" />
        </div>
      )}
    </Hud>
  );
}

export const WIDGETS: WidgetDef[] = [
  { type: 'core', name: 'System-Core', description: 'Animierter Kern mit Health-Score', minW: 6, minH: 5, defW: 14, defH: 10, render: p => <CoreWidget {...p} /> },
  { type: 'cpu', name: 'Prozessor', description: 'CPU-Die mit Kernen, Takt, Temperatur, Leistung', minW: 8, minH: 6, defW: 14, defH: 10, render: p => <CpuWidget {...p} /> },
  { type: 'gpu', name: 'Grafikkarte', description: 'GPU-Visualisierung mit Lüftern und Telemetrie', minW: 8, minH: 6, defW: 14, defH: 10, render: p => <GpuWidget {...p} /> },
  { type: 'gauge', name: 'Rundinstrument', description: 'Beliebige Kennzahl als Instrument', minW: 3, minH: 3, defW: 6, defH: 5, render: p => <GaugeWidget {...p} />, configurable: 'metric' },
  { type: 'chart', name: 'Diagramm', description: 'Live-Verlauf mehrerer Kennzahlen', minW: 5, minH: 3, defW: 12, defH: 6, render: p => <ChartWidget {...p} />, configurable: 'metrics' },
  { type: 'ram', name: 'Arbeitsspeicher', description: 'RAM-Module mit Füllstand', minW: 5, minH: 4, defW: 8, defH: 7, render: p => <RamWidget {...p} /> },
  { type: 'storage', name: 'Laufwerke', description: 'Kapazität, Gesundheit, Aktivität', minW: 5, minH: 4, defW: 9, defH: 7, render: p => <StorageWidget {...p} /> },
  { type: 'network', name: 'Netzwerk', description: 'Durchsatz, Latenz, Paketverlust', minW: 5, minH: 4, defW: 9, defH: 7, render: p => <NetworkWidget {...p} /> },
  { type: 'fps', name: 'FPS', description: 'FPS, 1% Low, Frametimes', minW: 5, minH: 4, defW: 10, defH: 7, render: p => <FpsWidget {...p} /> },
  { type: 'power', name: 'Leistung', description: 'Gemessene + geschätzte Leistungsaufnahme', minW: 4, minH: 4, defW: 7, defH: 7, render: p => <PowerWidget {...p} /> },
  { type: 'fans', name: 'Kühlung', description: 'Lüfter und Pumpen', minW: 4, minH: 3, defW: 8, defH: 7, render: p => <FansWidget {...p} /> },
  { type: 'processes', name: 'Prozesse', description: 'Top-Prozesse nach CPU, RAM, GPU', minW: 6, minH: 5, defW: 10, defH: 9, render: p => <ProcessesWidget {...p} /> },
  { type: 'alerts', name: 'Warnungen', description: 'Aktive Warnungen und Hinweise', minW: 5, minH: 3, defW: 9, defH: 6, render: p => <AlertsWidget {...p} /> },
  { type: 'health', name: 'Health-Details', description: 'Aufschlüsselung des Health-Scores', minW: 5, minH: 5, defW: 9, defH: 9, render: p => <HealthWidget {...p} /> },
  { type: 'system', name: 'System', description: 'Windows, Laufzeit, Monitore, Sensorstatus', minW: 5, minH: 4, defW: 9, defH: 6, render: p => <SystemWidget {...p} /> },
  { type: 'twin', name: 'Digitaler Zwilling', description: 'Gehäuse mit echten LED-Farben und Live-Temperaturen (Hybrid)', minW: 6, minH: 6, defW: 10, defH: 10, render: p => <TwinWidget {...p} /> },
  { type: 'session', name: 'Gaming-Session', description: 'Laufende Session', minW: 5, minH: 3, defW: 9, defH: 4, render: p => <SessionWidget {...p} /> },
];

export const widgetDef = (t: string) => WIDGETS.find(w => w.type === t);
