import { useRef, useState } from 'react';
import { stripLedCounts } from '../../lib/strips';
import { api } from '../../lib/api';
import { ambient, layerFor, liveEdit, newLayer, quickLayer, sceneById, setQuick, type AmbientState, type Device, type FanChannel, type Zone } from '../../lib/ambient';
import { setupCanvas, useFrame } from '../../lib/anim';
import { I } from './icons';
import { ColorPicker, MiniRig, Slider, TogLabel, rr } from './ui';
import { fanSlots } from '../../lib/twin';
import { StripSetup, StripView, ZoneSize, suggestEdges } from './Strips';

const POS: [string, string][] = [['front', 'Front'], ['top', 'Oben'], ['rear', 'Hinten'], ['bottom', 'Unten'], ['side', 'Seitlich'], ['cooler', 'CPU-Kühler'], ['radiator', 'Radiator']];
const FAN_FX = ['fan-ring', 'fan-helix', 'fan-radar', 'fan-turbine', 'fan-orbit', 'fan-counter', 'fan-cascade', 'fan-reactor', 'static', 'breathing', 'gradient', 'rainbow'];

/** Lüfter-Editor: ARGB-Kanäle den echten Lüftern zuordnen und ihre Beleuchtung gestalten. Drehzahlen bleiben unberührt. */
export function FanEditor({ st, d, zone, onClose }: { st: AmbientState; d: Device; zone?: string; onClose: () => void }) {
  const zones = d.zones.filter(z => z.kind !== 'matrix' && z.count >= 3);
  const cfgs = st.settings.fanChannels.filter(c => c.deviceId === d.id);
  const [zoneSel, setZoneSel] = useState<string>(zone ?? cfgs[0]?.zone ?? (st.settings.strips ?? []).find(x => x.deviceId === d.id)?.zone ?? zones[0]?.name ?? '');
  const strips = (st.settings.strips ?? []).filter(x => x.deviceId === d.id);
  const z = zones.find(x => x.name === zoneSel); const c = cfgs.find(x => x.zone === zoneSel); const sc = strips.find(x => x.zone === zoneSel);
  const open = fanSlots(st as unknown as Parameters<typeof fanSlots>[0]).filter(x => x?.assumed).length;
  const [paint, setPaint] = useState(false);
  const makeStrip = (q: typeof z) => q && void ambient.post('/api/ambient/strip', { deviceId: d.id, zone: q.name, name: `${(st.displays?.[0]?.name || 'Monitor').replace(/^Samsung\s+/i, '')} – Ambient Backlight`, location: 'monitor', edges: suggestEdges(q.count, false) });
  const save = (zone: string, p: Partial<FanChannel> & { remove?: boolean }) => void ambient.post('/api/ambient/fanchannel', { deviceId: d.id, zone, ...p });
  const blink = (led: number, count: number) => void api.post('/api/ambient/test', { deviceId: d.id, led, count });
  return (
    <div className="as-detail" role="dialog" aria-label={`Lüfter-Editor – ${d.name}`}>
      <div className="as-detail-head">
        <button className="as-btn ghost" onClick={onClose}><span style={{ display: 'grid', transform: 'rotate(180deg)' }}><I.chevron /></span>Zurück</button>
        <div className="as-col" style={{ gap: 0 }}><h2>Lüfter &amp; LED-Streifen</h2><span className="mut sm">{d.name} · nur Beleuchtung, Drehzahlen und Kühlung bleiben unverändert</span></div>
        <span className="as-grow" />
        <button className="as-btn pri" onClick={onClose}>Fertig</button>
      </div>
      <div className="as-detail-body">
        <section className="as-panel as-fan-stage">
          <div className="as-row wrap" role="group" aria-label="ARGB-Anschlüsse">
            {zones.map(q => { const cf = cfgs.find(x => x.zone === q.name); return (
              <button key={q.name} className="as-pill" aria-pressed={zoneSel === q.name} onClick={() => setZoneSel(q.name)}>
                {q.name} · {q.count} LEDs{cf ? ` · ${cf.mirrored ? 'gespiegelt' : `${cf.fanCount} Lüfter`}` : strips.some(x => x.zone === q.name) ? (strips.find(x => x.zone === q.name)!.mirror ? ` · Streifen am Monitor (${stripLedCounts(strips.find(x => x.zone === q.name)!).physical} LEDs physisch)` : ' · Streifen am Monitor') : ' · nicht zugeordnet'}
              </button>); })}
          </div>
          {strips.map(x => (
            <div key={x.zone} className="as-col" style={{ gap: 8, opacity: zoneSel && zoneSel !== x.zone ? 0.55 : 1 }} onClick={() => setZoneSel(x.zone)}>
              <div className="as-row"><b>{x.name}</b><span className="mut sm">&nbsp;· {x.zone}</span><span className="as-grow" />
                <button className="as-btn sm" aria-pressed={paint} onClick={e => { e.stopPropagation(); setPaint(!paint); }}>{paint ? 'Malen beenden' : 'LEDs einzeln einfärben'}</button></div>
              <StripView st={st} d={d} c={x} paint={paint} />
            </div>))}
          {cfgs.length ? (
            <div className="as-fan-grid">
              {cfgs.flatMap(cf => { const zz = d.zones.find(q => q.name === cf.zone); if (!zz) return [];
                return Array.from({ length: cf.mirrored ? 1 : cf.fanCount }, (_, fi) => (
                  <div key={cf.zone + fi} className="as-fan" style={{ opacity: zoneSel && zoneSel !== cf.zone ? 0.5 : 1 }} onClick={() => setZoneSel(cf.zone)}>
                    <FanView d={d} z={zz} cfg={cf} fan={fi} />
                    <div className="as-fan-cap"><b style={{ color: 'var(--ink)' }}>{cf.mirrored ? 'Alle Lüfter (gespiegelt)' : cf.fanCount === 1 ? cf.zone : `Lüfter ${fi + 1}`}</b><br />{cf.fanCount === 1 && !cf.mirrored ? '' : `${cf.zone} · `}{POS.find(p => p[0] === cf.position)?.[1]}</div>
                  </div>));
              })}
            </div>
          ) : strips.length ? null : (
            <div className="as-empty" style={{ flex: 1 }}>
              <I.fan />
              <b>Noch keine Lüfter zugeordnet</b>
              <span className="sm" style={{ maxWidth: 520 }}>Das Mainboard meldet seine ARGB-Anschlüsse als LED-Ketten – welche Lüfter daran hängen, weiß es nicht. Rechts einen Anschluss wählen und angeben, wie viele Lüfter dranhängen. Mit dem Testlicht siehst du, welcher Lüfter welcher ist.</span>
            </div>
          )}
          <FanLight st={st} d={d} zone={zoneSel} label={sc ? sc.name : c ? (c.mirrored ? 'Lüfter (gespiegelt)' : `${c.fanCount} Lüfter`) : zoneSel} />
        </section>
        <aside className="as-panel as-col" style={{ minHeight: 0 }}>
          {z ? (
            <div className="as-scroll" style={{ padding: '6px 20px 20px' }}>
              <div className="as-steps">
                <div className="as-step done"><span className="as-step-n">1</span><div className="as-col"><h3>Anschluss {z.name}</h3>
                  <p className="mut sm">{z.count} LEDs in einer Kette. Testlicht einschalten und schauen, was im Gehäuse blinkt.</p>
                  <div className="as-row wrap"><button className="as-btn sm" onClick={() => blink(z.start, z.count)}>Ganzen Anschluss anblinken</button>
                    {!c && !sc && <button className="as-btn pri sm" onClick={() => save(z.name, { fanCount: 3, ledsPerFan: Math.max(1, Math.floor(z.count / 3)) })}>Lüfter zuordnen</button>}
                    {!c && !sc && <button className="as-btn pri sm" onClick={() => makeStrip(z)}>LED-Streifen hinter dem Monitor</button>}</div>
                  <ZoneSize key={`${z.name}:${z.count}`} d={d} z={z} />
                  {!st.settings.enabled && <span className="fnt xs">Das Testlicht ist zu sehen, wenn die Beleuchtung eingeschaltet ist.</span>}
                </div></div>
                {sc && <>
                  <div className="as-step done"><span className="as-step-n">2</span><div className="as-col" style={{ gap: 10 }}><h3>Streifen hinter dem Monitor</h3>
                    <StripSetup key={sc.zone} st={st} d={d} z={z} c={sc} />
                  </div></div>
                  <div className="as-row" style={{ paddingTop: 12 }}><button className="as-btn ghost danger sm" onClick={() => void ambient.post('/api/ambient/strip', { deviceId: d.id, zone: z.name, remove: true })}>Streifen-Zuordnung entfernen</button></div>
                </>}
                {c && <>
                  <div className="as-step done"><span className="as-step-n">2</span><div className="as-col" style={{ gap: 10 }}><h3>Lüfter und LEDs</h3>
                    <div className="as-row" style={{ gap: 10 }}>
                      <label className="as-col" style={{ gap: 3, flex: 1 }}><span className="fnt xs">Lüfter an diesem Anschluss</span><input className="as-input" type="number" min={1} max={12} value={c.fanCount} onChange={e => save(z.name, { fanCount: Math.max(1, Math.min(12, +e.target.value)) })} /></label>
                      <label className="as-col" style={{ gap: 3, flex: 1 }}><span className="fnt xs">LEDs je Lüfter</span><input className="as-input" type="number" min={1} max={120} value={c.ledsPerFan} onChange={e => save(z.name, { ledsPerFan: Math.max(1, Math.min(120, +e.target.value)) })} /></label>
                    </div>
                    {!c.mirrored && c.fanCount * c.ledsPerFan !== z.count && <p className="as-note warn sm">{c.fanCount} × {c.ledsPerFan} = {c.fanCount * c.ledsPerFan} LEDs, der Anschluss meldet {z.count}. Stimmt die LED-Anzahl in OpenRGB? Vorschlag: {Math.max(1, Math.floor(z.count / c.fanCount))} je Lüfter.</p>}
                    {open > 0 && <p className="as-note sm">{open === 1 ? 'Ein Lüfter im Modell ist' : `${open} Lüfter im Modell sind`} keinem Anschluss zugeordnet und {open === 1 ? 'zeigt' : 'zeigen'} die Farben der zugeordneten Lüfter mit. Hängen sie an derselben Kette, hier die Anzahl erhöhen.</p>}
                    <TogLabel on={c.mirrored} onChange={v => save(z.name, { mirrored: v })} label="Lüfter hängen an einem Hub und zeigen dasselbe" hint="Dann sind sie nicht einzeln steuerbar." />
                    {!c.mirrored && <div className="as-row wrap" style={{ gap: 6 }}><span className="mut sm">Anblinken:</span>{Array.from({ length: c.fanCount }, (_, i) => <button key={i} className="as-btn sm" onClick={() => blink(z.start + i * c.ledsPerFan, c.ledsPerFan)}>Lüfter {i + 1}</button>)}</div>}
                  </div></div>
                  <div className="as-step done"><span className="as-step-n">3</span><div className="as-col" style={{ gap: 10 }}><h3>Position im Gehäuse</h3>
                    <div className="as-pos">{POS.map(([k, n]) => <button key={k} className="as-pill" aria-pressed={c.position === k} onClick={() => save(z.name, { position: k })}>{n}</button>)}</div>
                  </div></div>
                  <div className="as-step done"><span className="as-step-n">4</span><div className="as-col" style={{ gap: 10 }}><h3>Ausrichtung</h3>
                    <Slider label="Startpunkt – welche LED oben sitzt" value={c.startOffset} min={0} max={Math.max(0, c.ledsPerFan - 1)} onChange={v => save(z.name, { startOffset: v })} />
                    <button className="as-btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => blink(z.start + c.startOffset, 1)}>Oberste LED anblinken</button>
                    <TogLabel on={c.counterClockwise} onChange={v => save(z.name, { counterClockwise: v })} label="LEDs laufen gegen den Uhrzeigersinn" />
                    <TogLabel on={c.reverseOrder} onChange={v => save(z.name, { reverseOrder: v })} label="Lüfter in umgekehrter Reihenfolge verkabelt" />
                  </div></div>
                  <div className="as-row" style={{ paddingTop: 12 }}><button className="as-btn ghost danger sm" onClick={() => save(z.name, { remove: true })}>Zuordnung entfernen</button></div>
                </>}
              </div>
            </div>
          ) : <div className="as-empty"><b>Dieses Gerät hat keine ARGB-Anschlüsse mit mehreren LEDs.</b></div>}
        </aside>
      </div>
    </div>
  );
}

