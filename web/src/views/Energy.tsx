import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useSnapshot } from '../lib/store';
import { serverSettings, useServerSettings } from '../lib/metrics';
import { ui, useUi } from '../lib/ui';
import { has, money, num, DASH } from '../lib/format';
import { Seg } from '../components/Hud';
import { LiveChart } from '../components/LiveChart';
import { themeById } from '../lib/themes';

interface EnergyResp {
  range: string; price: number; currency: string; isEstimate: boolean; method?: string;
  buckets: Bucket[];
  totals: {
    measuredKwh?: number; estimatedKwh: number; gamingKwh: number; cost: number; avgDailyKwh?: number; projectedYearKwh?: number; projectedYearCost?: number;
    recordedHours?: number; basisDays: number; basisHours: number; projectionNote: string; avgPowerW?: number; peakPowerW?: number;
  };
}
/** recordedSeconds: aufgezeichnete Zeit im Zeitraum; null = Altdaten ohne Zeiterfassung; fehlender Bucket = keine Aufzeichnung. */
interface Bucket { t: number; measuredWh: number; estimatedWh: number; gamingWh: number; recordedSeconds?: number | null; measuredSeconds?: number | null; missing?: boolean }
interface GameEnergy { game: string; sessions: number; totalSeconds: number; avgFps?: number; energyKwh: number; cost: number; maxGpuTemp?: number; lastPlayed: number }

const LABEL = { day: 'Letzte 24 Stunden', week: 'Letzte 7 Tage', month: 'Letzte 30 Tage', year: 'Letzte 12 Monate' } as const;

