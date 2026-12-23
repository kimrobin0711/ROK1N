import { useMemo, useRef, useState } from 'react';
import { hex2rgb, hsv2rgb, rgb2hex, rgb2hsv, type Device } from '../lib/ambient';

const GROUPS: [string, RegExp][] = [
  ['WASD', /^Key: (W|A|S|D)$/i],
  ['Pfeiltasten', /Arrow|^Key: (Hoch|Runter|Links|Rechts)$/i],
  ['F-Tasten', /^Key: F([1-9]|1[0-2])$/i],
  ['Ziffernreihe', /^Key: [0-9]$/],
  ['Nummernblock', /Num|Number Pad|Keypad/i],
  ['Steuerung', /Ctrl|Strg|Alt|Shift|Umschalt|Win|Space|Leertaste|Tab|Esc/i],
];

/**
 * Keyboard Studio: Tasten einzeln oder per Rechteck auswählen und einfärben. Arbeitet auf den echten LED-Namen und
 * -Positionen des Geräts (bei OpenRGB aus der Tastaturmatrix).
 */
export function KeyEditor({ device, paint, onChange, onClose }: { device: Device; paint: Record<string, string>; onChange: (p: Record<string, string>) => void; onClose: () => void }) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [color, setColor] = useColor('#00E5FF');
  const [color2, setColor2] = useState('#8A5CFF');
  const [pipette, setPipette] = useState(false);
  const [rect, setRect] = useState<null | { x0: number; y0: number; x1: number; y1: number }>(null);
  const [swatches, setSwatches] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('rok1n.swatches') ?? '[]'); } catch { return []; } });
  const box = useRef<HTMLDivElement>(null);
  const isKb = device.type === 'Keyboard' || device.type === 'Keypad';
  const mz = device.zones.find(z => z.kind === 'matrix');
  // Nicht-Tastaturen: LEDs je Zone nummeriert statt langer Namen
  const zoneOf = (i: number) => device.zones.find(z => i >= z.start && i < z.start + z.count);
  // Im LED Studio: jede Zone eine Zeile, LEDs in Kabelreihenfolge (statt Ring/Rand wie in der Vorschau)
  const zoneIdx = (i: number) => device.zones.findIndex(z => i >= z.start && i < z.start + z.count);
  const at = (l: (typeof device.leds)[number]): [number, number] => {
    if (isKb) return [l[3], l[4]];
    const zi = zoneIdx(l[0]); const z = device.zones[zi];
    return [((l[0] - (z?.start ?? 0)) + 0.5) / Math.max(1, ...device.zones.map(q => q.count)), (Math.max(0, zi) + 0.5) / Math.max(1, device.zones.length)];
  };
  const label = (i: number, name: string) => isKb ? name.replace(/^Key: /, '').replace(/^Number Pad /, 'Num ').slice(0, 9) : String(i - (zoneOf(i)?.start ?? 0) + 1);
  const maxZone = Math.max(1, ...device.zones.map(z => z.count));
  const kw = mz ? 100 / mz.matrixWidth * 0.9 : Math.min(4, 100 / maxZone * 0.85), kh = mz ? 100 / mz.matrixHeight * 0.82 : 12;
  const [r, g, b] = hex2rgb(color); const [hh, ss, vv] = rgb2hsv(r, g, b);

  const apply = (fn: (i: number, u: number) => string | null) => {
    const next = { ...paint };
    const us = device.leds.filter(l => sel.has(l[0])).map(l => at(l)[0]); const u0 = Math.min(...us), u1 = Math.max(...us);
    for (const l of device.leds) if (sel.has(l[0])) { const c = fn(l[0], us.length > 1 ? (at(l)[0] - u0) / Math.max(1e-6, u1 - u0) : 0); if (c) next[l[0]] = c; else delete next[l[0]]; }
    onChange(next);
  };
  const saveSwatch = () => { const s = [color, ...swatches.filter(x => x !== color)].slice(0, 16); setSwatches(s); try { localStorage.setItem('rok1n.swatches', JSON.stringify(s)); } catch { /* egal */ } };
  const pos = (e: React.PointerEvent) => { const rc = box.current!.getBoundingClientRect(); return { x: (e.clientX - rc.left) / rc.width, y: (e.clientY - rc.top) / rc.height }; };
  const inRect = useMemo(() => {
    if (!rect) return new Set<number>();
    const [x0, x1] = [Math.min(rect.x0, rect.x1), Math.max(rect.x0, rect.x1)], [y0, y1] = [Math.min(rect.y0, rect.y1), Math.max(rect.y0, rect.y1)];
    return new Set(device.leds.filter(l => { const [u, v] = at(l); return u >= x0 && u <= x1 && v >= y0 && v <= y1; }).map(l => l[0]));
  }, [rect, device]);

  return (
    <div className="key-editor" role="dialog" aria-label={`Tasten einfärben – ${device.name}`}>
      <div className="ke-head">
        <div><b>{isKb ? 'Keyboard Studio' : 'LED Studio'}</b><span className="dim small"> · {device.name} · {device.leds.length} LEDs · {sel.size} ausgewählt</span></div>
        <button className="btn sm" onClick={onClose}>Fertig</button>
      </div>
      <div className="ke-body">
        <div className="ke-board-wrap">
          {!isKb && <p className="dim small">Jede Zeile ist ein Anschluss bzw. eine Zone des Geräts, die Kästchen sind die LEDs in Reihenfolge (1 = erste LED am Kabel). Zone oben anklicken, Farbe wählen, „Farbe setzen“.</p>}
          <div ref={box} className={`ke-board${pipette ? ' pipette' : ''}${isKb ? '' : ' strip'}`} style={isKb ? undefined : { ['--zones' as string]: device.zones.length }}
            onPointerDown={e => { if ((e.target as HTMLElement).dataset.led) return; const p = pos(e); setRect({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
            onPointerMove={e => { if (rect) { const p = pos(e); setRect({ ...rect, x1: p.x, y1: p.y }); } }}
            onPointerUp={e => { if (rect) { setSel(e.shiftKey ? new Set([...sel, ...inRect]) : inRect); setRect(null); } }}>
            {device.leds.map(led => { const [i, name] = led; const [u, v] = at(led);
              const wide = /Leertaste|Space/i.test(name) ? 5 : /Enter|Umschalt|Shift|Rück|Backspace|Feststell|Caps|Tab/i.test(name) ? 1.6 : 1;
              const c = paint[i]; const on = sel.has(i) || inRect.has(i);
              return <button key={i} data-led={i} className={`ke-key${on ? ' sel' : ''}`} title={name.replace(/^Key: /, '')}
                style={{ left: `${u * 100}%`, top: `${v * 100}%`, width: `${kw * (isKb ? wide : 1)}%`, ...(isKb ? { height: `${kh}%` } : { aspectRatio: '1' }), ['--kc' as string]: c ?? 'transparent' }}
                onClick={e => {
                  if (pipette) { if (c) setColor(c); setPipette(false); return; }
                  const n = new Set(e.shiftKey || e.ctrlKey ? sel : []); if (sel.has(i) && (e.shiftKey || e.ctrlKey)) n.delete(i); else n.add(i); setSel(n);
                }}>
                <span>{label(i, name)}</span>
              </button>;
            })}
            {rect && <i className="ke-rect" style={{ left: `${Math.min(rect.x0, rect.x1) * 100}%`, top: `${Math.min(rect.y0, rect.y1) * 100}%`, width: `${Math.abs(rect.x1 - rect.x0) * 100}%`, height: `${Math.abs(rect.y1 - rect.y0) * 100}%` }} />}
          </div>
          <div className="ke-groups">
            <span className="dim small">Auswahl:</span>
            {isKb ? GROUPS.map(([n, re]) => <button key={n} className="btn sm" onClick={() => setSel(new Set(device.leds.filter(l => re.test(l[1])).map(l => l[0])))}>{n}</button>)
              : device.zones.filter(z => z.count > 0).map(z => <button key={z.name} className="btn sm" onClick={() => setSel(new Set(Array.from({ length: z.count }, (_, k) => z.start + k)))}>{z.name} ({z.count})</button>)}
            <button className="btn sm" onClick={() => setSel(new Set(device.leds.map(l => l[0])))}>Alle</button>
            <button className="btn sm" onClick={() => setSel(new Set(device.leds.filter(l => paint[l[0]]).map(l => l[0])))}>Eingefärbte</button>
            <button className="btn sm ghost" onClick={() => setSel(new Set())}>Keine</button>
            <span className="dim small">Ziehen = Rechteck, Umschalt/Strg = hinzufügen</span>
          </div>
        </div>
        <div className="ke-tools">
          <div className="ke-color">
            <input type="color" value={color} onChange={e => setColor(e.target.value.toUpperCase())} aria-label="Farbe" />
            <input className="input" value={color} onChange={e => /^#?[0-9a-f]{6}$/i.test(e.target.value) && setColor(('#' + e.target.value.replace('#', '')).toUpperCase())} aria-label="HEX" />
          </div>
          <div className="ke-num">
            {(['R', 'G', 'B'] as const).map((k2, j) => <label key={k2}>{k2}<input className="input" type="number" min={0} max={255} value={[r, g, b][j]} onChange={e => { const a = [r, g, b]; a[j] = +e.target.value; setColor(rgb2hex(a[0], a[1], a[2])); }} /></label>)}
            {(['H', 'S', 'V'] as const).map((k2, j) => <label key={k2}>{k2}<input className="input" type="number" min={0} max={j ? 100 : 359} value={[hh, ss, vv][j]} onChange={e => { const a = [hh, ss, vv]; a[j] = +e.target.value; const [x, y, z] = hsv2rgb(a[0], a[1], a[2]); setColor(rgb2hex(x, y, z)); }} /></label>)}
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <button className="btn primary sm" disabled={!sel.size} onClick={() => apply(() => color)}>Farbe setzen</button>
            <button className={`btn sm${pipette ? ' on' : ''}`} onClick={() => setPipette(!pipette)}>Pipette</button>
            <button className="btn sm" disabled={!sel.size} onClick={() => apply(() => null)}>Entfernen</button>
          </div>
          <div className="ke-grad">
            <span className="dim small">Verlauf über die Auswahl (links → rechts)</span>
            <div className="row" style={{ gap: 6 }}>
              <input type="color" value={color} onChange={e => setColor(e.target.value.toUpperCase())} aria-label="Verlauf von" />
              <i className="ke-grad-bar" style={{ background: `linear-gradient(90deg, ${color}, ${color2})` }} />
              <input type="color" value={color2} onChange={e => setColor2(e.target.value.toUpperCase())} aria-label="Verlauf bis" />
              <button className="btn sm" disabled={sel.size < 2} onClick={() => { const [a1, a2, a3] = hex2rgb(color), [b1, b2, b3] = hex2rgb(color2); apply((_, t) => rgb2hex(a1 + (b1 - a1) * t, a2 + (b2 - a2) * t, a3 + (b3 - a3) * t)); }}>Anwenden</button>
            </div>
          </div>
          <label className="ke-bright"><span className="dim small">Helligkeit der Auswahl</span>
            <input type="range" min={10} max={100} defaultValue={100} onChange={e => { const f = +e.target.value / 100; apply(i => { const c = paint[i] ?? color; const [x, y, z] = hex2rgb(c); const [h1, s1] = rgb2hsv(x, y, z); const [p, q, w] = hsv2rgb(h1, s1, f * 100); return rgb2hex(p, q, w); }); }} />
          </label>
          <div className="ke-sw">
            <span className="dim small">Eigene Farben</span>
            <div className="row wrap" style={{ gap: 4 }}>
              {swatches.map(c => <button key={c} className="swatch" style={{ background: c }} title={c} onClick={() => setColor(c)} />)}
              <button className="btn sm" onClick={saveSwatch}>+ {color}</button>
            </div>
          </div>
          <p className="dim small">Änderungen landen in der Ebene „Einzelne LEDs“ der aktiven Szene und sind sofort auf dem Gerät zu sehen, wenn die Lichtsteuerung eingeschaltet ist.</p>
        </div>
      </div>
    </div>
  );
}

function useColor(init: string) { return useState(init); }
