import type { CSSProperties } from 'react';
import type { CpuInfo, GpuInfo, MemoryInfo, FanInfo } from '../lib/types';
import { has, num, mhz, gb } from '../lib/format';
import { useThresholds } from '../lib/metrics';
import { mix, themeById } from '../lib/themes';
import { useUi } from '../lib/ui';

function heatColor(t: number | undefined, warn: number, crit: number, base: string, hot: string) {
  if (!has(t)) return base;
  return mix(base, hot, Math.max(0, Math.min(1, (t - (warn - 30)) / (crit - (warn - 30)))));
}

/* ======================== CPU: Prozessor-Die mit leuchtenden Kernen ======================== */
/** Chiplet-Aufbau (CCD + I/O-Die) nur bei Ryzen-Desktop-CPUs; APUs/Notebooks sind monolithisch. */
export function cpuLayout(cpu?: CpuInfo) {
  const name = cpu?.name ?? '';
  const cores = cpu?.cores.length || cpu?.physicalCores || 0;
  const amd = /AMD|Ryzen/i.test(name) || /AMD/i.test(cpu?.vendor ?? '');
  const chiplet = amd && /Ryzen/i.test(name) && !/\d{4}(G|GE|U|H|HS|HX)\b/i.test(name);
  const ccds = chiplet ? Math.max(1, Math.ceil(cores / 8)) : 0;
  const tpc = cpu?.threadsPerCore ?? (cores && cpu?.threadLoads.length ? Math.max(1, Math.round(cpu.threadLoads.length / cores)) : 1);
  return { cores, ccds, vcache: /X3D/i.test(name), tpc, threads: cpu?.logicalProcessors ?? (cpu?.threadLoads.length || cores * tpc) };
}

