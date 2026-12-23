import { useRef, useState } from 'react';
import { api } from '../../lib/api';
import { ambient, liveEdit, newLayer, sceneById, type AmbientState, type Device, type StripConfig, type StripEdge, type Zone } from '../../lib/ambient';
import { setupCanvas, useFrame } from '../../lib/anim';
import { stripLayout } from '../../lib/strips';
import { ColorPicker, Slider, TogLabel, rr } from './ui';

const EDGE_NAME: Record<StripEdge['edge'], string> = { left: 'Links', top: 'Oben', right: 'Rechts', bottom: 'Unten' };
const EDGES: StripEdge['edge'][] = ['left', 'top', 'right', 'bottom'];

/** Vorschlag für eine Kette rundherum (im Uhrzeigersinn ab links unten): Seiten je ~9 %, oben ~41 %, Rest unten. */
export function suggestEdges(n: number, bottom: boolean): StripEdge[] {
  if (!bottom) { const s = Math.round(n * 0.14); return [{ edge: 'left', leds: s, reverse: false }, { edge: 'top', leds: n - 2 * s, reverse: false }, { edge: 'right', leds: s, reverse: false }]; }
  const s = Math.round(n * 0.09), t = Math.round(n * 0.41); return [{ edge: 'left', leds: s, reverse: false }, { edge: 'top', leds: t, reverse: false }, { edge: 'right', leds: s, reverse: false }, { edge: 'bottom', leds: n - 2 * s - t, reverse: false }];
}

/** Zonengröße über OpenRGB (nur wenn das Gerät eine veränderbare Größe meldet). */
export function ZoneSize({ d, z }: { d: Device; z: Zone }) {
  const [v, setV] = useState(z.count); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  if (!z.max || z.min === z.max) return null;
  const apply = async () => { setBusy(true); setMsg(''); try { await ambient.post('/api/ambient/zonesize', { deviceId: d.id, zone: z.name, size: v }); setMsg('Übernommen.'); } catch (e) { setMsg(e instanceof Error ? e.message : 'Fehlgeschlagen'); } finally { setBusy(false); } };
  return (
    <div className="as-row" style={{ gap: 8, alignItems: 'flex-end' }}>
      <label className="as-col" style={{ gap: 3 }}><span className="fnt xs">LEDs an diesem Anschluss ({z.min}–{z.max})</span>
        <input className="as-input" style={{ width: 110 }} type="number" min={z.min} max={z.max} value={v} onChange={e => setV(Math.max(z.min ?? 0, Math.min(z.max ?? 0, +e.target.value)))} /></label>
      <button className="as-btn sm" disabled={busy || v === z.count} onClick={() => void apply()}>{busy ? 'Wird übernommen …' : 'Größe übernehmen'}</button>
      {msg && <span className="fnt xs">{msg}</span>}
    </div>
  );
}

