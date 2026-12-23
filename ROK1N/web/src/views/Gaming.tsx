import { useEffect, useState } from 'react';
import { useSnapshot } from '../lib/store';
import { useThresholds } from '../lib/metrics';
import { useUi } from '../lib/ui';
import { themeById } from '../lib/themes';
import { api } from '../lib/api';
import { Hud, Bar, Empty } from '../components/Hud';
import { RadialGauge } from '../components/RadialGauge';
import { LiveChart } from '../components/LiveChart';
import { FrameTimeGraph } from '../components/Flows';
import { dateTime, duration, has, num, DASH, gb } from '../lib/format';
import { navigate } from '../lib/router';

export interface SessionRow { id: number; game: string; start: number; end?: number; avgFps?: number; low1?: number; low01?: number; frames?: number; maxGpuTemp?: number; maxCpuTemp?: number; avgPowerW?: number; energyWh?: number; durationSeconds: number; cost?: number; active: boolean; detection: string; avgCpuLoad?: number; avgGpuLoad?: number }

const LOW_HINT = '1% Low = 1000 ÷ 99. Perzentil der Frametimes, 0,1% Low = 1000 ÷ 99,9. Perzentil (Auswertefenster bis 30 s).';
export const STATE_TITLE: Record<string, string> = {
  no_source: 'FPS-Quelle nicht aktiv', no_permission: 'Berechtigung fehlt', no_game: 'Kein Spiel im Vordergrund',
  paused: 'Spiel pausiert – keine neuen Frames', background: 'Spiel im Hintergrund', error: 'FPS-Erfassung gestört',
};

