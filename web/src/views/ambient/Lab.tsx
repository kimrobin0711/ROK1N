import { MotionDirector } from './Director';
import { stripPoints } from '../../lib/strips';
import { useMemo, useRef, useState } from 'react';
import { num } from '../../lib/format';
import {
  ambient, EFFECT_GROUPS, liveEdit, newLayer, sceneById, type AmbientLayer, type AmbientScene, type AmbientState, type Device, type GradStop,
} from '../../lib/ambient';
import { I } from './icons';
import { Stage } from './Stage';
import { ColorPicker, GRADIENTS, MiniRig, Seg, Slider, TogLabel } from './ui';
import type { Detail } from './AmbientView';
import { AudioControls, ScreenControls } from './Capture';

const uid = () => Math.random().toString(36).slice(2, 10);

/** Bearbeitung mit Rückgängig/Wiederholen – jede Änderung läuft über die Live-Anpassung. */
function useHistory(st: AmbientState) {
  const sc = sceneById(st);
  const undo = useRef<AmbientScene[]>([]); const redo = useRef<AmbientScene[]>([]);
  const [, bump] = useState(0);
  const edit = (fn: (s: AmbientScene) => AmbientScene, record = true) => {
    if (!sc) return;
    if (record) { undo.current = [...undo.current.slice(-59), structuredClone(sc)]; redo.current = []; bump(n => n + 1); }
    liveEdit(fn);
  };
  return {
    sc, edit,
    canUndo: undo.current.length > 0, canRedo: redo.current.length > 0,
    undo: () => { const p = undo.current.pop(); if (!p || !sc) return; redo.current.push(structuredClone(sc)); bump(n => n + 1); liveEdit(cur => ({ ...p, id: cur.id, name: cur.name, origin: cur.origin, builtin: false })); },
    redo: () => { const n = redo.current.pop(); if (!n || !sc) return; undo.current.push(structuredClone(sc)); bump(x => x + 1); liveEdit(cur => ({ ...n, id: cur.id, name: cur.name, origin: cur.origin, builtin: false })); },
  };
}

