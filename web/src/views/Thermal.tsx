import type { ReactNode } from 'react';
import { useSnapshot } from '../lib/store';
import { useThresholds } from '../lib/metrics';
import { has, num } from '../lib/format';
import { Hud } from '../components/Hud';
import type { NamedValue } from '../lib/types';

// Wissenschaftliche Wärmeskala, unabhängig vom Theme: Blau → Cyan → Gelb → Orange → Rot/Magenta
const STOPS: [number, number[]][] = [[25, [40, 70, 255]], [40, [0, 210, 255]], [55, [60, 255, 170]], [68, [255, 220, 0]], [80, [255, 120, 20]], [92, [255, 30, 70]], [105, [255, 0, 170]]];
export function thermalColor(t: number) {
  if (t <= STOPS[0][0]) return `rgb(${STOPS[0][1].join(',')})`;
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i], [t0, c0] = STOPS[i - 1];
    if (t <= t1) { const k = (t - t0) / (t1 - t0); return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * k)).join(',')})`; }
  }
  return `rgb(${STOPS[STOPS.length - 1][1].join(',')})`;
}

// Gekennzeichnete (unbestätigte/statische) Werte färben nie ein Bauteil ein.
const find = (list: NamedValue[] | undefined, ...keys: string[]) => list?.find(v => !v.flag && keys.some(k => v.name.toLowerCase().includes(k)))?.value;

function Part({ x, y, w, h, t, label, sub, r = 0, board, bare }: { x: number; y: number; w: number; h: number; t?: number; label: string; sub?: ReactNode; r?: number; board?: boolean; bare?: boolean }) {
  const m = has(t);
  const col = m ? thermalColor(t) : undefined;
  return (
    <g className={`tv-part ${m ? 'm' : 'nm'}`}>
      {board ? (
        <>
          <rect x={x} y={y} width={w} height={h} fill={m ? col : 'url(#hatch)'} fillOpacity={m ? 0.1 : 1} stroke={m ? col : 'var(--dim)'} strokeOpacity={0.6} />
          <text x={x + 14} y={y + 26} className="tv-l" fill={m ? col : 'var(--dim)'}>{label} {m ? `${num(t, 0)} °C` : '· nicht gemessen'}</text>
        </>
      ) : <>
      {m && <ellipse cx={x + w / 2} cy={y + h / 2} rx={w * 0.75} ry={h * 0.85} fill={col} opacity={Math.min(0.55, 0.12 + (t - 25) / 140)} filter="url(#bloom)" />}
      <rect x={x} y={y} width={w} height={h} rx={r} fill={m ? col : 'url(#hatch)'} fillOpacity={m ? 0.78 : 1} stroke={m ? col : 'var(--dim)'} strokeOpacity={m ? 1 : 0.4} />
      {!bare && <text x={x + w / 2} y={y + h / 2 - (m ? 4 : 2)} textAnchor="middle" className="tv-l" fill={m ? '#000' : 'var(--dim)'}>{label}</text>}
      {!bare && <text x={x + w / 2} y={y + h / 2 + 14} textAnchor="middle" className="tv-v" fill={m ? '#000' : 'var(--dim)'}>{m ? `${num(t, 0)} °C` : 'nicht gemessen'}</text>}
      {sub}
      </>}
    </g>
  );
}

export function ThermalView() {
  const s = useSnapshot();
  const th = useThresholds();
  const b = s?.board; const g = s?.gpus[0];
  const mbT = find(b?.temps, 'mainboard', 'motherboard', 'system');
  const chipT = find(b?.temps, 'chipset', 'pch');
  const vrmTrusted = b?.vrmTemps.filter(v => !v.flag && has(v.value)) ?? [];
  const vrmT = vrmTrusted.length ? Math.max(...vrmTrusted.map(v => v.value!)) : undefined;
  const nvme = (s?.storage ?? []).filter(d => d.kind === 'NVMe' || d.kind === 'SSD' && /nvme/i.test(d.model ?? ''));
  const other = (s?.storage ?? []).filter(d => !nvme.includes(d));
  const mods = s?.memory?.modules ?? [];
  const caseFans = b?.fans.filter(f => f.kind !== 'pump') ?? [];

  const all: [string, number | undefined, string, string?][] = [
    ['CPU Package', s?.cpu?.packageTemp, 'cpu'], ['GPU Core', g?.temp, 'gpu'], ['GPU Hotspot', g?.hotspotTemp, 'gpu'], ['GPU VRAM', g?.memoryTemp, 'gpu'],
    ['Mainboard', mbT, 'board'], ['Chipsatz', chipT, 'board'], ['VRM', vrmT, 'board'], ['RAM', s?.memory?.temp, 'ram'],
    ...(s?.storage ?? []).map(d => [`${d.volumes.join(' ') || d.kind} ${d.model ?? ''}`, d.temp, 'storage'] as [string, number | undefined, string]),
    ...(b?.temps ?? []).filter(t => t.flag || ![mbT, chipT].includes(t.value)).map(t => [`Mainboard: ${t.name}`, t.value, 'board', t.flag] as [string, number | undefined, string, string?]),
  ];
  const measured = all.filter(a => has(a[1]) && !a[3]).length;

  return (
    <div className="thermal">
      <div className="tv-stage">
        <svg viewBox="0 0 1000 640" className="tv-svg" role="img" aria-label="Thermische Schemaansicht">
          <defs>
            <filter id="bloom" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="28" /></filter>
            <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#000" /><line x1="0" y1="0" x2="0" y2="8" stroke="var(--line)" strokeWidth="2" /></pattern>
          </defs>
          {/* Gehäuse */}
          <path d="M40 20 H960 V620 H40 Z" fill="none" stroke="var(--line)" strokeWidth="2" />
          <path d="M40 500 H960" stroke="var(--line)" strokeDasharray="6 6" />
          <text x="56" y="44" className="tv-case">Gehäuse – Seitenansicht (schematisch)</text>
          {/* Mainboard */}
          <Part x={150} y={60} w={600} h={420} t={mbT} label="Mainboard" board />
          <Part x={300} y={92} w={210} h={44} t={vrmT === -1 ? undefined : vrmT} label="VRM" />
          <Part x={320} y={150} w={170} h={150} t={s?.cpu?.packageTemp} label="CPU" r={4}
            sub={s?.cpu?.throttling ? <text x={405} y={290} textAnchor="middle" className="tv-flag">THROTTLING</text> : undefined} />
          {(mods.length ? mods : [{ slot: 'RAM' }]).slice(0, 4).map((m, i, arr) => (
            <Part key={i} x={540 + i * 34} y={120} w={24} h={210} t={(m as { temp?: number }).temp ?? s?.memory?.temp} label="RAM" bare={arr.length > 1} />
          ))}
          <text x={540 + Math.min(4, Math.max(1, mods.length)) * 17} y={350} textAnchor="middle" className="tv-small">RAM {has(s?.memory?.temp) ? `${num(s!.memory!.temp)} °C` : ''}</text>
          <Part x={600} y={390} w={110} h={70} t={chipT} label="Chipsatz" />
          {nvme.slice(0, 3).map((d, i) => <Part key={d.id} x={180 + i * 140} y={330 + (i % 2) * 0} w={120} h={30} t={d.temp} label={`M.2 ${d.volumes.join(' ')}`} />)}
          {/* Grafikkarte */}
          <g>
            <Part x={160} y={385} w={420} h={95} t={g?.temp} label={g?.name?.replace(/NVIDIA GeForce |AMD Radeon /, '') ?? 'GPU'} />
            {has(g?.hotspotTemp) && <g><circle cx={470} cy={432} r={9} fill={thermalColor(g!.hotspotTemp!)} stroke="#000" /><text x={485} y={437} className="tv-small" fill="#000">Hotspot {num(g!.hotspotTemp)}°</text></g>}
            {has(g?.memoryTemp) && <text x={176} y={470} className="tv-small" fill="#000">VRAM {num(g!.memoryTemp)}°</text>}
          </g>
          {/* Laufwerksschacht */}
          {other.slice(0, 3).map((d, i) => <Part key={d.id} x={800} y={300 + i * 62} w={130} h={50} t={d.temp} label={d.volumes.join(' ') || 'Laufwerk'} />)}
          {/* Netzteil */}
          <Part x={80} y={520} w={300} h={80} label="Netzteil" />
          {/* Gehäuselüfter (nur Anzeige der Drehzahl, keine Temperatur) */}
          {caseFans.slice(0, 4).map((f, i) => (
            <g key={f.name} transform={`translate(${870} ${80 + i * 52})`}>
              <circle r="14" fill="none" stroke="var(--a2)" strokeOpacity=".6" /><path d="M-6 0h12M0-6v12" stroke="var(--a2)" strokeOpacity=".5" />
              <text x="22" y="4" className="tv-small" fill="var(--dim)">{f.name.replace('_', ' ')} · {num(f.rpm)}</text>
            </g>
          ))}
        </svg>
      </div>
      <aside className="tv-side">
        <Hud title="Thermal Vision" code={`${measured} SENSOREN`}>
          <p className="dim small">Gefärbt werden nur Bauteile mit echtem Temperatursensor. Schraffierte Flächen haben keinen Messwert – es werden keine Temperaturen geschätzt.</p>
          <div className="tv-scale"><i style={{ background: `linear-gradient(90deg, ${[25, 40, 55, 68, 80, 92, 105].map(thermalColor).join(',')})` }} /><span>25 °C</span><span>65</span><span>105 °C</span></div>
          <ul className="tv-list">
            {all.map(([l, v, , flag]) => (
              <li key={l} className={has(v) && !flag ? '' : 'dim'} title={flag ? `${flag} – siehe Hardware Lab` : undefined}>
                <i style={{ background: has(v) && !flag ? thermalColor(v) : 'transparent', borderColor: has(v) && !flag ? 'transparent' : 'var(--dim)' }} />
                <span className="ell">{l}{flag && <span className="flag-badge unbestaetigt">{flag.split(' – ')[0]}</span>}</span>
                <b className="num" style={{ color: has(v) && !flag && v >= Math.min(th.cpuTempWarn, th.gpuTempWarn) ? 'var(--hot)' : undefined }}>{has(v) ? `${num(v, 1)} °C` : '—'}</b>
              </li>
            ))}
          </ul>
        </Hud>
      </aside>
    </div>
  );
}