export function CpuDie({ cpu }: { cpu?: CpuInfo }) {
  const th = useThresholds();
  const theme = themeById(useUi().theme);
  const cores = cpu?.cores ?? [];
  const L = cpuLayout(cpu);
  const n = Math.max(1, L.cores || 8);
  const pins = Array.from({ length: 22 }, (_, i) => 18 + i * 7.5);

  // Kernpositionen: Chiplet → je CCD 2 Reihen à 4 Kerne um den L3-Cache; monolithisch → Raster
  type Tile = { i: number; x: number; y: number; w: number; h: number };
  const tiles: Tile[] = [];
  const blocks: { x: number; y: number; w: number; h: number; label: string; cache?: { x: number; y: number; w: number; h: number; label: string } }[] = [];
  if (L.ccds > 0) {
    const ccdW = L.ccds === 1 ? 128 : 62, ccdH = 92, top = 30;
    for (let c = 0; c < L.ccds; c++) {
      const x0 = L.ccds === 1 ? 36 : 34 + c * 70;
      const perCcd = Math.min(8, n - c * 8);
      const cols = L.ccds === 1 ? 4 : 2, rowsPerHalf = Math.ceil(perCcd / 2 / cols);
      const cacheH = 14, half = (ccdH - 8 - cacheH - 4) / 2;
      const tw = (ccdW - 8 - (cols - 1) * 3) / cols, thh = (half - (rowsPerHalf - 1) * 3) / rowsPerHalf;
      blocks.push({ x: x0, y: top, w: ccdW, h: ccdH, label: `CCD${L.ccds > 1 ? c + 1 : ''}`, cache: { x: x0 + 4, y: top + 4 + half + 2, w: ccdW - 8, h: cacheH, label: L.vcache ? 'L3 · 3D V-Cache' : 'L3-Cache' } });
      for (let k = 0; k < perCcd; k++) {
        const halfIdx = k < perCcd / 2 ? 0 : 1, kk = halfIdx ? k - Math.ceil(perCcd / 2) : k;
        const col = kk % cols, row = Math.floor(kk / cols);
        const y = halfIdx === 0 ? top + 4 + row * (thh + 3) : top + 4 + half + cacheH + 4 + row * (thh + 3);
        tiles.push({ i: c * 8 + k, x: x0 + 4 + col * (tw + 3), y, w: tw, h: thh });
      }
    }
    blocks.push({ x: 56, y: 132, w: 88, h: 38, label: 'I/O-Die' });
  } else {
    const cols = n <= 4 ? n : n <= 16 ? 4 : n <= 24 ? 6 : 8, rows = Math.ceil(n / cols);
    const die = { x: 40, y: 40, w: 120, h: 120 }, gap = 4;
    const tw = (die.w - 12 - gap * (cols - 1)) / cols, thh = (die.h - 12 - gap * (rows - 1)) / rows;
    blocks.push({ x: die.x, y: die.y, w: die.w, h: die.h, label: '' });
    for (let i = 0; i < n; i++) tiles.push({ i, x: die.x + 6 + (i % cols) * (tw + gap), y: die.y + 6 + Math.floor(i / cols) * (thh + gap), w: tw, h: thh });
  }

  return (
    <svg viewBox="0 0 200 200" className="cpu-die" role="img" aria-label={`CPU schematisch: ${n} Kerne, ${L.threads} Threads`}>
      <defs>
        <filter id="coreGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4" /></filter>
        <linearGradient id="ihs" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={theme.c.line} /><stop offset="1" stopColor="#000" /></linearGradient>
      </defs>
      <rect x="10" y="10" width="180" height="180" fill="none" stroke={theme.c.line} strokeWidth="1" />
      {pins.map(p => <g key={p} fill={theme.c.dim} opacity=".35">
        <rect x={p} y="4" width="2.4" height="4" /><rect x={p} y="192" width="2.4" height="4" />
        <rect x="4" y={p} width="4" height="2.4" /><rect x="192" y={p} width="4" height="2.4" />
      </g>)}
      <path d="M26 18h148l8 8v148l-8 8H26l-8-8V26z" fill="url(#ihs)" opacity=".55" stroke={mix(theme.c.a1, theme.c.line, 0.6)} strokeWidth="1" />
      {blocks.map((b, k) => (
        <g key={k}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#000" stroke={theme.c.dim} strokeOpacity=".6" strokeWidth=".8" />
          {b.label && !b.cache && <>
            {/* I/O-Die: Speicher-, PCIe- und Infinity-Fabric-Bereiche (schematisch) */}
            <path d={`M${b.x + 6} ${b.y + 8}h${b.w - 12}M${b.x + 6} ${b.y + b.h - 8}h${b.w - 12}`} stroke={theme.c.line} strokeWidth="1.4" strokeDasharray="2 2" />
            <text x={b.x + b.w / 2} y={b.y + b.h / 2 + 2.5} textAnchor="middle" fontSize="7" fill={theme.c.dim} fontFamily="var(--f-num)" letterSpacing="1">{b.label}</text>
          </>}
          {b.cache && <>
            <rect x={b.cache.x} y={b.cache.y} width={b.cache.w} height={b.cache.h} fill={mix(theme.c.a2, '#000', 0.82)} stroke={theme.c.a2} strokeOpacity={L.vcache ? 0.8 : 0.35} strokeWidth=".6" />
            <text x={b.cache.x + b.cache.w / 2} y={b.cache.y + b.cache.h / 2 + 2.2} textAnchor="middle" fontSize={L.ccds > 1 ? 4.6 : 6} fill={L.vcache ? theme.c.a2 : theme.c.dim} fontFamily="var(--f-num)" letterSpacing=".6">{b.cache.label}</text>
            {L.ccds > 1 && <text x={b.x + 2} y={b.y - 2} fontSize="5" fill={theme.c.dim} fontFamily="var(--f-num)">{b.label}</text>}
          </>}
        </g>
      ))}
      {L.ccds > 0 && <path d={`M100 ${30 + 92}V132`} stroke={theme.c.a1} strokeOpacity=".35" strokeWidth="1.2" strokeDasharray="1.5 1.5" />}
      {tiles.map(({ i, x, y, w, h }) => {
        const c = cores[i];
        const load = has(c?.load) ? c!.load! / 100 : 0;
        const color = heatColor(c?.temp ?? cpu?.packageTemp, th.cpuTempWarn, th.cpuTempCritical, theme.c.a1, theme.c.hot);
        const threads = c?.threads ?? cpu?.threadLoads.slice(i * L.tpc, i * L.tpc + L.tpc) ?? [];
        const ck = mhz(c?.clock), ef = mhz(c?.effectiveClock);
        const dark = load > 0.6;
        return (
          <g key={i}>
            <title>{`Kern ${i}${threads.length ? ` · Threads ${threads.map(t => has(t) ? `${num(t)} %` : '–').join(' / ')}` : ''}${has(c?.clock) ? ` · gemeldeter Takt ${ck.v} ${ck.u}` : ''}${has(c?.effectiveClock) ? ` · effektiver Takt ${ef.v} ${ef.u}` : ''}`}</title>
            {load > 0.35 && theme.glow > 0 && <rect x={x} y={y} width={w} height={h} fill={color} opacity={(load - 0.3) * 0.9 * theme.glow} filter="url(#coreGlow)" style={{ transition: 'opacity .6s' }} />}
            <rect x={x} y={y} width={w} height={h} fill={color} fillOpacity={0.06 + load * 0.62} stroke={color} strokeOpacity={0.35 + load * 0.5} strokeWidth=".7" style={{ transition: 'fill-opacity .6s, fill .8s' }} />
            <text x={x + 2.5} y={y + 7} fontSize="5.6" fill={dark ? '#000' : theme.c.ink} fontFamily="var(--f-num)" opacity=".9">C{i}</text>
            {h > 22 && w > 22 && <text x={x + w - 2.5} y={y + 7} fontSize="4.8" textAnchor="end" fill={dark ? '#000' : theme.c.dim} fontFamily="var(--f-num)">{ck.v}</text>}
            {threads.map((tl, j) => {
              const bw = Math.max(2, (w - 6) / Math.max(1, threads.length) - 1.5);
              const maxH = h - 12, bh = maxH * (has(tl) ? tl / 100 : 0);
              return <g key={j}>
                <rect x={x + 3 + j * (bw + 1.5)} y={y + h - 3 - maxH} width={bw} height={maxH} fill="none" stroke={dark ? '#000' : color} strokeOpacity=".25" strokeWidth=".4" />
                <rect x={x + 3 + j * (bw + 1.5)} y={y + h - 3 - bh} width={bw} height={bh} fill={dark ? '#000' : color} opacity=".8" style={{ transition: 'height .5s, y .5s' }} />
              </g>;
            })}
          </g>
        );
      })}
      <text x="100" y="15.5" textAnchor="middle" fontSize="6" fill={theme.c.dim} fontFamily="var(--f-num)" letterSpacing="1.2">{n} KERNE · {L.threads} THREADS</text>
      <text x="186" y="187" textAnchor="end" fontSize="4.6" fill={theme.c.dim} fontFamily="var(--f-num)" opacity=".7">schematisch</text>
    </svg>
  );
}