export function Lab({ st, advanced, qwertz, openDetail }: { st: AmbientState; advanced: boolean; qwertz: boolean; openDetail: (d: Detail) => void }) {
  const [tab, setTab] = useState<'layers' | 'tele' | 'director'>('layers');
  const h = useHistory(st);
  const [selId, setSelId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const sc = h.sc; if (!sc) return null;
  const layers = sc.layers;
  const sel = layers.find(l => l.id === selId) ?? layers[layers.length - 1] ?? null;
  const setLayers = (ls: AmbientLayer[], record = true) => h.edit(s => ({ ...s, layers: ls }), record);
  const upd = (id: string, p: Partial<AmbientLayer>, record = true) => h.edit(s => ({ ...s, layers: s.layers.map(x => x.id === id ? { ...x, ...p } : x) }), record);
  const add = (effect: string) => { const info = st.effects.find(e => e.id === effect); const l = newLayer(effect, info); if (layers.length >= 16) return; setLayers([...layers, l]); setSelId(l.id); };

  const head = (
    <div className="as-lab-head">
      <div className="as-seg" role="tablist" aria-label="Bereich">
        <button role="tab" aria-pressed={tab === 'layers'} aria-selected={tab === 'layers'} onClick={() => setTab('layers')}>Ebenen</button>
        <button role="tab" aria-pressed={tab === 'tele'} aria-selected={tab === 'tele'} onClick={() => setTab('tele')}>Telemetry Sync</button>
        <button role="tab" aria-pressed={tab === 'director'} aria-selected={tab === 'director'} onClick={() => setTab('director')}>Motion Director</button>
      </div>
      <select className="as-input" aria-label="Szene" value={st.settings.activeScene} onChange={e => void ambient.post('/api/ambient/scene', { id: e.target.value })}>
        {st.scenes.map(x => <option key={x.id} value={x.id}>{x.id === 'u-live' ? `${x.name} (ungespeichert)` : x.name}</option>)}
      </select>
      <div style={{ width: 200 }}><Slider hideLabel label="Helligkeit der Szene" value={Math.round(sc.brightness * 100)} min={0} max={100} onChange={v => h.edit(s => ({ ...s, brightness: v / 100 }), false)} /></div>
      <span className="mut sm num">{Math.round(sc.brightness * 100)} %</span>
      <span className="as-grow" />
      <button className="as-icon" disabled={!h.canUndo} onClick={h.undo} title="Rückgängig" aria-label="Rückgängig"><I.undo /></button>
      <button className="as-icon" disabled={!h.canRedo} onClick={h.redo} title="Wiederholen" aria-label="Wiederholen"><I.redo /></button>
    </div>
  );
  if (tab === 'director') return <div className="as-col" style={{ flex: 1, minHeight: 0, gap: 14 }}><div className="as-lab-head"><div className="as-seg" role="tablist" aria-label="Bereich">
    <button role="tab" aria-pressed={false} aria-selected={false} onClick={() => setTab('layers')}>Ebenen</button><button role="tab" aria-pressed={false} aria-selected={false} onClick={() => setTab('tele')}>Telemetry Sync</button><button role="tab" aria-pressed aria-selected>Motion Director</button></div></div><MotionDirector st={st} /></div>;
  if (tab === 'tele') return <div className="as-col" style={{ flex: 1, minHeight: 0, gap: 14 }}>{head}<TeleSync st={st} sc={sc} edit={h.edit} /></div>;

  const groups = EFFECT_GROUPS.map(g => ({ ...g, items: g.test ? st.effects.filter(e => g.test!(e) && e.id !== 'alert' && (!q || (e.name + e.description).toLowerCase().includes(q.toLowerCase()))) : [] }));
  return (
    <div className="as-lab">
      <aside className="as-panel as-lib">
        <div className="as-devs-head"><h3>Effekte</h3><span className="mut sm">{st.effects.length - 1}</span></div>
        <div style={{ padding: '0 14px 6px' }}><div className="as-search"><I.search /><input className="as-input" style={{ width: '100%' }} placeholder="Effekt suchen" aria-label="Effekt suchen" value={q} onChange={e => setQ(e.target.value)} /></div></div>
        <div className="as-scroll" style={{ flex: 1, paddingBottom: 12 }}>
          {groups.map(g => (g.items.length > 0 || (g.planned && !q)) && (
            <div key={g.id} className="as-lib-group">
              <h4>{g.label}{g.planned && <span className="as-badge">geplant</span>}</h4>
              {g.planned ? <div className="as-lib-planned">{g.planned} Bis dahin gibt es hier keine Effekte.</div> : (
                <div className="as-lib-items">{g.items.map(e => (
                  <button key={e.id} className="as-eff" title={`${e.description} – als neue Ebene hinzufügen`} onClick={() => add(e.id)} disabled={layers.length >= 16}>
                    <MiniRig mkey={`l:lib-${e.id}`} variant="tiny" layers={[newLayer(e.id, e)]} /><span>{e.name}</span>
                  </button>
                ))}</div>
              )}
            </div>
          ))}
        </div>
      </aside>
      {head}
      <Stage st={st} target={sel?.devices?.length === 1 ? sel.devices[0] : 'all'} onSelect={() => undefined} qwertz={qwertz} compact />
      <section className="as-panel as-stack">
        <div className="as-stack-head"><h3>Ebenen</h3><span className="mut sm">{layers.length} / 16 · oben liegende Ebenen überdecken darunterliegende</span></div>
        <div className="as-scroll" style={{ flex: 1 }}><LayerStack st={st} layers={layers} selId={sel?.id ?? null} onSel={setSelId} setLayers={setLayers} upd={upd} /></div>
      </section>
      <aside className="as-panel as-props">
        <div className="as-insp-head"><h3>{sel ? sel.name || 'Ebene' : 'Keine Ebene'}</h3>{sel && <span className="mut sm">{st.effects.find(e => e.id === sel.effect)?.description}</span>}</div>
        <div className="as-scroll" style={{ flex: 1 }}>
          {sel ? <LayerProps st={st} l={sel} advanced={advanced} upd={(p, r) => upd(sel.id, p, r)} openDetail={openDetail} onTele={() => setTab('tele')} />
            : <div className="as-empty"><b>Noch keine Ebene</b><span className="sm">Links einen Effekt anklicken – er wird als Ebene hinzugefügt.</span></div>}
        </div>
      </aside>
    </div>
  );
}

function LayerStack({ st, layers, selId, onSel, setLayers, upd }: { st: AmbientState; layers: AmbientLayer[]; selId: string | null; onSel: (id: string) => void; setLayers: (l: AmbientLayer[]) => void; upd: (id: string, p: Partial<AmbientLayer>) => void }) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const order = [...layers].reverse();
  const drop = (target: string) => {
    if (!drag || drag === target) return;
    const ls = layers.filter(l => l.id !== drag); const moved = layers.find(l => l.id === drag)!;
    const ti = ls.findIndex(l => l.id === target);
    ls.splice(ti + 1, 0, moved); // in der Anzeige oberhalb des Ziels = darüber im Stapel
    setLayers(ls);
  };
  const target = (l: AmbientLayer) => !l.devices?.length ? 'alle Geräte' : l.devices.map(m => m === '@desk' ? 'Schreibtisch' : m === '@case' ? 'Im PC' : m.startsWith('@type:') ? (TYPE_GROUP[m.slice(6)] ?? m.slice(6)) : st.devices.find(d => d.id === m)?.name ?? m).join(', ') + (l.ledMask && Object.keys(l.ledMask).length ? ' · Teilbereich' : '');
  return (
    <ol className="as-layers">
      {order.map(l => (
        <li key={l.id} className={`as-layer${selId === l.id ? ' sel' : ''}${l.enabled ? '' : ' muted'}${drag === l.id ? ' drag' : ''}${over === l.id && drag !== l.id ? ' over' : ''}`}
          draggable onDragStart={e => { setDrag(l.id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => { setDrag(null); setOver(null); }}
          onDragOver={e => { e.preventDefault(); setOver(l.id); }} onDrop={e => { e.preventDefault(); drop(l.id); setDrag(null); setOver(null); }}
          onClick={() => onSel(l.id)}>
          <span className="as-grip" title="Ziehen zum Sortieren"><I.grip /></span>
          <MiniRig mkey={`l:layer-${l.id}`} variant="tiny" layers={[{ ...l, enabled: true, solo: false, opacity: 1, devices: null, ledMask: null }]} />
          <span className="as-layer-name"><b>{l.name || l.effect}</b><small>{st.effects.find(e => e.id === l.effect)?.name} · {target(l)}{l.ledMask && Object.keys(l.ledMask).length ? ' · Auswahl' : ''}{l.opacity < 1 ? ` · ${Math.round(l.opacity * 100)} %` : ''}{l.quick ? ' · Schnellsteuerung' : ''}</small></span>
          <span className="as-layer-btns" onClick={e => e.stopPropagation()}>
            <button className={`as-icon${l.solo ? ' on' : ''}`} aria-pressed={l.solo} title={l.solo ? 'Alle Ebenen wieder zeigen' : 'Nur diese Ebene zeigen'} aria-label="Nur diese Ebene zeigen" onClick={() => upd(l.id, { solo: !l.solo })}><I.solo /></button>
            <button className="as-icon" aria-pressed={!l.enabled} title={l.enabled ? 'Ausblenden' : 'Einblenden'} aria-label={l.enabled ? 'Ebene ausblenden' : 'Ebene einblenden'} onClick={() => upd(l.id, { enabled: !l.enabled })}>{l.enabled ? <I.eye /> : <I.eyeOff />}</button>
            <button className="as-icon" title="Duplizieren" aria-label="Ebene duplizieren" disabled={layers.length >= 16} onClick={() => { const i = layers.findIndex(x => x.id === l.id); setLayers([...layers.slice(0, i + 1), { ...structuredClone(l), id: uid(), quick: null, name: `${l.name} (Kopie)` }, ...layers.slice(i + 1)]); }}><I.copy /></button>
            <button className="as-icon" title="Löschen" aria-label="Ebene löschen" onClick={() => setLayers(layers.filter(x => x.id !== l.id))}><I.trash /></button>
          </span>
        </li>
      ))}
      {!layers.length && <li className="as-empty"><b>Leere Szene</b><span className="sm">Effekte aus der Bibliothek hinzufügen.</span></li>}
    </ol>
  );
}

function LayerProps({ st, l, advanced, upd, openDetail, onTele }: { st: AmbientState; l: AmbientLayer; advanced: boolean; upd: (p: Partial<AmbientLayer>, record?: boolean) => void; openDetail: (d: Detail) => void; onTele: () => void }) {
  const info = st.effects.find(e => e.id === l.effect);
  const [slot, setSlot] = useState(0);
  const s = Math.min(slot, Math.max(0, l.colors.length - 1));
  const kb = st.devices.find(d => d.type === 'Keyboard');
  return (
    <div>
      <div className="as-sec as-col" style={{ gap: 12 }}>
        <label className="as-field"><span className="as-label">Name</span><input className="as-input" value={l.name} maxLength={40} onChange={e => upd({ name: e.target.value }, false)} /></label>
        <div className="as-preview" style={{ height: 110 }}><MiniRig mkey="l:labprops" layers={[{ ...l, enabled: true, solo: false, opacity: 1, devices: null, ledMask: null }]} /></div>
      </div>
      {info && info.maxColors > 0 && (
        <div className="as-sec as-col" style={{ gap: 12 }}>
          <h3>Farben</h3>
          <div className="as-palette">
            {l.colors.map((c, i) => <button key={i} className="as-slot" style={{ background: c }} aria-pressed={s === i} aria-label={`Farbe ${i + 1}`} onClick={() => setSlot(i)} />)}
            {l.colors.length < info.maxColors && <button className="as-slot add" aria-label="Farbe hinzufügen" onClick={() => { upd({ colors: [...l.colors, l.colors[l.colors.length - 1] ?? '#FFFFFF'] }); setSlot(l.colors.length); }}><I.plus /></button>}
            {l.colors.length > Math.max(1, info.minColors) && <button className="as-btn ghost sm" onClick={() => { upd({ colors: l.colors.filter((_, i) => i !== s) }); setSlot(0); }}>Entfernen</button>}
          </div>
          <ColorPicker value={l.colors[s] ?? '#00E5FF'} onChange={c => upd({ colors: l.colors.map((x, i) => i === s ? c : x) }, false)} />
          {info.maxColors >= 2 && <div className="as-grads">{GRADIENTS.map(([n, cs]) => <button key={n} className="as-grad" title={n} aria-label={`Verlauf ${n}`} style={{ background: `linear-gradient(90deg, ${cs.join(',')})` }} onClick={() => upd({ colors: cs.slice(0, info.maxColors) })} />)}</div>}
        </div>
      )}
      <div className="as-sec as-col" style={{ gap: 4 }}>
        {l.effect === 'telemetry' && <><p className="mut sm" style={{ marginBottom: 8 }}>Messwert, Ziel und Farbverlauf stellst du im Bereich Telemetry Sync ein.</p><button className="as-btn" onClick={onTele}><I.thermo />Telemetry Sync öffnen</button></>}
        {l.effect === 'sequence' && <p className="mut sm" style={{ marginBottom: 8 }}>{l.sequence?.length ? `${l.sequence.length} Tasten in fester Reihenfolge. ` : 'Noch keine Reihenfolge. '}Festlegen im Tastatur-Editor unter „Animation“. Effektgröße = Schweiflänge.</p>}
        {l.effect === 'paint' && kb && <button className="as-btn" onClick={() => openDetail({ kind: 'keyboard', id: kb.id })}><I.keyboard />Im Tastatur-Editor bearbeiten</button>}
        {l.effect.startsWith('react-') && <TogLabel on={st.settings.reactiveKeys} onChange={v => void ambient.post('/api/ambient/settings', { reactiveKeys: v })} label="Tastendrücke auswerten" hint="Nur welche Tastenposition gedrückt wird – kein Text, nichts gespeichert oder übertragen." />}
        {l.effect.startsWith('audio-') && <AudioControls st={st} />}
        {l.effect.startsWith('screen-') && <ScreenControls st={st} />}
        {l.effect.startsWith('fan-') && <TogLabel on={!!l.rpmSync} onChange={v => upd({ rpmSync: v })} label="Tempo an Lüfterdrehzahl koppeln" hint="Liest die gemessene Drehzahl, verändert sie nicht." />}
        {info?.speed && <Slider label="Geschwindigkeit" value={l.speed} min={0.05} max={4} step={0.05} fmt={v => `${v.toFixed(2)}×`} onChange={v => upd({ speed: v }, false)} />}
        {info?.size && <Slider label="Effektgröße" value={l.size} min={0.1} max={5} step={0.1} fmt={v => `${v.toFixed(1)}×`} onChange={v => upd({ size: v }, false)} />}
        {info?.direction && <Slider label="Richtung" value={l.direction} min={0} max={359} fmt={v => `${v}°`} onChange={v => upd({ direction: v }, false)} />}
        <Slider label="Helligkeit" value={Math.round(l.brightness * 100)} min={0} max={100} fmt={v => `${v} %`} onChange={v => upd({ brightness: v / 100 }, false)} />
        <Slider label="Deckkraft" value={Math.round(l.opacity * 100)} min={0} max={100} fmt={v => `${v} %`} onChange={v => upd({ opacity: v / 100 }, false)} />
      </div>
      {advanced ? (
        <div className="as-sec as-col" style={{ gap: 14 }}>
          <div className="as-field"><div className="as-label"><span>Mischmodus</span></div>
            <Seg label="Mischmodus" value={l.blend as 'normal'} options={[['normal', 'Normal'], ['add', 'Addieren'], ['screen', 'Aufhellen'], ['multiply', 'Multipl.'], ['max', 'Maximum']] as ['normal', string][]} onChange={b => upd({ blend: b })} /></div>
          <DeviceMask st={st} l={l} upd={upd} />
          {l.ledMask && Object.keys(l.ledMask).length > 0 && (
            <div className="as-col" style={{ gap: 6 }}>
              <h4>LED-Maske</h4>
              {Object.entries(l.ledMask).map(([id, idx]) => <p key={id} className="sm mut">{st.devices.find(d => d.id === id)?.name ?? id}: {idx.length} LEDs <span className="fnt num">({compactIdx(idx)})</span></p>)}
              <button className="as-btn ghost sm" onClick={() => upd({ ledMask: null })}>Maske entfernen</button>
            </div>
          )}
        </div>
      ) : <div className="as-sec"><p className="fnt sm">Mischmodus, Gerätemasken und LED-Zuordnung zeigt der erweiterte Modus (oben rechts).</p></div>}
    </div>
  );
}

const compactIdx = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const out: string[] = []; for (let i = 0; i < s.length;) { let j = i; while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++; out.push(j > i ? `${s[i]}–${s[j]}` : `${s[i]}`); i = j + 1; } return out.slice(0, 8).join(', ') + (out.length > 8 ? ' …' : ''); };

function DeviceMask({ st, l, upd }: { st: AmbientState; l: AmbientLayer; upd: (p: Partial<AmbientLayer>) => void }) {
  const cur = l.devices ?? [];
  const opts: [string, string][] = [['@desk', 'Schreibtisch'], ['@case', 'Im PC'], ...((st.settings.strips ?? []).length ? [['@type:LedStrip', 'LED-Streifen am Monitor'] as [string, string]] : []), ...st.devices.map(d => [d.id, d.name] as [string, string])];
  const areas = ledAreas(st);
  const isArea = (a: LedArea) => { const m = l.ledMask?.[a.dev]; return !!m && a.idx.every(i => m.includes(i)); };
  const toggleArea = (a: LedArea, on: boolean) => {
    const mask: Record<string, number[]> = { ...(cur.length && l.ledMask ? l.ledMask : {}) };
    const set = new Set(mask[a.dev] ?? []); for (const i of a.idx) { if (on) set.delete(i); else set.add(i); }
    if (set.size) mask[a.dev] = [...set].sort((x, y) => x - y); else delete mask[a.dev];
    const devs = Object.keys(mask);
    upd({ devices: devs.length ? devs : null, ledMask: devs.length ? mask : null });
  };
  return (
    <div className="as-col" style={{ gap: 6 }}>
      <h4>Wirkt auf</h4>
      <div className="as-pill-list">
        <button className="as-pill" aria-pressed={cur.length === 0} onClick={() => upd({ devices: null })}>Alle Geräte</button>
        {opts.map(([id, n]) => <button key={id} className="as-pill" aria-pressed={cur.includes(id) && !l.ledMask?.[id]?.length} onClick={() => upd({ devices: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id], ledMask: null })}>{n}</button>)}
      </div>
      {areas.length > 0 && <>
        <h4 style={{ marginTop: 6 }}>Nur ein Bereich</h4>
        <div className="as-pill-list">
          {areas.map(a => { const on = isArea(a); return <button key={a.id} className="as-pill" aria-pressed={on} title={`${a.idx.length} LEDs`} onClick={() => toggleArea(a, on)}>{a.label}</button>; })}
        </div>
        <span className="fnt xs">Mehrere Bereiche lassen sich kombinieren. Einzelne LEDs färbst du im Editor „Lüfter &amp; Streifen“.</span>
      </>}
    </div>
  );
}

