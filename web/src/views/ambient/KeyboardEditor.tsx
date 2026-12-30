import { useEffect, useMemo, useRef, useState } from 'react';
import { ambient, hex2rgb, keyLabel, liveEdit, newLayer, rgb2hex, sceneById, type AmbientState, type Device } from '../../lib/ambient';
import { useFrame } from '../../lib/anim';
import { downloadText } from '../../lib/api';
import { I } from './icons';
import { KeyboardPhoto, PreviewLightSlider } from './KeyboardPhoto';
import { ColorPicker, QUICK_COLORS, Seg, Slider, TogLabel } from './ui';

const GROUPS: [string, RegExp][] = [
  ['WASD', /^Key: (W|A|S|D)$/i], ['Funktionstasten', /^Key: F([1-9]|1[0-2])$/i], ['Ziffernreihe', /^Key: [0-9]$/],
  ['Buchstaben', /^Key: [A-ZÄÖÜ]$/i], ['Nummernblock', /Number Pad|Num ?Lock|^Key: Num/i], ['Pfeiltasten', /Arrow|^Key: (Hoch|Runter|Links|Rechts)$/i],
  ['Steuertasten', /Control|Strg|Alt|Shift|Umschalt|Windows|Win$|Space|Leertaste|Tab|Escape|Esc$|Enter|Backspace|Rück|Caps|Feststell|Menu/i],
];
const ANIM: [string, string][] = [['comet', 'Lauflicht'], ['scanner', 'Scanner'], ['wave', 'Welle'], ['gradient', 'Verlauf'], ['breathing', 'Atmen'], ['rainbow', 'Regenbogen']];
const REACT: [string, string][] = [['react-glow', 'Tastenleuchten'], ['react-ripple', 'Lichtwelle'], ['react-neighbors', 'Nachbartasten'], ['react-heat', 'Heatmap']];
type Paint = Record<string, string>;