export function EnergyView() {
  const u = useUi();
  const s = useSnapshot();
  const ss = useServerSettings();
  const theme = themeById(u.theme);
  const [data, setData] = useState<EnergyResp>();
  const [games, setGames] = useState<GameEnergy[]>([]);
  const [price, setPrice] = useState<string>('');
  const period = u.energyPeriod;

  useEffect(() => {
    const load = () => api.get<EnergyResp>(`/api/energy?range=${period}`).then(setData).catch(() => undefined);
    load(); const t = setInterval(load, 30000); return () => clearInterval(t);
  }, [period]);
  useEffect(() => { api.get<GameEnergy[]>('/api/games').then(setGames).catch(() => undefined); }, []);
  useEffect(() => { if (ss) setPrice(String(ss.energy.pricePerKwh).replace('.', ',')); }, [ss?.energy.pricePerKwh]);

  const cur = ss?.energy.currency ?? 'EUR';
  const p = s?.power;
  // Feste Zeitachse: 24 Stunden / 7 bzw. 30 Tage / 12 Monate – leere Slots bleiben als Nullwert sichtbar.
  const slots = (() => {
    if (!data) return [];
    const now = new Date(); const list: Bucket[] = [];
    const n = period === 'day' ? 24 : period === 'week' ? 7 : period === 'month' ? 30 : 12;
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(now);
      if (period === 'day') { d.setMinutes(0, 0, 0); d.setHours(d.getHours() - i); }
      else if (period === 'year') { d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() - i); }
      else { d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i); }
      const t = Math.floor(d.getTime() / 1000);
      list.push(data.buckets.find(b => b.t === t) ?? { t, measuredWh: 0, estimatedWh: 0, gamingWh: 0, missing: true });
    }
    return list;
  })();
  // Mindestskala, damit wenige Wh nicht wie ein voller Balken wirken (Stunde 100 Wh, Tag 1 kWh, Monat 20 kWh)
  const floorWh = period === 'day' ? 100 : period === 'year' ? 20000 : 1000;
  const maxB = Math.max(floorWh, ...slots.map(b => b.estimatedWh));
  const scaleLbl = maxB >= 1000 ? `${num(maxB / 1000, maxB >= 10000 ? 0 : 1)} kWh` : `${num(maxB)} Wh`;
  const hrs = (h: number) => h < 1 ? `${num(h * 60)} min` : `${num(h, h < 10 ? 1 : 0)} h`;
  const slotSec = period === 'day' ? 3600 : period === 'year' ? 30 * 86400 : 86400;
  const cover = (b: Bucket) => b.missing ? 'keine Aufzeichnung' : has(b.recordedSeconds) ? `${hrs(b.recordedSeconds / 3600)} aufgezeichnet${b.recordedSeconds < slotSec * 0.9 ? ' (Teilzeitraum)' : ''}` : 'Aufzeichnungsdauer unbekannt (ältere Daten)';
  const fmtT = (t: number) => { const d = new Date(t * 1000); return period === 'day' ? `${d.getHours()}h` : period === 'year' ? d.toLocaleDateString('de-DE', { month: 'short' }) : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }); };
  const savePrice = () => {
    const v = parseFloat(price.replace(',', '.'));
    if (ss && Number.isFinite(v) && v >= 0 && v < 10) serverSettings.save({ energy: { ...ss.energy, pricePerKwh: v } }).then(() => api.get<EnergyResp>(`/api/energy?range=${period}`).then(setData));
  };

  return (
    <div className="page energy">
      <h1>Energy Center</h1>
      <p className="lead">Gemessen werden nur CPU-Package und Grafikkarte. Der Gesamtverbrauch ist eine Schätzung aus diesen Messwerten, einer Pauschale für übrige Komponenten und dem Netzteil-Wirkungsgrad. Für exakte Werte hilft nur ein Messgerät an der Steckdose.</p>

      <div className="en-live">
        <div className="en-now">
          <span className="lbl">Jetzt · geschätzt</span>
          <div className="en-big num">{has(p?.estimatedTotalW) ? `≈${num(p!.estimatedTotalW)}` : DASH}<span>W</span></div>
          <small className="dim">{p?.estimateMethod}</small>
        </div>
        <div className="en-parts">
          <div><span className="lbl">CPU gemessen</span><b className="num a1">{has(p?.cpuW) ? `${num(p!.cpuW, 1)} W` : DASH}</b></div>
          <div><span className="lbl">GPU gemessen</span><b className="num a3">{has(p?.gpuW) ? `${num(p!.gpuW, 1)} W` : DASH}</b></div>
          <div><span className="lbl">Ø Leistung 30 Tage</span><b className="num">{has(data?.totals.avgPowerW) ? `${num(data!.totals.avgPowerW)} W` : DASH}</b></div>
          <div><span className="lbl">Spitze 30 Tage</span><b className="num">{has(data?.totals.peakPowerW) ? `${num(data!.totals.peakPowerW)} W` : DASH}</b></div>
        </div>
        <div className="en-chart"><LiveChart series={[{ key: 'power.est', color: theme.c.a2 }, { key: 'gpu.power', color: theme.c.a3, fill: false }, { key: 'cpu.power', color: theme.c.a1, fill: false }]} windowSec={600} min={0} /></div>
      </div>

      <div className="row" style={{ margin: '26px 0 12px' }}>
        <Seg value={period} onChange={v => ui.set({ energyPeriod: v })} options={[['day', 'Tag'], ['week', 'Woche'], ['month', 'Monat'], ['year', 'Jahr']]} />
        <span className="spacer" />
        <label className="row dim">Strompreis
          <input className="input num" style={{ width: 80 }} value={price} onChange={e => setPrice(e.target.value)} onBlur={savePrice} onKeyDown={e => e.key === 'Enter' && savePrice()} aria-label="Strompreis pro kWh" />
          {cur}/kWh
        </label>
      </div>

      <div className="en-grid">
        <div className="en-bars">
          <div className="en-bars-head"><b>{LABEL[period]}</b><span className="dim small en-scale">Skala 0 – {scaleLbl}</span><span className="legend"><span><i style={{ background: 'var(--a2)' }} />Gesamt (Schätzung)</span><span><i style={{ background: 'var(--a3)' }} />davon Gaming</span><span><i className="nodata-key" />keine Aufzeichnung</span></span></div>
          {data && data.buckets.length > 0 && data ? (
            <div className="bars" role="img" aria-label="Energieverbrauch je Zeitraum">
              {slots.map(b => (
                <div key={b.t} className={`bcol ${b.missing ? 'nodata' : ''}`} title={b.missing ? `${fmtT(b.t)}: keine Aufzeichnung (App lief nicht oder kein Leistungssensor)` : `${fmtT(b.t)}: ${num(b.estimatedWh / 1000, 3)} kWh ≈ ${money(b.estimatedWh / 1000 * data.price, cur)} · ${cover(b)}`}>
                  {b.missing ? <div className="b-none" aria-label="keine Daten" /> :
                  <div className="b" style={{ height: `${(b.estimatedWh / maxB) * 100}%` }}><i style={{ height: `${b.estimatedWh ? (b.gamingWh / b.estimatedWh) * 100 : 0}%` }} /></div>}
                  <span>{fmtT(b.t)}</span>
                </div>
              ))}
            </div>
          ) : <div className="empty"><div><b>Noch keine Energiedaten</b>Die Aufzeichnung beginnt automatisch, sobald Leistungssensoren verfügbar sind.</div></div>}
        </div>
        <div className="en-totals">
          <div><span className="lbl">Verbrauch {LABEL[period].toLowerCase()}</span><b className="num">{data ? `${num(data.totals.estimatedKwh, 2)} kWh` : DASH}</b></div>
          <div><span className="lbl">Kosten</span><b className="num a1">{data ? money(data.totals.cost, cur) : DASH}</b></div>
          <div><span className="lbl">davon Gaming</span><b className="num a3">{data ? `${num(data.totals.gamingKwh, 2)} kWh` : DASH}</b></div>
          <div><span className="lbl">Aufgezeichnet im Zeitraum</span><b className="num">{data && has(data.totals.recordedHours) ? hrs(data.totals.recordedHours) : DASH}</b></div>
          <div><span className="lbl">Ø pro aufgezeichnetem Tag</span><b className="num">{data && has(data.totals.avgDailyKwh) ? `${num(data.totals.avgDailyKwh, 2)} kWh` : <span className="dim small">ab 3 Tagen</span>}</b></div>
          <div><span className="lbl">Hochrechnung Jahr</span><b className="num">{data && has(data.totals.projectedYearKwh) ? `${num(data.totals.projectedYearKwh, 0)} kWh · ${money(data.totals.projectedYearCost!, cur)}` : <span className="dim small">noch nicht belastbar</span>}</b></div>
          <div><span className="lbl">Gemessen (CPU+GPU)</span><b className="num">{data ? (has(data.totals.measuredKwh) ? `${num(data.totals.measuredKwh, 2)} kWh` : <span className="dim small">kein Leistungssensor</span>) : DASH}</b></div>
          <small className="dim">{data?.totals.projectionNote}. Alle Gesamtwerte sind Schätzungen; Zeiten ohne Aufzeichnung werden nicht als 0 kWh gezählt.</small>
        </div>
      </div>

      <h2>Energie je Spiel</h2>
      {games.length === 0 ? <p className="dim">Noch keine abgeschlossenen Gaming-Sessions.</p> : (
        <table className="grid">
          <thead><tr><th>Spiel</th><th className="r">Sessions</th><th className="r">Spielzeit</th><th className="r">Ø FPS</th><th className="r">Energie ≈</th><th className="r">Kosten ≈</th><th className="r">kWh / Stunde</th></tr></thead>
          <tbody>{games.map(g => (
            <tr key={g.game}><td>{g.game}</td><td className="r num">{g.sessions}</td><td className="r num">{num(g.totalSeconds / 3600, 1)} h</td><td className="r num">{num(g.avgFps)}</td>
              <td className="r num">{num(g.energyKwh, 2)} kWh</td><td className="r num">{money(g.cost, cur)}</td><td className="r num">{g.totalSeconds > 0 ? num(g.energyKwh / (g.totalSeconds / 3600), 2) : DASH}</td></tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}