const TYPE_GROUP: Record<string, string> = { LedStrip: 'LED-Streifen', Keyboard: 'Tastaturen', Mousemat: 'Mauspads', Fan: 'Lüfter', Motherboard: 'Mainboards' };
type LedArea = { id: string; label: string; dev: string; idx: number[] };
/** Teilbereiche einzelner Geräte: Streifen-Kanten, einzelne Lüfter, ARGB-Anschlüsse ohne Zuordnung */
export function ledAreas(st: AmbientState): LedArea[] {
  const out: LedArea[] = []; const EN: Record<string, string> = { left: 'links', top: 'oben', right: 'rechts', bottom: 'unten' };
  for (const c of st.settings.strips ?? []) {
    const d = st.devices.find(x => x.id === c.deviceId); const z = d?.zones.find(q => q.name === c.zone); if (!d || !z) continue;
    const pts = stripPoints(c, z.count);
    for (const e of ['left', 'top', 'right', 'bottom'] as const) { const idx = [...new Set(pts.flatMap(q => q.pt.edge === e ? [z.start + q.k] : []))]; if (idx.length) out.push({ id: `${d.id}#s:${c.zone}:${e}`, label: `Streifen ${EN[e]}`, dev: d.id, idx }); }
  }
  for (const c of st.settings.fanChannels) {
    const d = st.devices.find(x => x.id === c.deviceId); const z = d?.zones.find(q => q.name === c.zone); if (!d || !z) continue;
    if (c.mirrored || c.fanCount < 2) { out.push({ id: `${d.id}#f:${c.zone}`, label: `Lüfter an ${c.zone}`, dev: d.id, idx: Array.from({ length: z.count }, (_, k) => z.start + k) }); continue; }
    for (let f = 0; f < c.fanCount; f++) { const a = f; out.push({ id: `${d.id}#f:${c.zone}:${f}`, label: `Lüfter ${f + 1} (${c.zone})`, dev: d.id, idx: Array.from({ length: c.ledsPerFan }, (_, k) => z.start + a * c.ledsPerFan + k).filter(i => i < z.start + z.count) }); }
  }
  for (const d of st.devices.filter(x => x.inCase)) for (const z of d.zones) {
    if (z.kind === 'matrix' || z.count < 1 || st.settings.fanChannels.some(c => c.deviceId === d.id && c.zone === z.name) || (st.settings.strips ?? []).some(c => c.deviceId === d.id && c.zone === z.name)) continue;
    if (d.zones.length < 2) continue;
    out.push({ id: `${d.id}#z:${z.name}`, label: z.name, dev: d.id, idx: Array.from({ length: z.count }, (_, k) => z.start + k) });
  }
  return out;
}

