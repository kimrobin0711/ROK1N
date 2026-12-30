import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { saveScene, type AmbientLayer, type AmbientScene, type AmbientState, type ChoreoPhase, type Dynamics } from '../../lib/ambient';
import { useTwinPkg } from '../../lib/twinActive';
import { TwinPhoto } from './TwinPhoto';
import { decodeFrame } from './SceneShots';
import { Slider } from './ui';

/*
 * Motion Director: Lichtchoreografien aus mehreren Phasen mit Überblendungen, Wiederholungsmodus, kontrollierter Zufallsvariation,
 * optionalem Auslöser, Start-/Endzustand und Verzögerungen je Gerätegruppe. Die Vorschau berechnet der Dienst virtuell
 * (dieselbe Engine wie die echte Ausgabe) – die Beleuchtung ändert sich erst mit „Speichern & anwenden“.
 */
const DYN: [Dynamics, string][] = [['calm', 'Calm'], ['balanced', 'Balanced'], ['intense', 'Intense']];
const GROUPS: [string, string][] = [['monitor', 'Monitor-Leisten'], ['keyboard', 'Tastatur'], ['mousepad', 'Mauspad'], ['case', 'Gehäuse']];
const TRIGGERS: [string, string][] = [['', 'Kein Auslöser – läuft dauerhaft'], ['game.start', 'Spielstart'], ['game.end', 'Spielende'], ['cpu.load', 'Hohe CPU-Auslastung'], ['gpu.load', 'Hohe GPU-Auslastung'], ['temp.rise', 'Temperaturanstieg'], ['fps.target', 'FPS-Ziel erreicht'], ['warning', 'Systemwarnung'], ['resume', 'Rückkehr aus Pause']];
const phase = (effect: string, duration: number, colors: string[], dynamics: Dynamics = 'balanced', name = ''): ChoreoPhase => ({ name, effect, duration, transition: 2, colors, dynamics, speed: 1, intensity: 1, size: 1, complexity: 0.7, direction: 0 });
export const TEMPLATE = (): AmbientLayer => ({
  id: 'choreo', name: 'Choreografie', effect: 'choreo', enabled: true, solo: false, opacity: 1, blend: 'normal', devices: null, colors: [], speed: 1, size: 1, direction: 0, brightness: 1, display: 'fill', smoothing: 1.5,
  repeat: 'loop', variation: 0.3, trigger: null, startColor: '#02060C', endColor: null, delays: { monitor: 0, keyboard: 0, mousepad: 0, case: 0 },
  phases: [phase('motion-bioluminescence', 18, ['#00FFC6', '#00A8FF', '#7A5CFF'], 'calm', 'Ruhe'), phase('motion-shockwave', 10, ['#00E5FF', '#7A5CFF', '#00FFC6'], 'balanced', 'Entladung'), phase('motion-gravity', 12, ['#7A5CFF', '#00E5FF', '#FF2E88'], 'balanced', 'Sog')],
});