/* ======================== GPU: stilisierte Grafikkarte mit echten Lüfterdrehzahlen ======================== */
function fanDuration(f?: FanInfo): number | undefined {
  // Visuelle Geschwindigkeit stark verlangsamt (kein Stroboskop-Effekt), aber proportional zur echten Drehzahl.
  if (!f) return undefined;
  if (has(f.rpm)) return f.rpm <= 1 ? 0 : 60 / (f.rpm * 0.06);
  if (has(f.percent)) return f.percent <= 0 ? 0 : 60 / (f.percent * 30 * 0.06);
  return undefined;
}

export function GpuCard({ gpu }: { gpu?: GpuInfo }) {
  const th = useThresholds();
  const theme = themeById(useUi().theme);
  const fans = gpu?.fans ?? [];
  const nFans = Math.min(3, Math.max(2, fans.length));
  const tColor = heatColor(gpu?.temp, th.gpuTempWarn, th.gpuTempCritical, theme.c.a3, theme.c.hot);
  const load = has(gpu?.load) ? gpu!.load! / 100 : 0;
  const fw = 360 / nFans;
  const geo = Array.from({ length: nFans }, (_, i) => ({ cx: 20 + fw * i + fw / 2, cy: 78, r: Math.min(56, fw / 2 - 8) }));
  const W = 400, H = 168;

  // Rotoren sind eigene HTML-Ebenen: Die Rotation läuft rein im Compositor (GPU), die Karte wird nicht neu gezeichnet.
  return (
    <div className="gpu-vis">
      <div className="gpu-frame">
        <svg viewBox={`0 0 ${W} ${H}`} className="gpu-card" role="img" aria-label="Grafikkarte">
          <defs>
            <linearGradient id="shroud" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={mix(theme.c.line, '#ffffff', 0.04)} /><stop offset="1" stopColor="#000" /></linearGradient>
          </defs>
          <path d="M8 18 L30 6 H372 L392 18 V138 L380 150 H20 L8 138 Z" fill="url(#shroud)" stroke={mix(tColor, theme.c.line, 0.45)} strokeWidth="1.2" style={{ transition: 'stroke 1s' }} />
          <path d="M36 10 H200" stroke={tColor} strokeWidth="2" opacity={0.5 + load * 0.5} style={{ transition: 'stroke 1s, opacity 1s' }} />
          <path d="M210 10 H250 M258 10 H266" stroke={theme.c.dim} strokeWidth="2" />
          {geo.map(({ cx, cy, r }, i) => (
            <g key={i}>
              <circle cx={cx} cy={cy} r={r + 6} fill="#000" stroke={theme.c.line} />
              <circle cx={cx} cy={cy} r={r + 2} fill="none" stroke={mix(tColor, theme.c.dim, 0.5)} strokeOpacity=".5" strokeDasharray="2 5" />
            </g>
          ))}
          <path d="M70 150 V158 H190 V150 M198 150 V158 H260 V150" fill="none" stroke={theme.c.dim} strokeOpacity=".6" />
          <text x="384" y="144" textAnchor="end" fontSize="7" fill={theme.c.dim} fontFamily="var(--f-num)" letterSpacing="1.2">{(gpu?.vendor ?? 'GPU').toUpperCase()}</text>
        </svg>
        <div className="gpu-glow" style={{ background: tColor, opacity: (0.15 + load * 0.45) * theme.glow }} />
        {geo.map(({ cx, cy, r }, i) => {
          const f = fans[i];
          const dur = fanDuration(f);
          const spinning = dur !== undefined && dur > 0;
          const pos: CSSProperties = { left: `${((cx - r) / W) * 100}%`, top: `${((cy - r) / H) * 100}%`, width: `${((2 * r) / W) * 100}%`, height: `${((2 * r) / H) * 100}%` };
          return (
            <div key={i} className="gpu-fan" style={pos}>
              <svg viewBox="-1 -1 2 2" className="rotor" style={{ animation: spinning ? `spin ${Math.min(30, dur!).toFixed(2)}s linear infinite` : undefined }}>
                {Array.from({ length: 9 }, (_, b) => (
                  <path key={b} transform={`rotate(${b * 40})`} d="M0 -0.26 C 0.32 -0.42, 0.38 -0.8, 0.12 -0.98 L -0.06 -0.9 C 0.1 -0.7, 0.05 -0.45, 0 -0.26 Z"
                    fill={mix(theme.c.dim, '#000', 0.35)} stroke={mix(theme.c.a1, theme.c.dim, 0.55)} strokeWidth=".012" />
                ))}
              </svg>
              <div className="hub" style={{ borderColor: tColor }}>
                <b>{f && has(f.rpm) ? num(f.rpm) : f && has(f.percent) ? `${num(f.percent)}%` : 'n/a'}</b>
                <span>{f && has(f.rpm) ? (f.rpm <= 1 ? 'Zero-Fan' : 'RPM') : f && has(f.percent) ? 'Duty' : 'kein Sensor'}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ======================== RAM: Module mit Füllstand ======================== */
export function RamSticks({ mem }: { mem?: MemoryInfo }) {
  const theme = themeById(useUi().theme);
  const th = useThresholds();
  const mods = mem?.modules.length ? mem.modules : [{ slot: 'RAM', capacityMb: mem?.totalMb } as MemoryInfo['modules'][number]];
  const load = has(mem?.load) ? mem!.load! / 100 : 0;
  const color = has(mem?.load) && mem!.load! >= th.ramLoadCritical ? theme.c.hot : has(mem?.load) && mem!.load! >= th.ramLoadWarn ? mix(theme.c.a2, theme.c.hot, 0.5) : theme.c.a2;
  const n = mods.length, W = 26, gap = 10, total = n * W + (n - 1) * gap;
  return (
    <svg viewBox={`0 0 ${Math.max(total + 8, 80)} 150`} className="ram-sticks" preserveAspectRatio="xMidYMid meet" role="img" aria-label={`RAM ${num(mem?.load)} %`}>
      {mods.map((m, i) => {
        const x = 4 + i * (W + gap) + Math.max(0, (Math.max(total + 8, 80) - total - 8) / 2);
        const fillH = 118 * load;
        return (
          <g key={i}>
            <path d={`M${x} 6 h${W} v136 h${-W * 0.42} v-4 h${-W * 0.16} v4 h${-W * 0.42} z`} fill="#000" stroke={theme.c.line} />
            <rect x={x + 3} y={10 + 118 - fillH} width={W - 6} height={fillH} fill={color} opacity=".22" style={{ transition: 'all .8s' }} />
            {Array.from({ length: 8 }, (_, c) => (
              <rect key={c} x={x + 5} y={13 + c * 14.6} width={W - 10} height="10" fill={(c + 0.5) / 8 >= 1 - load ? color : theme.c.line}
                opacity={(c + 0.5) / 8 >= 1 - load ? 0.85 : 1} style={{ transition: 'fill .6s' }} />
            ))}
            <text x={x + W / 2} y="148" textAnchor="middle" fontSize="6" fill={theme.c.dim} fontFamily="var(--f-num)">{m.slot.replace(/^DIMM\s*/i, '').slice(0, 6)}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function memSummary(mem?: MemoryInfo) {
  return { used: gb(mem?.usedMb), total: gb(mem?.totalMb, 0), avail: gb(mem?.availableMb) };
}

/* ======================== Lüfter/Pumpen: Rotor mit echter Drehzahl ======================== */
export function Rotor({ rpm, size = 22, pump }: { rpm?: number; size?: number; pump?: boolean }) {
  const dur = has(rpm) && rpm > 1 ? 60 / (rpm * 0.05) : 0;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ animation: dur ? `spin ${Math.min(20, dur).toFixed(2)}s linear infinite` : undefined }}>
      <circle cx="12" cy="12" r="11" fill="none" stroke="var(--line)" />
      <g>
        {pump
          ? <path d="M12 3a9 9 0 0 1 0 18M12 7a5 5 0 0 1 0 10" fill="none" stroke="var(--a2)" strokeWidth="1.3" />
          : [0, 72, 144, 216, 288].map(a => <path key={a} transform={`rotate(${a} 12 12)`} d="M12 12 C14 9 15 6 13 3 L11 3.5 C12 6 12 9 12 12Z" fill="var(--a1)" opacity=".7" />)}
      </g>
      <circle cx="12" cy="12" r="2" fill="#000" stroke="var(--a1)" />
    </svg>
  );
}