/** Großformatiger Tastatur-Editor: beschriftete Tasten, Mehrfachauswahl, Gruppen, eigene Zonen, reaktive Effekte und Telemetrie. */
export function KeyboardEditor({ st, d, qwertz, advanced, onClose }: { st: AmbientState; d: Device; qwertz: boolean; advanced: boolean; onClose: () => void }) {
  const sc = sceneById(st);
  const paint: Paint = sc?.layers.find(l => l.effect === 'paint')?.paint?.[d.id] ?? {};
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [color, setColor] = useState('#00E5FF');
  const [color2, setColor2] = useState('#8A5CFF');
  const [mode, setMode] = useState<'select' | 'paint' | 'erase' | 'pick'>('select');
  const pipette = mode === 'pick'; const setPipette = (on: boolean) => setMode(on ? 'pick' : 'select');
  const [calib, setCalib] = useState(false);
  const [photo, setPhoto] = useState(() => { try { return localStorage.getItem('rok1n.kbedit.photo') === '1'; } catch { return false; } });
  const [note, setNote] = useState<string>();
  const clip = useRef<{ du: number; dv: number; c: string }[] | null>(null);
  const stroke = useRef<Paint | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const [rect, setRect] = useState<null | { x0: number; y0: number; x1: number; y1: number }>(null);
  const [zoneName, setZoneName] = useState('');
  const [tab, setTab] = useState<'color' | 'react' | 'anim' | 'tele'>('color');
  const [animFx, setAnimFx] = useState('comet');
  const [order, setOrder] = useState<number[]>([]);
  const [recording, setRecording] = useState(false);
  const [aSpeed, setASpeed] = useState(1);
  const [aTail, setATail] = useState(1.5);
  const [reactFx, setReactFx] = useState('react-glow');
  const [metric, setMetric] = useState('cpu.load');
  const undo = useRef<Paint[]>([]), redo = useRef<Paint[]>([]);
  const [, bump] = useState(0);
  const plate = useRef<HTMLDivElement>(null);
  const undoBtn = useRef<HTMLButtonElement>(null), redoBtn = useRef<HTMLButtonElement>(null);
  // vorhandenes Lauflicht dieses Geräts: wird geändert statt neu angelegt
  const seqL = sc?.layers.find(l => l.effect === 'sequence' && l.devices?.[0] === d.id) ?? null;
  const updSeq = (p: Partial<NonNullable<typeof seqL>>) => { if (!seqL) return; liveEdit(s => ({ ...s, layers: s.layers.filter(l => !(l.effect === 'sequence' && l.devices?.[0] === d.id && l.id !== seqL.id)).map(l => l.id === seqL.id ? { ...l, ...p } : l) })); };
  const loaded = useRef(false);
  useEffect(() => {
    if (tab !== 'anim' || loaded.current || !seqL) return;
    loaded.current = true; setOrder(seqL.sequence ?? []); setASpeed(seqL.speed); setATail(seqL.size);
    if (seqL.colors[0]) setColor(seqL.colors[0]); if (seqL.colors[1]) setColor2(seqL.colors[1]);
  }, [tab, seqL]);
  const keyEls = useRef(new Map<number, HTMLButtonElement>());
  const mz = d.zones.find(z => z.kind === 'matrix');
  const cols = mz?.matrixWidth || 22, rows = mz?.matrixHeight || 6;
  const real = d.leds.some(l => (l[7] ?? 0) > 0);
  // Reihen: aus den echten Tastenpositionen (hohe Tasten wie Num + zählen nicht als eigene Reihe)
  const rowVs = useMemo(() => {
    if (!real) return Array.from({ length: rows }, (_, r) => (r + 0.5) / rows);
    const vs: number[] = [];
    for (const l of d.leds) { if ((l[8] ?? 0) > 0.16 || (l[7] ?? 0) < 0) continue; if (!vs.some(x => Math.abs(x - l[4]) < 0.03)) vs.push(l[4]); }
    return vs.sort((a, b) => a - b);
  }, [d, real, rows]);
  const rowOf = (v: number) => { let b = 0; rowVs.forEach((x, i) => { if (Math.abs(x - v) < Math.abs(rowVs[b] - v)) b = i; }); return b; };

  // Live-Farben der Engine direkt auf die Tasten (ohne React-Neuzeichnen)
  useFrame(() => {
    const c = ambient.frame?.colors[d.id]; if (!c) return;
    for (const [i, el] of keyEls.current) {
      const r = c[i * 3], g = c[i * 3 + 1], b = c[i * 3 + 2]; if (r === undefined) continue;
      const L = Math.max(r, g, b);
      el.style.setProperty('--glow', L > 8 ? `rgba(${r},${g},${b},.85)` : 'transparent');
      el.style.setProperty('--lc', L > 8 ? `rgb(${Math.min(255, r + 50)},${Math.min(255, g + 50)},${Math.min(255, b + 50)})` : '#59626c');
    }
  });

  const writePaint = (next: Paint, record = true) => {
    if (record) { undo.current = [...undo.current.slice(-59), paint]; redo.current = []; bump(n => n + 1); }
    liveEdit(s => {
      const layers = [...s.layers]; let i = layers.findIndex(l => l.effect === 'paint');
      if (i < 0) { layers.push(newLayer('paint')); i = layers.length - 1; }
      layers[i] = { ...layers[i], paint: { ...(layers[i].paint ?? {}), [d.id]: next } };
      return { ...s, layers };
    });
  };
  const apply = (fn: (i: number, t: number) => string | null) => {
    if (!sel.size) return;
    const next = { ...paint };
    const us = d.leds.filter(l => sel.has(l[0])).map(l => l[3]); const u0 = Math.min(...us), u1 = Math.max(...us);
    for (const l of d.leds) if (sel.has(l[0])) { const c = fn(l[0], us.length > 1 ? (l[3] - u0) / Math.max(1e-6, u1 - u0) : 0); if (c) next[l[0]] = c; else delete next[l[0]]; }
    writePaint(next);
  };
  const addLayer = (effect: string, extra: Record<string, unknown>, leds: number[] = [...sel]) => {
    const info = st.effects.find(e => e.id === effect);
    liveEdit(s => s.layers.length >= 16 ? s : ({ ...s, layers: [...s.layers, { ...newLayer(effect, info), devices: [d.id], ledMask: { [d.id]: [...new Set(leds)] }, ...extra }] }));
  };
  const visible = d.leds.filter(l => (l[7] ?? 0) >= 0);
  const nearest = (u: number, v: number) => { let best = -1, bd = 1e9; for (const l of visible) { const dd = (l[3] - u) ** 2 + ((l[4] - v) * 3) ** 2; if (dd < bd) { bd = dd; best = l[0]; } } return bd < 0.0009 ? best : -1; };
  const copySel = () => {
    const ls = d.leds.filter(l => sel.has(l[0]) && paint[l[0]]); if (!ls.length) { setNote('Nichts zu kopieren – die Auswahl hat keine gemalten Farben.'); return; }
    const u0 = Math.min(...ls.map(l => l[3])), v0 = Math.min(...ls.map(l => l[4]));
    clip.current = ls.map(l => ({ du: l[3] - u0, dv: l[4] - v0, c: paint[l[0]] })); setNote(`${ls.length} Farben kopiert – Ziel auswählen und einfügen.`);
  };
  const pasteSel = () => {
    const cb = clip.current; if (!cb) return;
    const anchor = d.leds.filter(l => sel.has(l[0])); const u0 = anchor.length ? Math.min(...anchor.map(l => l[3])) : 0, v0 = anchor.length ? Math.min(...anchor.map(l => l[4])) : 0;
    const next = { ...paint }; let n = 0; for (const c of cb) { const i = nearest(u0 + c.du, v0 + c.dv); if (i >= 0) { next[i] = c.c; n++; } }
    writePaint(next); setNote(`${n} von ${cb.length} Farben eingefügt.`);
  };
  const exportProfile = () => {
    const keys: Record<string, string> = {}; for (const l of d.leds) if (paint[l[0]]) keys[l[1]] = paint[l[0]];
    downloadText(`ROK1N-Tastatur-${d.name.replace(/[^\w\- ]+/g, '').trim() || 'Profil'}.json`, JSON.stringify({ format: 'rok1n-keyboard', version: 1, device: d.name, keys }, null, 2));
  };
  const importProfile = async (f: File) => {
    try {
      const j = JSON.parse(await f.text()) as { format?: string; keys?: Record<string, string> };
      if (j.format !== 'rok1n-keyboard' || !j.keys) throw new Error();
      const byName = new Map(d.leds.map(l => [l[1], l[0]])); const next: Paint = { ...paint }; let n = 0, miss = 0;
      for (const [k, c] of Object.entries(j.keys)) { if (!/^#[0-9a-f]{6}$/i.test(c)) continue; const i = byName.get(k); if (i == null) { miss++; continue; } next[i] = c.toUpperCase(); n++; }
      writePaint(next); setNote(`${n} Tasten übernommen${miss ? `, ${miss} gibt es auf dieser Tastatur nicht` : ''}.`);
    } catch { setNote('Die Datei ist kein RØK1N-Tastaturprofil.'); }
  };
  const identify = (i: number) => { void ambient.post('/api/ambient/test', { deviceId: d.id, led: i, count: 1 }); setNote(`LED ${i} (${d.leds.find(l => l[0] === i)?.[1].replace(/^Key: /, '')}) leuchtet jetzt 3 Sekunden weiß auf der Tastatur.`); };
  const ledAt = (e: React.PointerEvent) => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-led]') as HTMLElement | null; return el ? +el.dataset.led! : -1; };
  const strokeAt = (i: number) => { const sk = stroke.current; if (!sk || i < 0) return; const want = mode === 'erase' ? undefined : color.toUpperCase(); if (sk[i] === want) return; if (want) sk[i] = want; else delete sk[i]; writePaint({ ...sk }, false); };
  const pos = (e: React.PointerEvent) => { const rc = plate.current!.getBoundingClientRect(); return { x: (e.clientX - rc.left) / rc.width, y: (e.clientY - rc.top) / rc.height }; };
  const inRect = useMemo(() => {
    if (!rect) return new Set<number>();
    const [x0, x1] = [Math.min(rect.x0, rect.x1), Math.max(rect.x0, rect.x1)], [y0, y1] = [Math.min(rect.y0, rect.y1), Math.max(rect.y0, rect.y1)];
    return new Set(d.leds.filter(l => l[3] >= x0 && l[3] <= x1 && l[4] >= y0 && l[4] <= y1).map(l => l[0]));
  }, [rect, d]);
  const zones = st.settings.keyZones.filter(z => z.deviceId === d.id);
  const saveZones = (zs: typeof zones) => void ambient.post('/api/ambient/keyzones', [...st.settings.keyZones.filter(z => z.deviceId !== d.id), ...zs]);
  const kw = 100 / cols * 0.9, kh = 100 / rows * 0.82;
  const selRows = [...new Set(d.leds.filter(l => (l[7] ?? 0) >= 0).map(l => rowOf(l[4])))].sort((a, b) => a - b);

  return (
    <div className="as-detail" role="dialog" aria-label={`Tastatur-Editor – ${d.name}`} tabIndex={-1}
      onKeyDown={e => {
        if ((e.target as HTMLElement).closest('input,select,textarea')) return;
        const k = e.key.toLowerCase(); const mod = e.ctrlKey || e.metaKey;
        if (mod && k === 'c') { e.preventDefault(); copySel(); } else if (mod && k === 'v') { e.preventDefault(); pasteSel(); }
        else if (mod && k === 'a') { e.preventDefault(); setSel(new Set(visible.map(l => l[0]))); }
        else if (mod && k === 'z') { e.preventDefault(); (e.shiftKey ? redoBtn : undoBtn).current?.click(); } else if (mod && k === 'y') { e.preventDefault(); redoBtn.current?.click(); }
        else if (k === 'delete' || k === 'backspace') { if (sel.size) { e.preventDefault(); apply(() => null); } }
        else if (k === 'escape') { setSel(new Set()); setMode('select'); }
      }}>
      <div className="as-detail-head">
        <button className="as-btn ghost" onClick={onClose}><span style={{ display: 'grid', transform: 'rotate(180deg)' }}><I.chevron /></span>Zurück</button>
        <div className="as-col" style={{ gap: 0 }}><h2>Tastatur-Editor</h2><span className="mut sm">{d.name} · {d.leds.length} Tasten</span></div>
        <span className="as-grow" />
        <span className={recording ? 'sm' : 'mut sm'} style={recording ? { color: 'var(--acc)' } : undefined}>{recording ? `Aufnahme läuft – Tasten in der gewünschten Reihenfolge anklicken (${order.length})` : sel.size ? `${sel.size} Tasten ausgewählt` : 'Tasten anklicken oder ein Rechteck ziehen'}</span>
        <button className="as-btn ghost sm" onClick={exportProfile} title="Gemalte Tastenfarben als Datei sichern"><I.download />Profil exportieren</button>
        <button className="as-btn ghost sm" onClick={() => fileIn.current?.click()} title="Tastaturprofil laden (Zuordnung über die Tastennamen)"><I.upload />Importieren</button>
        <input ref={fileIn} type="file" accept="application/json,.json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void importProfile(f); e.target.value = ''; }} />
        <button ref={undoBtn} className="as-icon" disabled={!undo.current.length} title="Rückgängig (Strg+Z)" aria-label="Rückgängig" onClick={() => { const p = undo.current.pop(); if (!p) return; redo.current.push(paint); bump(n => n + 1); writePaint(p, false); }}><I.undo /></button>
        <button ref={redoBtn} className="as-icon" disabled={!redo.current.length} title="Wiederholen (Strg+Y)" aria-label="Wiederholen" onClick={() => { const n = redo.current.pop(); if (!n) return; undo.current.push(paint); bump(x => x + 1); writePaint(n, false); }}><I.redo /></button>
        <button className="as-btn pri" onClick={onClose}>Fertig</button>
      </div>
      <div className="as-detail-body">
        <section className="as-panel as-kb-wrap">
          <div className="as-kb-tools" role="toolbar" aria-label="Werkzeuge">
            <div className="as-seg" role="group" aria-label="Werkzeug">
              {([['select', 'Auswählen', 'Klicken, Umschalt/Strg ergänzt, Rechteck ziehen'], ['paint', 'Malen', 'Mit gedrückter Maus über Tasten streichen'], ['erase', 'Radieren', 'Gemalte Farben wegstreichen'], ['pick', 'Pipette', 'Farbe einer Taste übernehmen']] as const).map(([k, l, t]) =>
                <button key={k} aria-pressed={mode === k} title={t} onClick={() => setMode(k)}>{l}</button>)}
            </div>
            <span className="sep" />
            <button className="as-btn sm ghost" disabled={!sel.size} title="Farben der Auswahl kopieren (Strg+C)" onClick={copySel}>Kopieren</button>
            <button className="as-btn sm ghost" disabled={!clip.current} title="An der Auswahl einfügen (Strg+V)" onClick={pasteSel}>Einfügen</button>
            <span className="as-grow" />
            <div className="as-seg" role="group" aria-label="Darstellung">
              <button aria-pressed={!photo} onClick={() => { setPhoto(false); try { localStorage.setItem('rok1n.kbedit.photo', '0'); } catch { /* egal */ } }}>Schema</button>
              <button aria-pressed={photo} title="Fotorealistische Draufsicht mit den echten Tastenfarben" onClick={() => { setPhoto(true); try { localStorage.setItem('rok1n.kbedit.photo', '1'); } catch { /* egal */ } }}>Foto</button>
            </div>
            <label className="as-check" title="Beim Anklicken leuchtet die zugeordnete LED auf der echten Tastatur 3 Sekunden weiß"><input type="checkbox" checked={calib} onChange={e => setCalib(e.target.checked)} />LED-Kalibrierung</label>
          </div>
          {photo && d.type === 'Keyboard' && (
            <div className="as-kb-photo">
              <KeyboardPhoto st={st} view="editor" selected={sel} onKey={(i, add) => {
                if (calib) identify(i);
                if (recording) { setOrder(o => o.length >= 400 ? o : [...o, i]); return; }
                if (mode === 'paint' || mode === 'erase') { undo.current = [...undo.current.slice(-59), paint]; redo.current = []; bump(n => n + 1); const nx = { ...paint }; if (mode === 'erase') delete nx[i]; else nx[i] = color.toUpperCase(); writePaint(nx, false); return; }
                if (pipette) { const c = paint[i]; if (c) setColor(c); else setNote('Diese Taste hat keine gemalte Farbe.'); setPipette(false); return; }
                const n = new Set(add ? sel : []); if (add && sel.has(i)) n.delete(i); else n.add(i); setSel(n);
              }} />
              <div className="as-stage-pv"><PreviewLightSlider /></div>
            </div>
          )}
          <div className="as-kb" style={photo && d.type === 'Keyboard' ? { display: 'none' } : undefined}>
            <div ref={plate} className="as-kb-plate" style={{ cursor: pipette ? 'copy' : mode === 'paint' ? 'crosshair' : mode === 'erase' ? 'cell' : 'default' }}
              onPointerDown={e => {
                if (mode === 'paint' || mode === 'erase') { undo.current = [...undo.current.slice(-59), paint]; redo.current = []; bump(n => n + 1); stroke.current = { ...paint }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); strokeAt(ledAt(e)); return; }
                if ((e.target as HTMLElement).closest('[data-led],[data-row]')) return; const p = pos(e); setRect({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
              onPointerMove={e => { if (stroke.current) { strokeAt(ledAt(e)); return; } if (rect) { const p = pos(e); setRect({ ...rect, x1: p.x, y1: p.y }); } }}
              onPointerUp={e => { if (stroke.current) { stroke.current = null; return; } if (rect) { setSel(e.shiftKey || e.ctrlKey ? new Set([...sel, ...inRect]) : inRect); setRect(null); } }}>
              {selRows.map(r => <button key={r} data-row className="as-rowsel" style={{ top: `${rowVs[r] * 100}%` }} title={`Reihe ${r + 1} auswählen`} aria-label={`Reihe ${r + 1} auswählen`}
                onClick={e => { const idx = d.leds.filter(l => (l[7] ?? 0) >= 0 && rowOf(l[4]) === r).map(l => l[0]); setSel(e.shiftKey || e.ctrlKey ? new Set([...sel, ...idx]) : new Set(idx)); }}>{r + 1}</button>)}
              {d.leds.map(([i, name, , u, v, , , lw, lh]) => {
                if ((lw ?? 0) < 0) return null;   // LED ohne Taste (z. B. ANSI-\ auf ISO-Tastaturen)
                const wide = /Space|Leertaste/i.test(name) ? 5.6 : /Enter|Shift|Umschalt|Backspace|Rück|Caps|Feststell|Number Pad 0$/i.test(name) ? 1.7 : /Tab|Control|Strg/i.test(name) ? 1.3 : 1;
                const on = sel.has(i) || inRect.has(i); const lbl = keyLabel(name, qwertz, d.simulated);
                return <button key={i} data-led={i} ref={el => { if (el) keyEls.current.set(i, el); else keyEls.current.delete(i); }} className={`as-key${on ? ' sel' : ''}`} title={name.replace(/^Key: /, '') + (advanced ? ` · LED ${i}` : '')} aria-label={`Taste ${lbl || name.replace(/^Key: /, '')}`} aria-pressed={on}
                  style={{ left: `${u * 100}%`, top: `${v * 100}%`, width: lw ? `${lw * 100 - 0.5}%` : `${kw * wide}%`, height: lh ? `${lh * 100 - 1.6}%` : `${kh}%` }}
                  onClick={e => {
                    if (mode === 'paint' || mode === 'erase') return;
                    if (calib) identify(i);
                    if (recording) { setOrder(o => o.length >= 400 ? o : [...o, i]); return; }
                    if (pipette) { const c = paint[i]; if (c) setColor(c); else setNote('Diese Taste hat keine gemalte Farbe.'); setPipette(false); return; }
                    const n = new Set(e.shiftKey || e.ctrlKey ? sel : []); if (sel.has(i) && (e.shiftKey || e.ctrlKey)) n.delete(i); else n.add(i); setSel(n);
                  }}>
                  <span>{lbl}</span>{advanced && !recording && <small>{i}</small>}{recording && order.includes(i) && <small style={{ color: 'var(--acc)', fontWeight: 700 }}>{order.map((x, k) => x === i ? k + 1 : null).filter(Boolean).join(',')}</small>}
                </button>;
              })}
              {rect && <i className="as-kb-rect" style={{ left: `${Math.min(rect.x0, rect.x1) * 100}%`, top: `${Math.min(rect.y0, rect.y1) * 100}%`, width: `${Math.abs(rect.x1 - rect.x0) * 100}%`, height: `${Math.abs(rect.y1 - rect.y0) * 100}%` }} />}
            </div>
          </div>
          <div className="as-kb-groups" role="group" aria-label="Schnellauswahl">
            {GROUPS.map(([n, re]) => { const idx = d.leds.filter(l => re.test(l[1])).map(l => l[0]); return idx.length ? <button key={n} className="as-pill" onClick={() => setSel(new Set(idx))}>{n}</button> : null; })}
            <button className="as-pill" onClick={() => setSel(new Set(d.leds.map(l => l[0])))}>Alle</button>
            <button className="as-pill" onClick={() => setSel(new Set(d.leds.filter(l => paint[l[0]]).map(l => l[0])))}>Eingefärbte</button>
            <button className="as-pill" disabled={!sel.size} onClick={() => setSel(new Set())}>Keine</button>
          </div>
          <div className="as-kb-groups" role="group" aria-label="Eigene Zonen">
            {zones.map(z => <span key={z.name} className="as-row" style={{ gap: 2 }}><button className="as-pill" onClick={() => setSel(new Set(z.leds))}>{z.name}</button><button className="as-icon sm" aria-label={`Zone ${z.name} löschen`} title="Zone löschen" onClick={() => saveZones(zones.filter(x => x.name !== z.name))}><I.close /></button></span>)}
            <form className="as-row" onSubmit={e => { e.preventDefault(); if (!zoneName.trim() || !sel.size) return; saveZones([...zones.filter(z => z.name !== zoneName.trim()), { deviceId: d.id, name: zoneName.trim(), leds: [...sel] }]); setZoneName(''); }}>
              <input className="as-input" style={{ width: 200, height: 32 }} placeholder="Auswahl als Zone speichern" aria-label="Name der neuen Zone" value={zoneName} maxLength={30} onChange={e => setZoneName(e.target.value)} />
              <button className="as-btn sm" type="submit" disabled={!sel.size || !zoneName.trim()}>Speichern</button>
            </form>
          </div>
          <div className="as-kb-status" role="status">
            <span><b>{sel.size}</b> {sel.size === 1 ? 'Taste' : 'Tasten'} ausgewählt</span>
            <span>Werkzeug: <b>{({ select: 'Auswählen', paint: 'Malen', erase: 'Radieren', pick: 'Pipette' } as const)[mode]}</b>{recording ? ' · Aufnahme' : ''}{calib ? ' · Kalibrierung' : ''}</span>
            <span className="as-row" style={{ gap: 6 }}>Farbe <i className="as-kb-col" style={{ background: color }} /><b>{color.toUpperCase()}</b></span>
            <span>Ebene: <b>{tab === 'color' ? 'Einzelne LEDs' : tab === 'react' ? 'neue Reaktiv-Ebene' : tab === 'anim' ? (seqL ? 'Lauflicht' : 'neue Animations-Ebene') : 'neue Telemetrie-Ebene'}</b> in „{sc?.name ?? '–'}“</span>
          </div>
          {note && <p className="sm" role="status" style={{ textAlign: 'center', color: 'var(--acc)' }} onClick={() => setNote(undefined)}>{note}</p>}
          <p className="fnt sm" style={{ textAlign: 'center' }}>Strg+C / Strg+V kopiert Farben, Entf entfernt sie, Strg+Z macht rückgängig. Die Zahlen links wählen ganze Reihen.</p>
        </section>
        <aside className="as-panel as-col" style={{ minHeight: 0 }}>
          <div className="as-sec"><Seg label="Werkzeug" value={tab} options={[['color', 'Farbe'], ['react', 'Reaktiv'], ['anim', 'Animation'], ['tele', 'Telemetrie']]} onChange={setTab} /></div>
          <div className="as-scroll" style={{ flex: 1 }}>
            {tab === 'color' && (
              <div className="as-sec as-col" style={{ gap: 14 }}>
                <ColorPicker value={color} onChange={setColor} />
                <div className="as-row wrap">
                  <button className="as-btn pri" disabled={!sel.size} onClick={() => apply(() => color)}>Farbe auf Auswahl</button>
                  <button className="as-btn" aria-pressed={pipette} onClick={() => setPipette(!pipette)}><I.pipette />{pipette ? 'Taste anklicken' : 'Pipette'}</button>
                  <button className="as-btn ghost" disabled={!sel.size} onClick={() => apply(() => null)}>Farbe entfernen</button>
                </div>
                <div className="as-col" style={{ gap: 8 }}>
                  <h4>Verlauf über die Auswahl (links nach rechts)</h4>
                  <div className="as-row"><i style={{ flex: 1, height: 26, borderRadius: 8, background: `linear-gradient(90deg, ${color}, ${color2})` }} /></div>
                  <div className="as-sw-row"><span className="as-sw-lbl">Zweite Farbe</span>{QUICK_COLORS.map(c => <button key={c} className={`as-sw${c === color2 ? ' on' : ''}`} style={{ background: c }} aria-label={`Zweite Farbe ${c}`} onClick={() => setColor2(c)} />)}</div>
                  <button className="as-btn" disabled={sel.size < 2} onClick={() => { const [a1, a2, a3] = hex2rgb(color), [b1, b2, b3] = hex2rgb(color2); apply((_, t) => rgb2hex(a1 + (b1 - a1) * t, a2 + (b2 - a2) * t, a3 + (b3 - a3) * t)); }}>Verlauf anwenden</button>
                </div>
                <p className="fnt sm">Gemalte Farben liegen in der Ebene „Einzelne LEDs“ der aktiven Szene. Speichern über die Leiste oben.</p>
              </div>
            )}
            {tab === 'react' && (
              <div className="as-sec as-col" style={{ gap: 14 }}>
                <TogLabel on={st.settings.reactiveKeys} onChange={v => void ambient.post('/api/ambient/settings', { reactiveKeys: v })} label="Tastendrücke auswerten" hint="Nur welche Tastenposition gedrückt wird, für wenige Sekunden im Arbeitsspeicher. Kein Text, nichts gespeichert oder übertragen." />
                <div className="as-pill-list">{REACT.map(([k, n]) => <button key={k} className="as-pill" aria-pressed={reactFx === k} onClick={() => setReactFx(k)}>{n}</button>)}</div>
                <ColorPicker value={color} onChange={setColor} />
                <button className="as-btn pri" onClick={() => addLayer(reactFx, { colors: reactFx === 'react-heat' ? ['#2F6BFF', '#FF1E3C'] : [color], name: `${REACT.find(r => r[0] === reactFx)?.[1]} (${sel.size ? 'Auswahl' : 'alle Tasten'})` }, sel.size ? [...sel] : visible.map(l => l[0]))}>{sel.size ? `Auf ${sel.size} ausgewählte Tasten legen` : 'Auf alle Tasten legen'}</button>
                <p className="fnt sm">Legt eine zusätzliche Ebene über die Szene: das bisherige Licht bleibt, gedrückte Tasten leuchten auf. Ohne Auswahl gilt sie für alle Tasten.</p>
              </div>
            )}
            {tab === 'anim' && (
              <div className="as-sec as-col" style={{ gap: 16 }}>
                <div className="as-col" style={{ gap: 10 }}>
                  <h3>Effekt über die Auswahl</h3>
                  <p className="mut sm">Läuft nur über die markierten Tasten, von der linken zur rechten.</p>
                  <div className="as-pill-list">{ANIM.map(([k, n]) => <button key={k} className="as-pill" aria-pressed={animFx === k} onClick={() => setAnimFx(k)}>{n}</button>)}</div>
                  <button className="as-btn pri" disabled={!sel.size} onClick={() => addLayer(animFx, { colors: animFx === 'comet' || animFx === 'scanner' || animFx === 'breathing' ? [color] : [color, color2], speed: aSpeed, name: `${ANIM.find(a => a[0] === animFx)?.[1]} (Auswahl)` })}>Auf {sel.size || ''} ausgewählte Tasten legen</button>
                </div>
                <div className="as-col" style={{ gap: 10, borderTop: '1px solid #ffffff0a', paddingTop: 14 }}>
                  <h3>Lauflicht in eigener Reihenfolge</h3>
                  <p className="mut sm">Aufnahme starten und die Tasten nacheinander anklicken. Sie leuchten später genau in dieser Reihenfolge auf, als Schleife.</p>
                  <div className="as-row wrap">
                    <button className={`as-btn${recording ? ' pri' : ''}`} onClick={() => { if (!recording) setOrder([]); setRecording(!recording); }}>{recording ? `Aufnahme beenden (${order.length})` : 'Reihenfolge aufnehmen'}</button>
                    <button className="as-btn ghost" disabled={!order.length} onClick={() => setOrder(order.slice(0, -1))}>Letzte entfernen</button>
                    <button className="as-btn ghost" disabled={!sel.size} onClick={() => setOrder([...sel].sort((a, b) => { const la = d.leds.find(l => l[0] === a)!, lb = d.leds.find(l => l[0] === b)!; return la[4] - lb[4] || la[3] - lb[3]; }))}>Auswahl übernehmen</button>
                  </div>
                  {order.length > 0 && <p className="sm">{order.slice(0, 24).map(i => keyLabel(d.leds.find(l => l[0] === i)?.[1] ?? '', qwertz, d.simulated) || '␣').join(' → ')}{order.length > 24 ? ' …' : ''}</p>}
                  <Slider label="Tempo" value={aSpeed} min={0.1} max={4} step={0.05} fmt={v => `${(v * 4).toFixed(1)} Tasten/s`} onChange={v => { setASpeed(v); if (seqL && !recording) updSeq({ speed: v }); }} />
                  <Slider label="Schweif" value={aTail} min={0.5} max={5} step={0.5} fmt={v => `${v * 2} Tasten`} onChange={v => { setATail(v); if (seqL && !recording) updSeq({ size: v }); }} />
                  <p className="fnt xs">Farbe vom Reiter „Farbe“, der Schweif läuft zur zweiten Farbe aus.</p>
                  <div className="as-row wrap">
                    <button className="as-btn pri" disabled={order.length < 2} onClick={() => {
                      setRecording(false);
                      const p = { colors: [color, color2], speed: aSpeed, size: aTail, sequence: order, ledMask: { [d.id]: [...new Set(order)] }, name: `Lauflicht (${order.length} Tasten)` };
                      if (seqL) updSeq(p); else addLayer('sequence', p, order);
                    }}>{seqL ? 'Änderungen übernehmen' : 'Lauflicht anlegen'}</button>
                    {seqL && <button className="as-btn ghost" onClick={() => liveEdit(s => ({ ...s, layers: s.layers.filter(l => !(l.effect === 'sequence' && l.devices?.[0] === d.id)) }))}>Lauflicht entfernen</button>}
                  </div>
                  {seqL && <p className="fnt xs">Tempo und Schweif wirken sofort. Neue Reihenfolge und Farben mit „Änderungen übernehmen“.</p>}
                </div>
              </div>
            )}
            {tab === 'tele' && (
              <div className="as-sec as-col" style={{ gap: 14 }}>
                <h4>Messwert</h4>
                <select className="as-input" aria-label="Messwert" value={metric} onChange={e => setMetric(e.target.value)}>{st.metrics.map(m => <option key={m.key} value={m.key}>{m.label}{m.value != null ? ` (${Math.round(m.value)} ${m.unit})` : ' (kein Messwert)'}</option>)}</select>
                <button className="as-btn pri" disabled={!sel.size} onClick={() => { const m = st.metrics.find(x => x.key === metric)!; addLayer('telemetry', { metric: m.key, name: `${m.label} (Tasten)`, display: 'bar', stops: [{ value: m.min, color: '#38F5B4' }, { value: (m.min + m.max) / 2, color: '#FFC400' }, { value: m.max, color: '#FF1E3C' }] }); }}>Als Balken auf die Auswahl</button>
                <p className="fnt sm">Der Balken läuft von der linken zur rechten ausgewählten Taste. Farben und Grenzen später unter Effekt-Labor › Telemetry Sync anpassen.</p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