/** Einrichtung eines LED-Streifens hinter dem Monitor: Kanten, LED-Anzahl je Kante, Laufrichtung. */
export function StripSetup({ st, d, z, c }: { st: AmbientState; d: Device; z: Zone; c: StripConfig }) {
  const [err, setErr] = useState('');
  const save = async (p: Partial<StripConfig> & { monitorWidthCm?: number }) => {
    setErr('');
    try { await ambient.post('/api/ambient/strip', { deviceId: d.id, zone: z.name, name: c.name, location: 'monitor', edges: c.edges, ...p }); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Konnte nicht gespeichert werden.'); }
  };
  const blink = (led: number, count: number) => void api.post('/api/ambient/test', { deviceId: d.id, led, count });
  const sum = c.edges.reduce((a, e) => a + e.leds, 0);
  const setEdge = (i: number, p: Partial<StripEdge>) => void save({ edges: c.edges.map((e, k) => k === i ? { ...e, ...p } : e) });
  let off = z.start;
  return (
    <div className="as-col" style={{ gap: 10 }}>
      <label className="as-col" style={{ gap: 3 }}><span className="fnt xs">Name</span>
        <input className="as-input" maxLength={40} defaultValue={c.name} onBlur={e => e.target.value.trim() && e.target.value !== c.name && void save({ name: e.target.value.trim() })} /></label>
      <p className="mut sm">Die Kette läuft in dieser Reihenfolge – erste LED zuerst. Mit „Anblinken“ prüfst du, wo jeder Abschnitt wirklich sitzt.</p>
      <div className="as-strip-edge fnt xs" aria-hidden="true"><span>Kante</span><span>LEDs</span><span title="Laufrichtung umgekehrt">⇄</span><span /><span /></div>
      {c.edges.map((e, i) => { const from = off; off += e.leds; return (
        <div key={i} className="as-strip-edge">
          <select className="as-input" aria-label={`Abschnitt ${i + 1}: Kante`} value={e.edge} onChange={ev => setEdge(i, { edge: ev.target.value as StripEdge['edge'] })}>
            {EDGES.map(k => <option key={k} value={k}>{EDGE_NAME[k]}</option>)}
          </select>
          <input className="as-input" aria-label={`Abschnitt ${i + 1}: LEDs`} type="number" min={1} max={600} value={e.leds} onChange={ev => setEdge(i, { leds: Math.max(1, Math.min(600, +ev.target.value)) })} />
          <input type="checkbox" aria-label={`Abschnitt ${i + 1}: Laufrichtung umgekehrt`} title="Laufrichtung umgekehrt" checked={e.reverse} onChange={ev => setEdge(i, { reverse: ev.target.checked })} />
          <button className="as-btn sm" onClick={() => blink(from, e.leds)}>Anblinken</button>
          <button className="as-btn ghost sm" aria-label={`Abschnitt ${i + 1} entfernen`} disabled={c.edges.length <= 1} onClick={() => void save({ edges: c.edges.filter((_, k) => k !== i) })}>×</button>
        </div>); })}
      <div className="as-row wrap" style={{ gap: 6 }}>
        <button className="as-btn sm" disabled={c.edges.length >= 8} onClick={() => void save({ edges: [...c.edges, { edge: 'top', leds: Math.max(1, z.count - sum), reverse: false }] })}>Abschnitt hinzufügen</button>
        <button className="as-btn sm" onClick={() => void save({ edges: suggestEdges(z.count, true) })}>Rundherum aufteilen</button>
        <button className="as-btn sm" onClick={() => void save({ edges: suggestEdges(z.count, false) })}>Ohne Unterkante</button>
        <button className="as-btn sm" onClick={() => blink(z.start, 1)}>Erste LED anblinken</button>
      </div>
      <p className={`as-note sm${sum > z.count ? ' warn' : ''}`}>{sum} von {z.count} LEDs verteilt{sum > z.count ? ' – mehr, als der Anschluss meldet. Erst die Zonengröße erhöhen.' : sum < z.count ? ` – die restlichen ${z.count - sum} bleiben ohne Lage am Monitor.` : '.'}</p>
      <Slider label="Breite des Monitors" value={st.settings.monitorWidthCm ?? 115} min={40} max={140} fmt={v => `${v} cm`} onChange={v => void save({ monitorWidthCm: v })} />
      {err && <p className="as-note warn sm" role="alert">{err}</p>}
    </div>
  );
}

/** Streifen rund um den Monitor mit den Live-Farben; im Malmodus färbt Klicken/Ziehen einzelne LEDs in der aktiven Szene. */
export function StripView({ st, d, c, paint }: { st: AmbientState; d: Device; c: StripConfig; paint?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState('#00E5FF'); const [erase, setErase] = useState(false); const [brush, setBrush] = useState(1);
  const z = d.zones.find(q => q.name === c.zone);
  const lay = z ? stripLayout(c, z.count) : [];
  const geo = (w: number, h: number) => { const mw = w * 0.84, mh = Math.min(h * 0.62, mw / 3.6); return { x0: (w - mw) / 2, y0: (h - mh) / 2 - h * 0.04, mw, mh }; };
  const pos = (w: number, h: number, mx: number, my: number) => { const g = geo(w, h); const ins = Math.min(g.mw, g.mh) * 0.05; return [g.x0 + ins + mx * (g.mw - 2 * ins), g.y0 + ins + my * (g.mh - 2 * ins)]; };
  useFrame(() => {
    const cv = ref.current; if (!cv || !z) return;
    const { ctx, w, h } = setupCanvas(cv, 2); ctx.clearRect(0, 0, w, h);
    const col = ambient.frame?.colors[d.id]; const g = geo(w, h);
    // Leuchten an der Wand
    for (let k = 0; k < lay.length; k++) { const q = lay[k]; if (!q) continue; const i = z.start + k; const [x, y] = pos(w, h, q.mx, q.my);
      const r = col?.[i * 3] ?? 0, gg = col?.[i * 3 + 1] ?? 0, b = col?.[i * 3 + 2] ?? 0; if (r + gg + b < 8) continue;
      const out = q.edge === 'left' ? [-1, 0] : q.edge === 'right' ? [1, 0] : q.edge === 'top' ? [0, -1] : [0, 1]; const R = g.mh * 0.32;
      const gr = ctx.createRadialGradient(x + out[0] * R * 0.4, y + out[1] * R * 0.4, 0, x + out[0] * R * 0.4, y + out[1] * R * 0.4, R);
      gr.addColorStop(0, `rgba(${r},${gg},${b},.16)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = gr; ctx.fillRect(x - R * 1.5, y - R * 1.5, R * 3, R * 3); }
    ctx.fillStyle = '#07080a'; ctx.strokeStyle = '#2a2f36'; ctx.lineWidth = 1.5; rr(ctx, g.x0, g.y0, g.mw, g.mh, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#5c6570'; ctx.font = `${Math.round(g.mh * 0.1)}px system-ui`; ctx.textAlign = 'center'; ctx.fillText('Monitor (Rückseite, von vorn gesehen)', w / 2, g.y0 + g.mh / 2 + g.mh * 0.035);
    ctx.fillStyle = '#1a1d22'; ctx.fillRect(w / 2 - g.mw * 0.03, g.y0 + g.mh, g.mw * 0.06, h * 0.12);
    const dot = Math.max(2, Math.min(g.mw / Math.max(1, lay.length) * 1.6, 6));
    for (let k = 0; k < lay.length; k++) { const q = lay[k]; if (!q) continue; const i = z.start + k; const [x, y] = pos(w, h, q.mx, q.my);
      ctx.fillStyle = col && col.length >= i * 3 + 3 ? `rgb(${col[i * 3]},${col[i * 3 + 1]},${col[i * 3 + 2]})` : '#1e2228'; ctx.beginPath(); ctx.arc(x, y, dot, 0, Math.PI * 2); ctx.fill(); }
    // erste LED markieren
    const f = lay.findIndex(Boolean); if (f >= 0 && lay[f]) { const [x, y] = pos(w, h, lay[f]!.mx, lay[f]!.my); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, dot + 4, 0, Math.PI * 2); ctx.stroke(); }
  });
  const down = useRef(false); const last = useRef(-1); const stroke = useRef(new Map<number, string | null>());
  const hit = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cv = ref.current; if (!cv || !z || !paint) return; const r = cv.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    let best = -1, bd = 1e9; lay.forEach((q, k) => { if (!q) return; const [x, y] = pos(1, r.height / r.width, q.mx, q.my); const dd = (x - px) ** 2 + (y - py * r.height / r.width) ** 2; if (dd < bd) { bd = dd; best = k; } });
    if (best < 0 || bd > 0.0016) return;
    // beim Ziehen alle LEDs zwischen der letzten und der aktuellen Position mitnehmen (keine Lücken)
    const a = last.current >= 0 && Math.abs(last.current - best) < 40 ? Math.min(last.current, best) : best, bb = last.current >= 0 && Math.abs(last.current - best) < 40 ? Math.max(last.current, best) : best; last.current = best;
    const idx: number[] = []; for (let k = Math.max(0, a - brush + 1); k <= Math.min(lay.length - 1, bb + brush - 1); k++) if (lay[k]) idx.push(z.start + k);
    for (const n of idx) stroke.current.set(n, erase ? null : color);
    const all = [...stroke.current];   // ganzer Strich bei jedem Schritt – geht auch dann nichts verloren, wenn eine ältere Serverantwort dazwischenkommt
    liveEdit(s => {
      const layers = [...s.layers]; let i = layers.findIndex(l => l.effect === 'paint');
      if (i < 0) { layers.push({ ...newLayer('paint'), name: 'Einzelne LEDs' }); i = layers.length - 1; }
      const cur = { ...(layers[i].paint?.[d.id] ?? {}) }; for (const [n, cc] of all) { if (cc === null) delete cur[String(n)]; else cur[String(n)] = cc; }
      layers[i] = { ...layers[i], paint: { ...(layers[i].paint ?? {}), [d.id]: cur } }; return { ...s, layers };
    });
  };
  const painted = Object.keys(sceneById(st)?.layers.find(l => l.effect === 'paint')?.paint?.[d.id] ?? {}).filter(k => z && +k >= z.start && +k < z.start + z.count).length;
  return (
    <div className="as-col" style={{ gap: 10 }}>
      <canvas ref={ref} className="as-strip-cv" role="img" aria-label={`${c.name}: ${lay.filter(Boolean).length} LEDs rund um den Monitor${paint ? ' – klicken oder ziehen färbt einzelne LEDs' : ''}`} style={{ cursor: paint ? 'crosshair' : undefined, touchAction: paint ? 'none' : undefined }}
        onPointerDown={e => { down.current = true; last.current = -1; stroke.current = new Map(); (e.target as HTMLElement).setPointerCapture(e.pointerId); hit(e); }} onPointerMove={e => down.current && hit(e)} onPointerUp={() => { down.current = false; }} />
      {paint && <div className="as-row" style={{ gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ width: 340 }}><ColorPicker value={color} onChange={setColor} /></div>
        <div className="as-col" style={{ gap: 6, minWidth: 240 }}>
          <Slider label="Pinselbreite" value={brush} min={1} max={12} fmt={v => v === 1 ? '1 LED' : `${v * 2 - 1} LEDs`} onChange={setBrush} />
          <TogLabel on={erase} onChange={setErase} label="Radiergummi" hint="Gemalte LEDs zeigen wieder die Szene." />
          <span className="fnt xs">{painted} LEDs in der Szene „{sceneById(st)?.name ?? '–'}“ einzeln gefärbt. Die Farben gehören zu dieser Szene – mit „Als neue Szene speichern“ bleiben sie erhalten.</span>
          {painted > 0 && <button className="as-btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => liveEdit(s => ({ ...s, layers: s.layers.map(l => l.effect !== 'paint' || !l.paint?.[d.id] ? l : { ...l, paint: { ...l.paint, [d.id]: Object.fromEntries(Object.entries(l.paint[d.id]).filter(([k]) => !z || +k < z.start || +k >= z.start + z.count)) } }) }))}>Einfärbung des Streifens entfernen</button>}
        </div>
      </div>}
    </div>
  );
}
