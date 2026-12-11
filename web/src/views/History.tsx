import { useEffect, useMemo, useState } from 'react';
import { api, download } from '../lib/api';
import type { Series } from '../lib/types';
import { METRICS } from '../lib/metrics';
import { useUi } from '../lib/ui';
import { themeById } from '../lib/themes';
import { bytesRate, dateTime, duration, has, num, DASH } from '../lib/format';
import { Seg } from '../components/Hud';
import type { SessionRow } from './Gaming';

const RANGES = { '1h': 3600, '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400 } as const;
type RangeKey = keyof typeof RANGES | 'custom';
const HIST_METRICS = ['cpu.load', 'cpu.temp', 'cpu.power', 'gpu.load', 'gpu.temp', 'gpu.hotspot', 'gpu.power', 'ram.load', 'power.est', 'fps', 'fps.low1', 'net.down', 'net.up', 'net.latency', 'health'];

function fmt(metric: string, v: number | undefined) {
  if (!has(v)) return DASH;
  if (METRICS[metric]?.kind === 'rate') { const r = bytesRate(v); return `${r.v} ${r.u}`; }
  return `${num(v, METRICS[metric]?.kind === 'temp' ? 1 : 0)} ${METRICS[metric]?.unit ?? ''}`;
}

/** Statisches Verlaufsdiagramm mit Min/Max-Band (aus aggregierten Buckets). */
export function HistoryChart({ series, from, to, colors }: { series: Series[]; from: number; to: number; colors: string[] }) {
  const W = 1000, H = 260, pad = 4;
  const [hover, setHover] = useState<number | null>(null);
  const norm = series.map(s => {
    const lo = Math.min(...s.points.map(p => p.min), METRICS[s.metric]?.min ?? Infinity);
    const mm = METRICS[s.metric]?.max;
    const hi = typeof mm === 'number' ? Math.max(mm, ...s.points.map(p => p.max)) : Math.max(...s.points.map(p => p.max)) * 1.08 || 1;
    return { s, lo: Number.isFinite(lo) ? lo : 0, hi: hi > lo ? hi : lo + 1 };
  });
  const X = (t: number) => pad + ((t - from) / (to - from)) * (W - pad * 2);
  const hoverT = hover === null ? null : from + (hover / W) * (to - from);
  const ticks = Array.from({ length: 6 }, (_, i) => from + ((to - from) * i) / 5);
  return (
    <div className="hchart">
      <svg viewBox={`0 0 ${W} ${H + 22}`} preserveAspectRatio="none" onPointerMove={e => { const r = e.currentTarget.getBoundingClientRect(); setHover(((e.clientX - r.left) / r.width) * W); }} onPointerLeave={() => setHover(null)}>
        {[0.25, 0.5, 0.75].map(y => <line key={y} x1={0} x2={W} y1={H * y} y2={H * y} stroke="var(--line)" vectorEffect="non-scaling-stroke" />)}
        {norm.map(({ s, lo, hi }, i) => {
          const Y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (H - pad * 2);
          if (s.points.length === 0) return null;
          const band = s.points.map(p => `${X(p.t)},${Y(p.max)}`).join(' ') + ' ' + [...s.points].reverse().map(p => `${X(p.t)},${Y(p.min)}`).join(' ');
          // Lücken (z. B. PC aus) nicht verbinden
          const segs: string[] = []; let cur = '';
          s.points.forEach((p, j) => { const gap = j > 0 && p.t - s.points[j - 1].t > s.resolutionSeconds * 3; if (gap && cur) { segs.push(cur); cur = ''; } cur += `${cur ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p.avg).toFixed(1)}`; });
          if (cur) segs.push(cur);
          return <g key={s.metric}>
            <polygon points={band} fill={colors[i]} opacity={0.1} />
            {segs.map((d, k) => <path key={k} d={d} fill="none" stroke={colors[i]} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />)}
          </g>;
        })}
        {ticks.map(t => <text key={t} x={X(t)} y={H + 16} textAnchor="middle" className="axis">{new Date(t * 1000).toLocaleString('de-DE', to - from > 2 * 86400 ? { day: '2-digit', month: '2-digit' } : { hour: '2-digit', minute: '2-digit' })}</text>)}
        {hover !== null && <line x1={hover} x2={hover} y1={0} y2={H} stroke="var(--ink)" strokeOpacity=".4" vectorEffect="non-scaling-stroke" />}
      </svg>
      {hoverT !== null && (
        <div className="chart-tip" style={{ left: `calc(${(hover! / W) * 100}% + 10px)` }}>
          <div className="dim">{dateTime(Math.round(hoverT))}</div>
          {series.map((s, i) => { const p = s.points.reduce((b, x) => (Math.abs(x.t - hoverT) < Math.abs(b.t - hoverT) ? x : b), s.points[0] ?? { t: 0, avg: NaN, min: NaN, max: NaN }); return <div key={s.metric}><i style={{ background: colors[i] }} />{METRICS[s.metric]?.short}<b className="num">{p && Math.abs(p.t - hoverT) < s.resolutionSeconds * 3 ? fmt(s.metric, p.avg) : DASH}</b></div>; })}
        </div>
      )}
    </div>
  );
}

export function HistoryView() {
  const theme = themeById(useUi().theme);
  const [range, setRange] = useState<RangeKey>('24h');
  const [custom, setCustom] = useState(() => { const t = new Date(); const f = new Date(t.getTime() - 3 * 86400000); const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); return { from: iso(f), to: iso(t) }; });
  const [metrics, setMetrics] = useState(['cpu.temp', 'gpu.temp']);
  const [series, setSeries] = useState<Series[]>([]);
  const [events, setEvents] = useState<{ t: number; kind: string; metric: string; value: number; detail: string }[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [cmp, setCmp] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);

  const [from, to] = useMemo(() => {
    if (range === 'custom') return [new Date(custom.from).getTime() / 1000, new Date(custom.to).getTime() / 1000];
    const now = Date.now() / 1000; return [now - RANGES[range], now];
  }, [range, custom]);

  useEffect(() => {
    setLoading(true);
    api.history(metrics, from, to, 800).then(setSeries).catch(() => setSeries([])).finally(() => setLoading(false));
    api.get<typeof events>(`/api/events?from=${Math.floor(from)}&to=${Math.floor(to)}`).then(setEvents).catch(() => undefined);
  }, [metrics.join(), from, to]);
  useEffect(() => { api.get<SessionRow[]>('/api/sessions?limit=100').then(setSessions).catch(() => undefined); }, []);
  useEffect(() => { if (location.hash === '#sessions') document.getElementById('sessions')?.scrollIntoView(); }, []);

  const colors = [theme.c.a1, theme.c.a3, theme.c.a2, theme.c.hot];
  const selected = sessions.filter(s => cmp.includes(s.id));
  const best = (k: keyof SessionRow, hi = true) => { const v = selected.map(s => s[k] as number).filter(has); return v.length ? (hi ? Math.max(...v) : Math.min(...v)) : undefined; };

  return (
    <div className="page history">
      <h1>Verlauf & Statistiken</h1>
      <p className="lead">Lokale Messhistorie in drei Auflösungen: 5 Sekunden (48 h), 1 Minute (35 Tage) und 1 Stunde (rund 2 Jahre). Das Band zeigt Minimum und Maximum je Zeitabschnitt, die Linie den Mittelwert.</p>
      <div className="row">
        <Seg value={range} onChange={setRange} options={[['1h', '1 Stunde'], ['24h', '24 Stunden'], ['7d', '7 Tage'], ['30d', '30 Tage'], ['custom', 'Zeitraum']]} />
        {range === 'custom' && <>
          <input type="datetime-local" className="input" value={custom.from} onChange={e => setCustom(c => ({ ...c, from: e.target.value }))} aria-label="Von" />
          <span className="dim">bis</span>
          <input type="datetime-local" className="input" value={custom.to} onChange={e => setCustom(c => ({ ...c, to: e.target.value }))} aria-label="Bis" />
        </>}
        <span className="spacer" />
        <button className="btn sm ghost" onClick={() => download(`/api/export?format=csv&from=${Math.floor(from)}&to=${Math.floor(to)}`)}>CSV exportieren</button>
        <button className="btn sm ghost" onClick={() => download(`/api/export?format=json&from=${Math.floor(from)}&to=${Math.floor(to)}`)}>JSON exportieren</button>
      </div>
      <div className="metric-pick" style={{ margin: '14px 0' }}>
        {HIST_METRICS.map(k => {
          const i = metrics.indexOf(k);
          return <button key={k} className={i >= 0 ? 'on' : ''} style={i >= 0 ? { borderColor: colors[i], color: colors[i] } : undefined}
            onClick={() => setMetrics(m => (i >= 0 ? (m.length > 1 ? m.filter(x => x !== k) : m) : [...m, k].slice(-4)))}>{METRICS[k]?.label ?? k}</button>;
        })}
      </div>
      <div className="section">
        {series.every(s => s.points.length === 0) ? <div className="empty" style={{ height: 260 }}><div><b>{loading ? 'Lade …' : 'Keine Daten im Zeitraum'}</b>{!loading && 'Die Historie füllt sich, während RØK1N läuft.'}</div></div>
          : <HistoryChart series={series} from={from} to={to} colors={colors} />}
        <div className="hstats">
          {series.map((s, i) => (
            <div key={s.metric}><i style={{ background: colors[i] }} /><b>{s.label}</b>
              <span>Min. <b className="num">{fmt(s.metric, s.min)}</b></span><span>Ø <b className="num">{fmt(s.metric, s.avg)}</b></span><span>Max. <b className="num">{fmt(s.metric, s.max)}</b></span>
              <span className="dim">Auflösung {s.resolutionSeconds >= 3600 ? `${s.resolutionSeconds / 3600} h` : s.resolutionSeconds >= 60 ? `${s.resolutionSeconds / 60} min` : `${s.resolutionSeconds} s`}</span>
            </div>
          ))}
        </div>
      </div>

      <h2>Temperaturspitzen & Ereignisse</h2>
      {events.length === 0 ? <p className="dim">Keine Temperaturspitzen im gewählten Zeitraum.</p> : (
        <table className="grid"><thead><tr><th>Zeitpunkt</th><th>Art</th><th>Sensor</th><th className="r">Wert</th><th>Details</th></tr></thead>
          <tbody>{events.slice(0, 100).map((e, i) => <tr key={i}><td>{dateTime(e.t)}</td><td>{e.kind === 'spike' ? 'Temperaturspitze' : 'Schwelle überschritten'}</td><td>{METRICS[e.metric]?.label ?? e.metric}</td><td className="r num hot">{num(e.value, 1)} °C</td><td className="dim">{e.detail}</td></tr>)}</tbody></table>
      )}

      <h2 id="sessions">Gaming-Sessions</h2>
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="dim">Bis zu 4 Sessions zum Vergleichen auswählen.</span><span className="spacer" />
        <button className="btn sm ghost" onClick={() => download('/api/export?kind=sessions&format=csv')}>Sessions als CSV</button>
        <button className="btn sm ghost" onClick={() => download('/api/export?kind=sessions&format=json')}>Sessions als JSON</button>
      </div>
      {sessions.length === 0 ? <p className="dim">Noch keine Sessions aufgezeichnet.</p> : (
        <table className="grid"><thead><tr><th /><th>Spiel</th><th>Start</th><th className="r">Dauer</th><th className="r">Ø FPS</th><th className="r">1% Low</th><th className="r">Ø CPU</th><th className="r">Ø GPU</th><th className="r">CPU max.</th><th className="r">GPU max.</th><th className="r">Energie ≈</th><th /></tr></thead>
          <tbody>{sessions.map(r => (
            <tr key={r.id}>
              <td><input type="checkbox" checked={cmp.includes(r.id)} onChange={e => setCmp(c => e.target.checked ? [...c, r.id].slice(-4) : c.filter(x => x !== r.id))} aria-label="Zum Vergleich auswählen" /></td>
              <td>{r.game}</td><td>{dateTime(r.start)}</td><td className="r">{duration(r.durationSeconds)}</td><td className="r num">{num(r.avgFps)}</td><td className="r num">{num(r.low1)}</td>
              <td className="r num">{has(r.avgCpuLoad) ? `${num(r.avgCpuLoad)}%` : DASH}</td><td className="r num">{has(r.avgGpuLoad) ? `${num(r.avgGpuLoad)}%` : DASH}</td>
              <td className="r num">{has(r.maxCpuTemp) ? `${num(r.maxCpuTemp)}°` : DASH}</td><td className="r num">{has(r.maxGpuTemp) ? `${num(r.maxGpuTemp)}°` : DASH}</td>
              <td className="r num">{has(r.energyWh) ? `${num(r.energyWh / 1000, 2)} kWh` : DASH}</td>
              <td><button className="btn sm ghost" onClick={() => { if (confirm('Session löschen?')) api.del(`/api/sessions/${r.id}`).then(() => setSessions(x => x.filter(y => y.id !== r.id))); }} aria-label="Session löschen">×</button></td>
            </tr>))}</tbody></table>
      )}
      {selected.length >= 2 && (
        <div className="section cmp">
          <b>Vergleich</b>
          <table className="grid"><thead><tr><th>Kennzahl</th>{selected.map(s => <th key={s.id} className="r">{s.game}<br /><span className="dim">{dateTime(s.start)}</span></th>)}</tr></thead>
            <tbody>
              {([['Ø FPS', 'avgFps', true, ''], ['1% Low', 'low1', true, ''], ['Ø GPU-Last', 'avgGpuLoad', true, '%'], ['CPU max.', 'maxCpuTemp', false, ' °C'], ['GPU max.', 'maxGpuTemp', false, ' °C'], ['Ø Leistung ≈', 'avgPowerW', false, ' W']] as [string, keyof SessionRow, boolean, string][]).map(([l, k, hi, u]) => (
                <tr key={k}><td>{l}</td>{selected.map(s => <td key={s.id} className={`r num ${s[k] === best(k, hi) ? 'a1' : ''}`}>{has(s[k] as number) ? `${num(s[k] as number)}${u}` : DASH}</td>)}</tr>
              ))}
              <tr><td>FPS pro Watt</td>{selected.map(s => <td key={s.id} className="r num">{has(s.avgFps) && has(s.avgPowerW) ? num(s.avgFps! / s.avgPowerW!, 2) : DASH}</td>)}</tr>
            </tbody></table>
        </div>
      )}
    </div>
  );
}