export function GamingView() {
  const s = useSnapshot();
  const th = useThresholds();
  const theme = themeById(useUi().theme);
  const f = s?.frames; const g = s?.gpus[0]; const c = s?.cpu; const m = s?.memory;
  const sess = s?.activeSession;
  const [recent, setRecent] = useState<SessionRow[]>([]);
  useEffect(() => { api.get<SessionRow[]>('/api/sessions?limit=6').then(setRecent).catch(() => undefined); }, [sess?.id]);

  return (
    <div className="gaming">
      <div className="g-fps">
        <Hud title={sess?.game ?? f?.processName ?? 'Kein Spiel erkannt'} code={sess ? `SESSION ${duration(sess.durationSeconds)}` : f?.source?.toUpperCase()}>
          {f?.available ? (
            <div className="g-fps-in">
              <div className="g-fps-big num">{num(f.fps)}<span>FPS</span></div>
              <div className="g-fps-lows">
                <div className={f.low1Preliminary ? 'prelim' : ''} title={LOW_HINT}><b className="num">{num(f.low1)}</b><span>1% Low{f.low1Preliminary && ' · vorläufig'}</span></div>
                <div className={f.low01Preliminary ? 'prelim' : ''} title={LOW_HINT}><b className="num">{num(f.low01)}</b><span>0,1% Low{f.low01Preliminary && ' · vorläufig'}</span></div>
                <div><b className="num">{num(f.frameTimeMs, 2)}</b><span>Frametime Ø (ms)</span></div>
                <div title="99. Perzentil der Frametimes im Auswertefenster"><b className="num">{num(f.frameTimeP99Ms, 1)}</b><span>Frametime P99 (ms)</span></div>
              </div>
              <p className="g-window dim small">Lows aus {num(f.sampleCount)} Frames der letzten {num(f.windowSeconds)} s{(f.low1Preliminary || f.low01Preliminary) && ' – vorläufig, bis genug Frames vorliegen (1% ab 500, 0,1% ab 3 000 Frames und 10 s)'}</p>
              {sess && has(sess.low1) && <p className="g-window small">Session: Ø {num(sess.avgFps)} FPS · 1% Low {num(sess.low1)} · 0,1% Low {num(sess.low01)}{sess.lowsPreliminary && ' (vorläufig)'} · {num(sess.frames)} Frames</p>}
              <div className="g-ft"><FrameTimeGraph /></div>
            </div>
          ) : (
            <Empty title={STATE_TITLE[f?.state ?? 'no_source'] ?? 'FPS nicht verfügbar'}>
              <p>{f?.reason ?? 'PresentMon ist nicht aktiv.'}</p>
              <p className="dim small">FPS und Frametimes werden über Intel PresentMon gemessen (ETW, keine Injektion ins Spiel). Voraussetzungen: PresentMon.exe im Ordner „tools“ der App sowie Adminrechte oder Mitgliedschaft in der Gruppe „Leistungsprotokollbenutzer“.</p>
              <button className="btn sm" onClick={() => navigate('/settings#gaming')}>Gaming-Einstellungen öffnen</button>
            </Empty>
          )}
        </Hud>
      </div>

      <div className="g-gauges">
        <RadialGauge value={g?.load} label="GPU-Last" unit="%" color="var(--a3)" />
        <RadialGauge value={c?.load} label="CPU-Last" unit="%" />
        <RadialGauge value={g?.temp} min={20} max={100} label="GPU" unit="°C" warn={th.gpuTempWarn} crit={th.gpuTempCritical} color="var(--a3)" sub={has(g?.hotspotTemp) ? `Hotspot ${num(g!.hotspotTemp)} °C` : undefined} />
        <RadialGauge value={c?.packageTemp} min={20} max={105} label="CPU" unit="°C" warn={th.cpuTempWarn} crit={th.cpuTempCritical} />
      </div>

      <div className="g-mem">
        <Hud title="Speicher & Leistung" code="LIVE">
          <div className="g-bars">
            <label>VRAM</label><Bar value={g?.memoryLoad} color="var(--a3)" seg /><span className="num">{has(g?.memoryUsedMb) ? `${num(g!.memoryUsedMb! / 1024, 1)} / ${num((g?.memoryTotalMb ?? 0) / 1024, 0)} GB` : DASH}</span>
            <label>RAM</label><Bar value={m?.load} color="var(--a2)" seg /><span className="num">{gb(m?.usedMb)} / {gb(m?.totalMb, 0)}</span>
            <label>GPU-Power</label><Bar value={g?.power} max={g?.powerLimit ?? 450} color="var(--a3)" seg /><span className="num">{num(g?.power)} W{has(g?.powerLimit) ? ` / ${num(g!.powerLimit)} W` : ''}</span>
            <label>CPU-Power</label><Bar value={c?.power} max={250} seg /><span className="num">{num(c?.power)} W</span>
            <label>System ≈</label><Bar value={s?.power?.estimatedTotalW} max={th.powerWarnW} color="var(--a2)" seg /><span className="num">{has(s?.power?.estimatedTotalW) ? `≈${num(s!.power!.estimatedTotalW)} W` : DASH}</span>
          </div>
          <p className="dim small">GPU-Takt {num(g?.coreClock)} MHz · CPU max. {num(c?.maxClock)} MHz · Systemverbrauch ist eine Schätzung.</p>
        </Hud>
      </div>

      <div className="g-chart">
        <Hud title="FPS-Verlauf" code="10 MIN · LÜCKE = KEINE FRAMES" extra={<span className="legend"><span><i style={{ background: theme.c.a1 }} />FPS</span><span><i style={{ background: theme.c.hot }} />1% Low</span></span>}>
          <LiveChart series={[{ key: 'fps', color: theme.c.a1 }, { key: 'fps.low1', color: theme.c.hot, fill: false }]} windowSec={600} min={0} emptyText="In den letzten 10 Minuten wurden keine Spiel-Frames gemessen." />
        </Hud>
      </div>

      <div className="g-sessions">
        <Hud title="Letzte Sessions" code="AUTOMATISCH ERKANNT" extra={<button className="btn sm ghost" onClick={() => navigate('/history#sessions')}>Alle vergleichen</button>}>
          {recent.length === 0 ? <Empty title="Noch keine Sessions">Spiele werden automatisch erkannt und ab 2 Minuten Spielzeit gespeichert.</Empty> : (
            <table className="grid"><thead><tr><th>Spiel</th><th>Start</th><th className="r">Dauer</th><th className="r">Ø FPS</th><th className="r">1% Low</th><th className="r">0,1% Low</th><th className="r">GPU max.</th><th className="r">Energie ≈</th></tr></thead>
              <tbody>{recent.map(r => <tr key={r.id}><td>{r.game}{r.active && <span className="a1"> ● läuft</span>}</td><td>{dateTime(r.start)}</td><td className="r">{duration(r.durationSeconds)}</td><td className="r num">{num(r.avgFps)}</td><td className="r num">{num(r.low1)}</td><td className="r num">{num(r.low01)}</td><td className="r num">{has(r.maxGpuTemp) ? `${num(r.maxGpuTemp)} °C` : DASH}</td><td className="r num">{has(r.energyWh) ? `${num(r.energyWh / 1000, 2)} kWh` : DASH}</td></tr>)}</tbody>
            </table>
          )}
        </Hud>
      </div>
    </div>
  );
}