/* ================= Telemetry Sync: Messwert → Ziel → Darstellung ================= */
type TTarget = { id: string; label: string; group: string; devices: string[] | null; ledMask?: Record<string, number[]> | null };
const KB_ZONES: [string, RegExp][] = [
  ['Funktionstasten', /^Key: F([1-9]|1[0-2])$/i], ['Ziffernreihe', /^Key: [0-9]$/], ['Nummernblock', /Number Pad|Num ?Lock|^Key: Num/i], ['WASD', /^Key: (W|A|S|D)$/i], ['Pfeiltasten', /Arrow|^Key: (Hoch|Runter|Links|Rechts)$/i],
];
export function teleTargets(st: AmbientState): TTarget[] {
  const t: TTarget[] = [
    { id: 'all', label: 'Alle Geräte', group: 'Gruppen', devices: null },
    { id: '@desk', label: 'Schreibtisch', group: 'Gruppen', devices: ['@desk'] },
    { id: '@case', label: 'Im PC', group: 'Gruppen', devices: ['@case'] },
  ];
  for (const d of st.devices) t.push({ id: d.id, label: d.name, group: 'Geräte', devices: [d.id] });
  for (const d of st.devices.filter(x => x.type === 'Keyboard' || x.type === 'Keypad')) {
    for (const [n, re] of KB_ZONES) { const idx = d.leds.filter(l => re.test(l[1])).map(l => l[0]); if (idx.length) t.push({ id: `${d.id}#${n}`, label: n, group: 'Tastatur', devices: [d.id], ledMask: { [d.id]: idx } }); }
    for (const z of st.settings.keyZones.filter(z => z.deviceId === d.id)) t.push({ id: `${d.id}#u:${z.name}`, label: z.name, group: 'Tastatur', devices: [d.id], ledMask: { [d.id]: z.leds } });
  }
  const fanMask: Record<string, number[]> = {};
  for (const c of st.settings.fanChannels) {
    const d = st.devices.find(x => x.id === c.deviceId); const z = d?.zones.find(q => q.name === c.zone); if (!d || !z) continue;
    const idx = Array.from({ length: z.count }, (_, k) => z.start + k);
    (fanMask[d.id] ??= []).push(...idx);
    t.push({ id: `${d.id}#fan:${c.zone}`, label: /lüfter|fan/i.test(c.zone) ? c.zone : `Lüfter an ${c.zone}`, group: 'Lüfter', devices: [d.id], ledMask: { [d.id]: idx } });
  }
  for (const c of st.settings.strips ?? []) {
    const d = st.devices.find(x => x.id === c.deviceId); const z = d?.zones.find(q => q.name === c.zone); if (!d || !z) continue;
    t.push({ id: `${d.id}#strip:${c.zone}`, label: c.name, group: 'LED-Streifen', devices: [d.id], ledMask: { [d.id]: Array.from({ length: z.count }, (_, k) => z.start + k) } });
  }
  if (Object.keys(fanMask).length) t.splice(3, 0, { id: '#fans', label: 'Alle eingerichteten Lüfter', group: 'Gruppen', devices: Object.keys(fanMask), ledMask: fanMask });
  return t;
}
const sameTarget = (l: AmbientLayer, t: TTarget) => JSON.stringify(l.devices ?? null) === JSON.stringify(t.devices) && JSON.stringify(l.ledMask && Object.keys(l.ledMask).length ? l.ledMask : null) === JSON.stringify(t.ledMask ?? null);