/** Beleuchtung der Lüfter: Effekt, Farben, Tempo, Temperatur-Zuordnung (Schnellsteuerung für dieses Gerät). */
function FanLight({ st, d, zone, label }: { st: AmbientState; d: Device; zone: string; label: string }) {
  const sc = sceneById(st);
  // Nur der gewählte Anschluss: Streifen und Lüfter lassen sich getrennt einstellen
  const zz = d.zones.find(x => x.name === zone); const key = zz ? `${d.id}|${zz.name}` : d.id;
  const scope = zz ? { device: d.id, ledMask: { [d.id]: Array.from({ length: zz.count }, (_, k) => zz.start + k) } } : undefined;
  const q = quickLayer(sc, key) ?? (zz ? null : quickLayer(sc, d.id)); const from = q ?? quickLayer(sc, d.id) ?? layerFor(sc, d.id, st.devices);
  const shown = q ?? from ?? newLayer('fan-ring');
  const info = st.effects.find(e => e.id === shown.effect);
  const [slot, setSlot] = useState(0);
  const fx = st.effects.filter(e => FAN_FX.includes(e.id));
  const set = (p: Partial<typeof shown>, inf = info) => setQuick(key, p, inf, q ?? from, scope);
  const fanIdx = st.settings.fanChannels.filter(c => c.deviceId === d.id).flatMap(c => { const z = d.zones.find(x => x.name === c.zone); return z ? Array.from({ length: z.count }, (_, k) => z.start + k) : []; });
  const tele = (metric: string) => {
    const m = st.metrics.find(x => x.key === metric); if (!m || !fanIdx.length) return;
    liveEdit(s => s.layers.length >= 16 ? s : ({ ...s, layers: [...s.layers, { ...newLayer('telemetry'), name: `${m.label} (Lüfter)`, metric, devices: [d.id], ledMask: { [d.id]: fanIdx } }] }));
  };
  return (
    <div className="as-col" style={{ gap: 12, borderTop: '1px solid #ffffff0a', paddingTop: 16 }}>
      <div className="as-row"><h3>Beleuchtung: {label}</h3><span className="mut sm">&nbsp;· {zone}</span><span className="as-grow" />{q && <button className="as-btn ghost sm" onClick={() => liveEdit(s => ({ ...s, layers: s.layers.filter(l => l.quick !== key) }))}>Zur Szene</button>}</div>
      <div className="as-effects" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))' }}>
        {fx.map(e => <button key={e.id} className="as-eff" aria-pressed={shown.effect === e.id} title={e.description} onClick={() => set({ effect: e.id }, e)}>
          <MiniRig mkey={`l:fan-${e.id}`} variant="tiny" layers={[{ ...shown, effect: e.id, colors: e.maxColors === 0 ? [] : shown.colors.length ? shown.colors.slice(0, Math.max(1, e.maxColors)) : ['#00E5FF'], devices: null, ledMask: null }]} /><span>{e.name}</span></button>)}
      </div>
      <div className="as-row" style={{ alignItems: 'flex-start', gap: 18, flexWrap: 'wrap' }}>
        {info && info.maxColors > 0 && <div style={{ width: 360 }} className="as-col">
          {shown.colors.length > 1 && <div className="as-palette">{shown.colors.map((cc, i) => <button key={i} className="as-slot" style={{ background: cc }} aria-pressed={slot === i} aria-label={`Farbe ${i + 1}`} onClick={() => setSlot(i)} />)}</div>}
          <ColorPicker value={shown.colors[Math.min(slot, shown.colors.length - 1)] ?? '#00E5FF'} onChange={cc => set({ colors: shown.colors.length ? shown.colors.map((x, i) => i === Math.min(slot, shown.colors.length - 1) ? cc : x) : [cc] })} />
        </div>}
        <div className="as-col" style={{ flex: 1, minWidth: 260, maxWidth: 560, gap: 4 }}>
          {info?.speed && <Slider label="Geschwindigkeit" value={shown.speed} min={0.05} max={4} step={0.05} fmt={v => `${v.toFixed(2)}×`} onChange={v => set({ speed: v })} />}
          <Slider label="Helligkeit" value={Math.round(shown.brightness * 100)} min={0} max={100} fmt={v => `${v} %`} onChange={v => set({ brightness: v / 100 })} />
          <div style={{ marginTop: 10 }}><TogLabel on={!!shown.rpmSync} onChange={v => set({ rpmSync: v })} label="Tempo an gemessene Lüfterdrehzahl koppeln" hint="Liest die Drehzahl nur aus." /></div>
          <h4 style={{ marginTop: 14 }}>Temperatur zeigen</h4>
          <div className="as-row wrap"><button className="as-btn sm" disabled={!fanIdx.length} onClick={() => tele('cpu.temp')}><I.thermo />CPU-Temperatur</button><button className="as-btn sm" disabled={!fanIdx.length} onClick={() => tele('gpu.temp')}><I.thermo />GPU-Temperatur</button></div>
          {!fanIdx.length && <span className="fnt xs">Erst Lüfter zuordnen.</span>}
        </div>
      </div>
    </div>
  );
}

