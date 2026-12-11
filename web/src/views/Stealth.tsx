import { useSnapshot } from '../lib/store';
import { useThresholds } from '../lib/metrics';
import { useUi } from '../lib/ui';
import { bytesRate, gb, has, num, DASH } from '../lib/format';
import { SystemCore } from '../components/SystemCore';
import { Bar } from '../components/Hud';
import { LiveChart } from '../components/LiveChart';
import { themeById } from '../lib/themes';
import { navigate } from '../lib/router';
import { desktop } from '../lib/desktop';

/** Schmale Monitoring-Leiste (Desktop: eigenes Fenster am Bildschirmrand). */
export function StealthView() {
  const s = useSnapshot();
  const th = useThresholds();
  const u = useUi();
  const theme = themeById(u.theme);
  const has_ = (k: string) => u.stealth.items.includes(k);
  const c = s?.cpu, g = s?.gpus[0], m = s?.memory, n = s?.network, f = s?.frames;
  const hotC = has(c?.packageTemp) && c!.packageTemp! >= th.cpuTempWarn, hotG = has(g?.temp) && g!.temp! >= th.gpuTempWarn;
  const d = bytesRate(n?.downBps), up = bytesRate(n?.upBps);

  return (
    <div className="stealth">
      <header>
        <b>RØK1N</b><span className="dim">{s?.systemName}</span>
        {!desktop.available && <button className="btn sm ghost" onClick={() => navigate('/')}>Dashboard</button>}
        {desktop.available && <span className="st-actions">
          <button className="btn sm ghost" title="Hauptfenster öffnen (Strg+Alt+N)" onClick={() => desktop.send('showMain')}>Dashboard</button>
          <button className="btn sm ghost" title="Stealth-Leiste schließen (Strg+Alt+S)" onClick={() => desktop.send('stealth', false)}>×</button>
        </span>}
      </header>
      {s?.isDemo && <div className="demo-flag" style={{ margin: '0 12px 8px' }}>DEMO · simuliert</div>}
      {has_('core') && <div className="st-core"><SystemCore compact /><div className="st-score num">{s?.health?.score ?? DASH}</div></div>}
      {has_('fps') && f?.available && (
        <div className="st-block st-fps"><div className="num big">{num(f.fps)}<small>FPS</small></div><div className="dim">1% {num(f.low1)} · {num(f.frameTimeMs, 1)} ms</div></div>
      )}
      {has_('cpu') && <div className="st-block"><div className="st-row"><span>CPU</span><b className="num">{num(c?.load)}%</b><b className={`num ${hotC ? 'hot' : ''}`}>{has(c?.packageTemp) ? `${num(c!.packageTemp)}°` : DASH}</b></div><Bar value={c?.load} seg /></div>}
      {has_('gpu') && <div className="st-block"><div className="st-row"><span>GPU</span><b className="num">{num(g?.load)}%</b><b className={`num ${hotG ? 'hot' : ''}`}>{has(g?.temp) ? `${num(g!.temp)}°` : DASH}</b></div><Bar value={g?.load} color="var(--a3)" seg />
        <div className="st-row dim small"><span>VRAM</span><span className="num">{has(g?.memoryUsedMb) ? `${num(g!.memoryUsedMb! / 1024, 1)} GB` : DASH}</span><span className="num">{num(g?.power)} W</span></div></div>}
      {has_('ram') && <div className="st-block"><div className="st-row"><span>RAM</span><b className="num">{num(m?.load)}%</b><span className="num dim">{gb(m?.usedMb)}</span></div><Bar value={m?.load} color="var(--a2)" seg /></div>}
      {has_('net') && <div className="st-block"><div className="st-row"><span>NET</span><span className="num a1">↓ {d.v} {d.u}</span></div><div className="st-row"><span /><span className="num a3">↑ {up.v} {up.u}</span></div><div className="st-row dim small"><span>Ping</span><span className="num">{num(n?.latencyMs)} ms</span></div></div>}
      <div className="st-chart"><LiveChart series={[{ key: 'cpu.load', color: theme.c.a1 }, { key: 'gpu.load', color: theme.c.a3, fill: false }]} windowSec={120} min={0} max={100} grid={false} /></div>
      {has_('alerts') && (s?.alerts.length ?? 0) > 0 && <div className="st-alerts">{s!.alerts.slice(0, 3).map(a => <div key={a.id} data-sev={a.severity}>{a.title}</div>)}</div>}
      {has(s?.power?.estimatedTotalW) && <div className="st-foot dim small">≈{num(s!.power!.estimatedTotalW)} W geschätzt</div>}
    </div>
  );
}