const STOP_PRESETS: [string, (min: number, max: number) => GradStop[]][] = [
  ['Kühl → heiß', (a, b) => [{ value: a, color: '#00E5FF' }, { value: a + (b - a) * 0.35, color: '#2F6BFF' }, { value: a + (b - a) * 0.6, color: '#8A5CFF' }, { value: a + (b - a) * 0.8, color: '#FF8A1F' }, { value: b, color: '#FF1E3C' }]],
  ['Grün → Rot', (a, b) => [{ value: a, color: '#38F5B4' }, { value: (a + b) / 2, color: '#FFC400' }, { value: b, color: '#FF1E3C' }]],
  ['Rot → Grün', (a, b) => [{ value: a, color: '#FF1E3C' }, { value: (a + b) / 2, color: '#FFC400' }, { value: b, color: '#38F5B4' }]],
  ['RØK1N', (a, b) => [{ value: a, color: '#00E5FF' }, { value: b, color: '#8A5CFF' }]],
];

function TeleSync({ st, sc, edit }: { st: AmbientState; sc: AmbientScene; edit: (fn: (s: AmbientScene) => AmbientScene, record?: boolean) => void }) {
  const maps = sc.layers.filter(l => l.effect === 'telemetry');
  const [selId, setSelId] = useState<string | null>(maps[0]?.id ?? null);
  const sel = maps.find(m => m.id === selId) ?? maps[0] ?? null;
  const targets = useMemo(() => teleTargets(st), [st]);
  const upd = (id: string, p: Partial<AmbientLayer>, record = true) => edit(s => ({ ...s, layers: s.layers.map(x => x.id === id ? { ...x, ...p } : x) }), record);
  const metric = (k?: string | null) => st.metrics.find(m => m.key === k);
  const addMap = (l: AmbientLayer) => { if (sc.layers.length >= 16) return; edit(s => ({ ...s, layers: [...s.layers, l] })); setSelId(l.id); };
  const find = (pred: (t: TTarget) => boolean) => targets.find(pred);
  const mat = st.devices.find(d => d.type === 'Mousemat');
  const prof: { name: string; text: string; metric: string; target?: TTarget; display: 'fill' | 'bar'; preset: number }[] = [
    { name: 'GPU-Temperatur auf dem Mauspad', text: 'Kühles Cyan bis Warnrot', metric: 'gpu.temp', target: mat && find(t => t.id === mat.id), display: 'fill', preset: 0 },
    { name: 'CPU-Auslastung auf den Funktionstasten', text: 'Balken von F1 bis F12', metric: 'cpu.load', target: find(t => t.label === 'Funktionstasten'), display: 'bar', preset: 1 },
    { name: 'RAM-Auslastung auf dem Nummernblock', text: 'Balken über den Nummernblock', metric: 'ram.load', target: find(t => t.label === 'Nummernblock'), display: 'bar', preset: 1 },
    { name: 'Temperaturen auf den Gehäuselüftern', text: 'CPU-Temperatur als Farbe', metric: 'cpu.temp', target: find(t => t.id === '#fans') ?? find(t => t.id === '@case'), display: 'fill', preset: 0 },
    { name: 'FPS auf einer LED-Gruppe', text: 'Balken über die Ziffernreihe', metric: 'fps', target: find(t => t.label === 'Ziffernreihe'), display: 'bar', preset: 2 },
  ];
  return (
    <div className="as-tele">
      <div className="as-scroll as-col" style={{ gap: 18 }}>
        <section className="as-col" style={{ gap: 10 }}>
          <h3>Fertige Zuordnungen</h3>
          <div className="as-profiles">{prof.map(p => {
            const m = metric(p.metric);
            return <button key={p.name} className="as-profile" disabled={!p.target || !m} title={!p.target ? 'Dafür fehlt das passende Gerät oder die Zone.' : undefined}
              onClick={() => { if (!p.target || !m) return; addMap({ ...newLayer('telemetry'), name: m.label, metric: m.key, devices: p.target.devices, ledMask: p.target.ledMask ?? null, display: p.display, stops: STOP_PRESETS[p.preset][1](m.min, m.max) }); }}>
              <b>{p.name}</b><span>{p.target ? p.text : 'Passendes Gerät oder Zone nicht vorhanden'}</span>
            </button>;
          })}</div>
        </section>
        <section className="as-col" style={{ gap: 10 }}>
          <div className="as-row"><h3>Zuordnungen in „{sc.name}“</h3><span className="as-grow" /><button className="as-btn sm" disabled={sc.layers.length >= 16} onClick={() => addMap({ ...newLayer('telemetry'), devices: null })}><I.plus />Neue Zuordnung</button></div>
          {!maps.length && <div className="as-empty"><b>Noch keine Zuordnung</b><span className="sm">Ein fertiges Profil wählen oder eine neue Zuordnung anlegen.</span></div>}
          <div className="as-maps">{maps.map(l => {
            const m = metric(l.metric); const t = targets.find(x => sameTarget(l, x));
            const stops = [...(l.stops ?? [])].sort((a, b) => a.value - b.value); const lo = stops[0]?.value ?? 0, hi = stops[stops.length - 1]?.value ?? 100;
            const pos = m?.value != null ? Math.max(0, Math.min(1, (m.value - lo) / Math.max(1e-6, hi - lo))) : null;
            return (
              <div key={l.id} className={`as-map${sel?.id === l.id ? ' sel' : ''}${l.enabled ? '' : ' off'}`} role="button" tabIndex={0} onClick={() => setSelId(l.id)} onKeyDown={e => e.key === 'Enter' && setSelId(l.id)}>
                <div className="as-flow"><b>{m?.label ?? 'Messwert wählen'}</b><I.chevron /><b>{t?.label ?? 'Eigene Auswahl'}</b><I.chevron /><span className="mut">{l.display === 'bar' ? 'Balken' : 'Farbverlauf'}</span></div>
                <div className="as-gbar" style={{ background: `linear-gradient(90deg, ${stops.map(s => s.color).join(',') || '#222,#222'})` }}>{pos != null && <i style={{ left: `${pos * 100}%` }} />}</div>
                <div className="as-row sm"><span className="mut">Aktuell</span><b className="num">{m?.value != null ? `${num(m.value, 1)} ${m.unit}` : 'kein Messwert – bleibt dunkel'}</b><span className="as-grow" />
                  <span onClick={e => e.stopPropagation()} className="as-row" style={{ gap: 4 }}>
                    <button className="as-icon sm" title={l.enabled ? 'Ausblenden' : 'Einblenden'} aria-label={l.enabled ? 'Zuordnung ausblenden' : 'Zuordnung einblenden'} onClick={() => upd(l.id, { enabled: !l.enabled })}>{l.enabled ? <I.eye /> : <I.eyeOff />}</button>
                    <button className="as-icon sm" title="Löschen" aria-label="Zuordnung löschen" onClick={() => edit(s => ({ ...s, layers: s.layers.filter(x => x.id !== l.id) }))}><I.trash /></button>
                  </span>
                </div>
              </div>
            );
          })}</div>
          <p className="fnt sm">Fehlt ein Messwert oder ist er älter als 8 Sekunden, bleibt die Zuordnung dunkel – es entsteht kein irreführendes Licht.</p>
        </section>
        <div style={{ flex: 1, minHeight: 380, display: 'flex' }}><div style={{ flex: 1, display: 'grid' }}><Stage st={st} target={sel?.devices?.length === 1 ? sel.devices[0] : 'all'} onSelect={() => undefined} compact /></div></div>
      </div>
      <aside className="as-panel as-col" style={{ minHeight: 0 }}>
        {sel ? <MapEditor st={st} l={sel} targets={targets} upd={(p, r) => upd(sel.id, p, r)} /> : <div className="as-empty"><b>Keine Zuordnung ausgewählt</b></div>}
      </aside>
    </div>
  );
}