export function MotionDirector({ st }: { st: AmbientState }) {
  const mine = st.scenes.filter(s => !s.builtin && s.layers.some(l => l.effect === 'choreo'));
  const [sc, setSc] = useState<AmbientScene>(() => mine[0] ? structuredClone(mine[0]) : { id: '', name: 'Meine Choreografie', builtin: false, brightness: 1, category: 'Eigene', layers: [TEMPLATE()] });
  const [sel, setSel] = useState(0); const [dirty, setDirty] = useState(false); const [msg, setMsg] = useState('');
  const L = sc.layers.find(l => l.effect === 'choreo')!; const ph = L.phases ?? [];
  const setL = (p: Partial<AmbientLayer>) => { setSc(s => ({ ...s, layers: s.layers.map(l => l.effect === 'choreo' ? { ...l, ...p } : l) })); setDirty(true); };
  const setPh = (i: number, p: Partial<ChoreoPhase>) => setL({ phases: ph.map((x, k) => k === i ? { ...x, ...p } : x) });
  const motionFx = st.effects.filter(e => e.category === 'Motion' && e.id !== 'choreo');
  const classicFx = st.effects.filter(e => ['wave', 'gradient', 'aurora', 'plasma', 'breathing', 'stars', 'comet', 'scanner', 'reactor', 'warp', 'spatial-sweep', 'static', 'off'].includes(e.id));
  const total = ph.reduce((a, p) => a + p.duration, 0) || 1;
  const cur = ph[Math.min(sel, ph.length - 1)];
  const info = st.effects.find(e => e.id === cur?.effect);

  // virtuelle Vorschau: Bilder vom Dienst, Zeitachse mit Abspielkopf
  const desk = useTwinPkg('desk'); const [frame, setFrame] = useState<Record<string, Uint8Array> | null>(null); const [t, setT] = useState(0);
  const tRef = useRef(0); const key = JSON.stringify(L);
  useEffect(() => {
    let alive = true; tRef.current = 0; const timers: number[] = [];
    const batch = async () => {
      if (!alive) return; const t0 = tRef.current; const ts = Array.from({ length: 8 }, (_, k) => +(t0 + k * 0.125).toFixed(3)); tRef.current += 1;
      try { const r = await api.post<{ frames: Record<string, string>[] }>('/api/ambient/sceneframe', { scene: { ...sc, layers: [L] }, t: ts });
        r.frames.forEach((f, k) => timers.push(window.setTimeout(() => { if (alive) { setFrame(decodeFrame(f)); setT(ts[k]); } }, k * 125))); } catch { /* nächster Versuch */ }
      timers.push(window.setTimeout(() => void batch(), 1000));
    };
    void batch(); return () => { alive = false; timers.forEach(clearTimeout); };
  }, [key]);
  // Abspielkopf (ohne Zufallsvariation, Wiederholung berücksichtigt)
  const head = useMemo(() => { const order = L.repeat === 'pingpong' && ph.length > 2 ? [...ph.keys(), ...[...ph.keys()].slice(1, -1).reverse()] : [...ph.keys()]; const len = order.reduce((a, i) => a + ph[i].duration, 0) || 1;
    let tt = L.repeat === 'once' ? Math.min(t, len - 0.01) : t % len; for (const i of order) { if (tt < ph[i].duration) return { i, f: tt / ph[i].duration }; tt -= ph[i].duration; } return { i: 0, f: 0 }; }, [t, key]);

  const save = async (apply: boolean) => {
    try { const id = await saveScene({ ...sc, category: 'Eigene' }, apply); setSc(s => ({ ...s, id })); setDirty(false); setMsg(apply ? 'Gespeichert und angewendet.' : 'Gespeichert.'); }
    catch (e) { setMsg(`Nicht gespeichert: ${(e as Error).message}`); }
  };
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= ph.length) return; const n = [...ph]; [n[i], n[j]] = [n[j], n[i]]; setL({ phases: n }); setSel(j); };

  return (
    <div className="md">
      <div className="md-top">
        <select className="as-input" aria-label="Choreografie" value={sc.id} onChange={e => { const s0 = mine.find(m => m.id === e.target.value); if (s0) { setSc(structuredClone(s0)); setSel(0); setDirty(false); } }}>
          {!sc.id && <option value="">{sc.name} (neu)</option>}{mine.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <input className="as-input" aria-label="Name der Choreografie" value={sc.name} onChange={e => { setSc(s => ({ ...s, name: e.target.value })); setDirty(true); }} style={{ width: 220 }} />
        <button className="as-btn sm" onClick={() => { setSc({ id: '', name: 'Neue Choreografie', builtin: false, brightness: 1, category: 'Eigene', layers: [TEMPLATE()] }); setSel(0); setDirty(true); }}>Neue Choreografie</button>
        <span className="as-grow" />{msg && <span className="fnt xs">{msg}</span>}
        <button className="as-btn sm" disabled={!dirty} onClick={() => void save(false)}>Speichern</button>
        <button className="as-btn sm pri" onClick={() => void save(true)}>Speichern & anwenden</button>
      </div>
      <div className="md-stage">
        {frame ? <TwinPhoto st={st} pkg={desk.pkg} label="Virtuelle Vorschau der Choreografie" fill frame={frame} /> : <div className="as-photo-load">Vorschau wird berechnet …</div>}
        <span className="as-badge md-flag">Virtuelle Vorschau · deine Beleuchtung bleibt unverändert{L.trigger ? ' · Auslöser in der Vorschau sofort' : ''}</span>
      </div>
      <div className="md-tl" role="list" aria-label="Zeitachse">
        {ph.map((p, i) => (
          <button key={i} role="listitem" className={`md-ph${i === sel ? ' on' : ''}`} style={{ flexGrow: p.duration, ['--a' as string]: p.colors[0] ?? '#00E5FF', ['--b' as string]: p.colors[1] ?? p.colors[0] ?? '#8A5CFF' }} onClick={() => setSel(i)}
            aria-label={`Phase ${i + 1}: ${p.name || st.effects.find(e => e.id === p.effect)?.name}, ${p.duration} s`}>
            {i > 0 && p.transition > 0 && <i className="md-x" style={{ width: `${Math.min(100, p.transition / p.duration * 100)}%` }} />}
            <b>{p.name || st.effects.find(e => e.id === p.effect)?.name}</b><small>{p.duration} s · {DYN.find(d => d[0] === p.dynamics)?.[1]}</small>
            {head.i === i && <em className="md-head" style={{ left: `${head.f * 100}%` }} />}
          </button>))}
        <button className="md-add" disabled={ph.length >= 12} onClick={() => { setL({ phases: [...ph, phase('motion-scanner', 8, ['#00E5FF', '#0077FF', '#7AF5FF'])] }); setSel(ph.length); }} aria-label="Phase hinzufügen">+</button>
      </div>
      <p className="fnt xs" style={{ margin: '4px 0 0' }}>Gesamt {Math.round(total)} s{L.repeat === 'loop' ? ', danach von vorn' : L.repeat === 'pingpong' ? ', danach rückwärts' : ', danach Endzustand'}{(L.variation ?? 0) > 0 ? ` · Dauern variieren je Durchlauf um bis zu ±${Math.round((L.variation ?? 0) * 40)} %` : ''}</p>
      <div className="md-cols">
        {cur && <section className="as-panel md-panel">
          <div className="as-row" style={{ gap: 8 }}><h3 style={{ margin: 0 }}>Phase {sel + 1}</h3><span className="as-grow" />
            <button className="as-icon sm" aria-label="Phase nach links" disabled={sel === 0} onClick={() => move(sel, -1)}>‹</button>
            <button className="as-icon sm" aria-label="Phase nach rechts" disabled={sel === ph.length - 1} onClick={() => move(sel, 1)}>›</button>
            <button className="as-btn sm ghost" disabled={ph.length <= 1} onClick={() => { setL({ phases: ph.filter((_, k) => k !== sel) }); setSel(Math.max(0, sel - 1)); }}>Entfernen</button></div>
          <label className="md-f">Name<input className="as-input" value={cur.name} onChange={e => setPh(sel, { name: e.target.value })} /></label>
          <label className="md-f">Effekt<select className="as-input" value={cur.effect} onChange={e => { const inf = st.effects.find(x => x.id === e.target.value); setPh(sel, { effect: e.target.value, colors: cur.colors.length >= (inf?.minColors ?? 1) ? cur.colors : [...cur.colors, '#8A5CFF', '#00FFC6'].slice(0, Math.max(1, inf?.minColors ?? 1)) }); }}>
            <optgroup label="Motion">{motionFx.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</optgroup><optgroup label="Klassisch">{classicFx.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</optgroup></select></label>
          <p className="fnt xs" style={{ margin: 0 }}>{info?.description}</p>
          <div className="md-f">Farben<div className="as-row" style={{ gap: 6 }}>{cur.colors.map((c, k) => <input key={k} type="color" value={c} aria-label={`Farbe ${k + 1}`} onChange={e => setPh(sel, { colors: cur.colors.map((x, j) => j === k ? e.target.value.toUpperCase() : x) })} />)}
            {cur.colors.length < 4 && <button className="as-icon sm" aria-label="Farbe hinzufügen" onClick={() => setPh(sel, { colors: [...cur.colors, '#FFFFFF'] })}>+</button>}
            {cur.colors.length > Math.max(1, info?.minColors ?? 1) && <button className="as-icon sm" aria-label="Letzte Farbe entfernen" onClick={() => setPh(sel, { colors: cur.colors.slice(0, -1) })}>−</button>}</div></div>
          {cur.effect.startsWith('motion-') && <div className="md-f">Dynamik<div className="as-row" style={{ gap: 6 }} role="group" aria-label="Dynamik">{DYN.map(([k, l]) => <button key={k} className="as-pill" aria-pressed={cur.dynamics === k} onClick={() => setPh(sel, { dynamics: k })}>{l}</button>)}</div></div>}
          <Slider label="Dauer" value={cur.duration} min={2} max={60} fmt={v => `${v} s`} onChange={v => setPh(sel, { duration: v })} />
          <Slider label="Überblendung von der vorherigen Phase" value={Math.round(cur.transition * 2)} min={0} max={16} fmt={v => `${v / 2} s`} onChange={v => setPh(sel, { transition: v / 2 })} />
          <Slider label="Geschwindigkeit" value={Math.round(cur.speed * 100)} min={20} max={300} step={5} fmt={v => `${v} %`} onChange={v => setPh(sel, { speed: v / 100 })} />
          <Slider label="Intensität" value={Math.round(cur.intensity * 100)} min={10} max={100} fmt={v => `${v} %`} onChange={v => setPh(sel, { intensity: v / 100 })} />
          {cur.effect.startsWith('motion-') && <Slider label="Partikeldichte / Komplexität" value={Math.round(cur.complexity * 100)} min={10} max={150} step={5} fmt={v => `${v} %`} onChange={v => setPh(sel, { complexity: v / 100 })} />}
          {info?.size && <Slider label="Größe" value={Math.round(cur.size * 100)} min={30} max={300} step={5} fmt={v => `${v} %`} onChange={v => setPh(sel, { size: v / 100 })} />}
          {info?.direction && <Slider label="Bewegungsrichtung" value={cur.direction} min={0} max={359} fmt={v => `${v}°`} onChange={v => setPh(sel, { direction: v })} />}
        </section>}
        <section className="as-panel md-panel">
          <h3 style={{ margin: 0 }}>Ablauf</h3>
          <div className="md-f">Wiederholung<div className="as-row" style={{ gap: 6 }} role="group" aria-label="Wiederholungsmodus">
            {([['loop', 'Endlos'], ['pingpong', 'Hin und zurück'], ['once', 'Einmal']] as const).map(([k, l]) => <button key={k} className="as-pill" aria-pressed={(L.repeat ?? 'loop') === k} onClick={() => setL({ repeat: k })}>{l}</button>)}</div></div>
          <Slider label="Kontrollierte Zufallsvariation" value={Math.round((L.variation ?? 0) * 100)} min={0} max={100} fmt={v => `${v} %`} onChange={v => setL({ variation: v / 100 })} />
          <label className="md-f">Auslöser<select className="as-input" value={L.trigger ?? ''} onChange={e => setL({ trigger: e.target.value || null })}>{TRIGGERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {L.trigger && <p className="fnt xs" style={{ margin: 0 }}>Spielt nach dem Auslösen einmal ab. Der Auslöser muss unter Automationen → Reaktionen eingeschaltet sein{st.settings.reactionsEnabled ? '' : ' (Reaktionen sind gerade aus)'}.</p>}
          <div className="as-row" style={{ gap: 14 }}>
            <label className="md-f">Startzustand<input type="color" value={L.startColor ?? '#000000'} onChange={e => setL({ startColor: e.target.value.toUpperCase() })} /></label>
            <label className="md-f">Endzustand<span className="as-row" style={{ gap: 6 }}><input type="color" value={L.endColor ?? '#000000'} onChange={e => setL({ endColor: e.target.value.toUpperCase() })} disabled={!L.endColor} />
              <input type="checkbox" aria-label="Endfarbe verwenden" checked={!!L.endColor} onChange={e => setL({ endColor: e.target.checked ? '#02060C' : null })} /></span></label>
          </div>
          <h4 className="fnt xs" style={{ margin: '6px 0 0' }}>Verzögerung je Gerät (gemeinsame Effektzeit)</h4>
          {GROUPS.map(([g, l]) => <Slider key={g} label={l} value={Math.round(((L.delays ?? {})[g] ?? 0) * 10)} min={-20} max={20} fmt={v => `${v > 0 ? '+' : ''}${(v / 10).toLocaleString('de-DE')} s`} onChange={v => setL({ delays: { ...(L.delays ?? {}), [g]: v / 10 } })} />)}
          <p className="fnt xs" style={{ margin: 0 }}>Ruhephasen ergeben sich aus den Phasen selbst (z. B. Calm-Phasen) und aus den eingebauten Ruhepausen der Motion-Effekte. Stroboskopeffekte gibt es nicht. Mit „Reduzierte Bewegung“ laufen auch Choreografien ruhig.</p>
        </section>
      </div>
    </div>
  );
}
