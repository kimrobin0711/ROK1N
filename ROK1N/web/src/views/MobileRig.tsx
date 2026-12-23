import { useCallback, useMemo, useState } from 'react';
import { useSnapshot } from '../lib/store';
import { has, num } from '../lib/format';
import { Seg } from '../components/Hud';
import { DetailDrawer } from '../components/DetailDrawer';
import { widgetDef } from '../widgets/registry';
import { XrayScene, buildScene, thermalColor, loadColor, type Mode } from './Thermal';

/** Hardware-Grafiken vom PC in Handygröße: dieselben Komponenten wie im Command Center, untereinander. */
const CARDS: [type: string, label: string][] = [['gpu', 'Grafikkarte'], ['cpu', 'Prozessor'], ['ram', 'Arbeitsspeicher'], ['storage', 'Laufwerke']];

/**
 * „Rig“ auf dem iPhone: Röntgenblick ins Gehäuse (dieselbe Szene wie Thermal Vision) und die
 * Hardware-Grafiken. Gefärbt wird nur, was gemessen wird – nicht gemessene Bauteile bleiben neutral.
 */
export function MobileRig() {
  const s = useSnapshot();
  const [mode, setMode] = useState<Mode>('temp');
  const [labels, setLabels] = useState(false);
  const [airflow, setAirflow] = useState(true);
  const [explode, setExplode] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const close = useCallback(() => setDetail(null), []);
  const scene = useMemo(() => buildScene(s), [s]);
  const part = scene.parts.find(p => p.id === sel);
  const measured = scene.parts.filter(p => p.measured).length;
  const value = (p: (typeof scene.parts)[number]) =>
    mode === 'load' ? (has(p.load) ? `${num(p.load)} %` : '—') : p.measured && has(p.temp) ? `${num(p.temp, 1)} °C` : p.flag ? 'unbestätigt' : '—';
  const swatch = (p: (typeof scene.parts)[number]) =>
    mode === 'load' ? (has(p.load) ? loadColor(p.load) : 'transparent') : p.measured && has(p.temp) ? thermalColor(p.temp) : 'transparent';

  return (
    <div className="m-rig">
      <DetailDrawer type={detail} onClose={close} />
      <section className="m-xr">
        <div className="m-xr-head">
          <b>X-RAY</b><span className="dim small">{measured} Bauteile gemessen</span>
        </div>
        <Seg value={mode} onChange={setMode} options={[['hw', 'Hardware'], ['temp', 'Thermisch'], ['load', 'Last']]} />
        <div className="m-xr-stage">
          <XrayScene mode={mode} labels={labels} airflow={airflow && scene.hasCaseFans} explode={explode} selected={sel} onSelect={id => setSel(id === sel ? null : id)} />
        </div>
        <div className="m-chips">
          <button className={labels ? 'on' : ''} onClick={() => setLabels(v => !v)} aria-pressed={labels}>Beschriftung</button>
          <button className={airflow ? 'on' : ''} onClick={() => setAirflow(v => !v)} aria-pressed={airflow} disabled={!scene.hasCaseFans}>Luftstrom</button>
          <button className={explode ? 'on' : ''} onClick={() => setExplode(v => !v)} aria-pressed={explode}>Explosion</button>
        </div>
        {mode !== 'hw' && (
          <div className="tv-scale">
            <i style={{ background: `linear-gradient(90deg, ${(mode === 'load' ? [0, 25, 50, 75, 100].map(loadColor) : [25, 40, 55, 68, 80, 92, 105].map(thermalColor)).join(',')})` }} />
            <span>{mode === 'load' ? '0 %' : '25 °C'}</span><span>{mode === 'load' ? '50' : '65'}</span><span>{mode === 'load' ? '100 %' : '105 °C'}</span>
          </div>
        )}
        {part ? (
          <div className="m-xr-detail">
            <div className="row"><b>{part.label}</b><button className="btn sm ghost" onClick={() => setSel(null)}>Schließen</button></div>
            <dl className="dd-kv one">{part.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl>
            {!part.measured && <p className="dim small">Für dieses Bauteil gibt es keinen Temperatursensor. Es wird keine Temperatur geschätzt.</p>}
          </div>
        ) : (
          <ul className="tv-list m-xr-list">
            {scene.parts.filter(p => p.kind !== 'psu' && p.kind !== 'board').map(p => (
              <li key={p.id} className={p.measured || mode === 'load' ? '' : 'dim'} onClick={() => setSel(p.id)}>
                <i style={{ background: swatch(p), borderColor: swatch(p) === 'transparent' ? 'var(--dim)' : 'transparent' }} />
                <span className="ell">{p.label}</span><b className="num">{value(p)}</b>
              </li>
            ))}
          </ul>
        )}
        <p className="dim small">Bauteil antippen für Details. Lage und Größe sind angenähert, der Luftstrom ist schematisch. Die Karten darunter öffnen beim Antippen den Verlauf.</p>
      </section>

      {CARDS.map(([type, label]) => {
        const def = widgetDef(type);
        if (!def) return null;
        return (
          <section key={type} className={`m-hw m-hw-${type}`} role="button" tabIndex={0} aria-label={`${label}: Verlauf und Details öffnen`}
            onClick={() => setDetail(type)} onKeyDown={e => { if (e.key === 'Enter') setDetail(type); }}>
            <div className="cell-in">{def.render({ s, config: {}, w: 0, h: 0 })}</div>
          </section>
        );
      })}
    </div>
  );
}