function MapEditor({ st, l, targets, upd }: { st: AmbientState; l: AmbientLayer; targets: TTarget[]; upd: (p: Partial<AmbientLayer>, record?: boolean) => void }) {
  const m = st.metrics.find(x => x.key === l.metric);
  const stops = l.stops ?? [];
  const [stopSel, setStopSel] = useState<number | null>(null);
  const groups = [...new Set(st.metrics.map(x => x.group ?? 'Systemzustand'))];
  const tgroups = [...new Set(targets.map(t => t.group))];
  const cur = targets.find(t => sameTarget(l, t));
  const setStop = (i: number, p: Partial<GradStop>, record = true) => upd({ stops: stops.map((s, j) => j === i ? { ...s, ...p } : s) }, record);
  return (
    <div className="as-scroll" style={{ padding: '6px 20px 20px' }}>
      <div className="as-steps">
        <div className={`as-step${m ? ' done' : ''}`}>
          <span className="as-step-n">1</span>
          <div className="as-col"><h3>Messwert</h3>
            {groups.map(g => <div key={g} className="as-metric-grp"><h4>{g}</h4><div className="as-pill-list">
              {st.metrics.filter(x => (x.group ?? 'Systemzustand') === g).map(x => (
                <button key={x.key} className="as-pill" aria-pressed={l.metric === x.key} onClick={() => upd({ metric: x.key, name: x.label, stops: STOP_PRESETS[x.key.includes('fps') ? 2 : x.key.endsWith('.temp') || x.key.includes('hotspot') ? 0 : 1][1](x.min, x.max) })}>
                  {x.label}<span className="as-mval">{x.value != null ? `${num(x.value, 0)} ${x.unit}` : '—'}</span>
                </button>))}
            </div></div>)}
          </div>
        </div>
        <div className={`as-step${cur || l.devices ? ' done' : ''}`}>
          <span className="as-step-n">2</span>
          <div className="as-col"><h3>Ziel</h3>
            {tgroups.map(g => <div key={g} className="as-metric-grp"><h4>{g}</h4><div className="as-pill-list">
              {targets.filter(t => t.group === g).map(t => <button key={t.id} className="as-pill" aria-pressed={cur?.id === t.id} onClick={() => upd({ devices: t.devices, ledMask: t.ledMask ?? null })}>{t.label}</button>)}
            </div></div>)}
            {!cur && <p className="fnt sm">Eigene Auswahl aus dem Tastatur-Editor.</p>}
          </div>
        </div>
        <div className="as-step done">
          <span className="as-step-n">3</span>
          <div className="as-col" style={{ gap: 12 }}><h3>Darstellung</h3>
            <Seg label="Darstellung" value={l.display} options={[['fill', 'Farbe nach Wert'], ['bar', 'Balken entlang des Ziels']]} onChange={v => upd({ display: v })} />
            <div className="as-gbar" style={{ background: `linear-gradient(90deg, ${[...stops].sort((a, b) => a.value - b.value).map(s => s.color).join(',')})` }}>
              {m?.value != null && stops.length > 1 && <i style={{ left: `${Math.max(0, Math.min(1, (m.value - Math.min(...stops.map(s => s.value))) / Math.max(1e-6, Math.max(...stops.map(s => s.value)) - Math.min(...stops.map(s => s.value))))) * 100}%` }} />}
            </div>
            <div className="as-pill-list">{STOP_PRESETS.map(([n, fn]) => <button key={n} className="as-pill" onClick={() => upd({ stops: fn(m?.min ?? 0, m?.max ?? 100) })}>{n}</button>)}</div>
            <div className="as-col as-stops" style={{ gap: 6 }}>
              {stops.map((s, i) => (
                <div key={i} className="as-row">
                  <button className="as-stop-c" style={{ background: s.color }} aria-label={`Farbe bei ${s.value}`} onClick={() => setStopSel(stopSel === i ? null : i)} />
                  <input className="as-input num" type="number" value={s.value} style={{ width: 90 }} aria-label="Wert" onChange={e => setStop(i, { value: +e.target.value })} />
                  <span className="mut sm">{m?.unit}</span><span className="as-grow" />
                  {stops.length > 2 && <button className="as-icon sm" aria-label="Farbpunkt entfernen" onClick={() => upd({ stops: stops.filter((_, j) => j !== i) })}><I.close /></button>}
                </div>
              ))}
              {stopSel != null && stops[stopSel] && <ColorPicker value={stops[stopSel].color} onChange={c => setStop(stopSel, { color: c }, false)} />}
              {stops.length < 8 && <button className="as-btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => upd({ stops: [...stops, { value: (stops[stops.length - 1]?.value ?? 0) + 10, color: '#FFFFFF' }] })}><I.plus />Farbpunkt</button>}
            </div>
            <Slider label="Glättung" value={l.smoothing} min={0} max={10} step={0.5} fmt={v => v ? `${v} s` : 'aus'} onChange={v => upd({ smoothing: v }, false)} />
            <p className="fnt sm">Grenzwerte frei wählbar – es gibt keine festen Warnschwellen.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export type { Device };