/** Ein RGB-Lüfter mit den Live-Farben seiner LEDs. */
function FanView({ d, z, cfg, fan }: { d: Device; z: Zone; cfg: FanChannel; fan: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useFrame(() => {
    const cv = ref.current; if (!cv) return;
    const { ctx, w } = setupCanvas(cv, 2); const cx = w / 2, cy = w / 2, R = w * 0.4;
    ctx.clearRect(0, 0, w, w);
    const c = ambient.frame?.colors[d.id];
    const leds = d.leds.filter(l => l[0] >= z.start && l[0] < z.start + z.count && (cfg.mirrored ? l[0] - z.start < cfg.ledsPerFan : l[5] === fan));
    const col = (i: number): [number, number, number] => c && c.length >= i * 3 + 3 ? [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]] : [20, 24, 30];
    ctx.fillStyle = '#0d0f12'; rr(ctx, cx - R * 1.18, cy - R * 1.18, R * 2.36, R * 2.36, R * 0.24); ctx.fill();
    ctx.fillStyle = '#16191e'; for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.beginPath(); ctx.arc(cx + dx * R * 1.0, cy + dy * R * 1.0, R * 0.06, 0, Math.PI * 2); ctx.fill(); }
    // Lichtschein
    let sr = 0, sg = 0, sb = 0; for (const l of leds) { const [r, g, b] = col(l[0]); sr += r; sg += g; sb += b; } const n = Math.max(1, leds.length);
    const gr = ctx.createRadialGradient(cx, cy, R * 0.3, cx, cy, R * 1.1); gr.addColorStop(0, `rgba(${sr / n | 0},${sg / n | 0},${sb / n | 0},.28)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = '#050607'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = gr; ctx.fill();
    // Rotorblätter (statisch – die Drehzahl wird hier nicht dargestellt)
    ctx.fillStyle = '#20242b'; ctx.strokeStyle = '#2d333b'; ctx.lineWidth = 1;
    for (let b = 0; b < 9; b++) { const a = b / 9 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.25, cy + Math.sin(a) * R * 0.25); ctx.quadraticCurveTo(cx + Math.cos(a + 0.35) * R * 0.7, cy + Math.sin(a + 0.35) * R * 0.7, cx + Math.cos(a + 0.62) * R * 0.86, cy + Math.sin(a + 0.62) * R * 0.86); ctx.quadraticCurveTo(cx + Math.cos(a + 0.9) * R * 0.5, cy + Math.sin(a + 0.9) * R * 0.5, cx + Math.cos(a + 0.5) * R * 0.25, cy + Math.sin(a + 0.5) * R * 0.25); ctx.fill(); ctx.stroke(); }
    ctx.fillStyle = '#121418'; ctx.beginPath(); ctx.arc(cx, cy, R * 0.25, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#2a2f36'; ctx.stroke();
    // LED-Ring
    const seg = Math.PI * 2 / Math.max(4, leds.length);
    for (const l of leds) {
      const ring = l[6] ?? -1; if (ring < 0) continue; const [r, g, b] = col(l[0]); const a = ring * Math.PI * 2 - Math.PI / 2;
      ctx.strokeStyle = `rgba(${r},${g},${b},.35)`; ctx.lineWidth = R * 0.2; ctx.beginPath(); ctx.arc(cx, cy, R * 0.98, a - seg / 2, a + seg / 2); ctx.stroke();
      ctx.strokeStyle = `rgb(${r},${g},${b})`; ctx.lineWidth = R * 0.08; ctx.beginPath(); ctx.arc(cx, cy, R * 0.98, a - seg * 0.42, a + seg * 0.42); ctx.stroke();
    }
  });
  return <canvas ref={ref} aria-label="Lüfter mit aktuellen LED-Farben" role="img" />;
}
