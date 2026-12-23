import { useEffect, useRef, useState } from 'react';
import '../../styles/ambient.css';
import { api } from '../../lib/api';
import { SCHEMES } from '../../lib/ambient';

type Remote = { scheme?: string | null; allowed: boolean; error?: string; enabled: boolean; brightness: number; activeScene: string; modified: boolean; effective?: { scene: string; reason: string } | null; favorites: string[]; scenes: { id: string; name: string; category?: string; colors: string[] }[] };

/** Licht vom Handy: Szene, Helligkeit, An/Aus – nur wenn am PC freigegeben. Nutzt die bestehende Kopplung. */
export function MobileLight() {
  const [r, setR] = useState<Remote | null>(null);
  const [err, setErr] = useState<string>();
  const [b, setB] = useState(0);
  const t = useRef(0);
  const load = async () => {
    try { const x = await api.get<Remote>('/api/ambient/remote'); setR(x); setB(Math.round(x.brightness * 100)); setErr(undefined); }
    catch (e) { setErr(String((e as Error).message ?? e)); }
  };
  useEffect(() => { void load(); const i = setInterval(load, 5000); return () => clearInterval(i); }, []);
  const send = async (body: object) => { try { const x = await api.post<Remote>('/api/ambient/remote', body); setR(x); } catch (e) { setErr(String((e as Error).message ?? e)); } };
  const send2 = async (name: string | null, colors: string[] | null) => { try { await api.post('/api/ambient/scheme', { name, colors }); await load(); } catch (e) { setErr(String((e as Error).message ?? e)); } };
  if (err && !r) return <div className="ml"><h2>Licht</h2><p className="ml-note">Die Lichtsteuerung vom Handy ist am PC nicht freigegeben. Am PC: Ambient Studio › Zahnrad › Schnittstellen › „Licht vom Handy steuern“.</p></div>;
  if (!r) return <div className="ml"><p className="ml-note">Lädt …</p></div>;
  const fav = r.scenes.filter(s => r.favorites.includes(s.id));
  const rest = r.scenes.filter(s => !r.favorites.includes(s.id));
  const sw = (c: string[]) => c.length > 1 ? `linear-gradient(135deg, ${c.join(',')})` : c[0] ?? '#111';
  const card = (s: Remote['scenes'][number]) => (
    <button key={s.id} className={`ml-scene${r.activeScene === s.id ? ' on' : ''}`} onClick={() => void send({ scene: s.id })}>
      <i style={{ background: sw(s.colors) }} /><span>{s.name}</span>{r.activeScene === s.id && <small>{r.modified ? 'aktiv · angepasst' : 'aktiv'}</small>}
    </button>
  );
  return (
    <div className="ml">
      <div className="ml-power">
        <div><h2>Beleuchtung</h2><span>{r.enabled ? 'An – RØK1N steuert die Geräte' : 'Aus'}</span></div>
        <button role="switch" aria-checked={r.enabled} aria-label="Beleuchtung" className="as-tog big" onClick={() => void send({ enabled: !r.enabled })} />
      </div>
      <label className="ml-bright">
        <span>Helligkeit <b>{b} %</b></span>
        <input type="range" min={0} max={100} value={b} onChange={e => { const v = +e.target.value; setB(v); clearTimeout(t.current); t.current = window.setTimeout(() => void send({ brightness: v / 100 }), 150); }} />
      </label>
      <h3>Farbschema</h3>
      <div className="ml-schemes">
        <button className="as-scheme" aria-pressed={!r.scheme} aria-label="Originalfarben" style={{ background: 'conic-gradient(#555, #999, #555)' }} onClick={() => void send2(null, null)}>↺</button>
        {SCHEMES.map(([n, c]) => <button key={n} className="as-scheme" aria-pressed={r.scheme === n} aria-label={`Farbschema ${n}`} style={{ background: `conic-gradient(${[...c, c[0]].join(',')})` }} onClick={() => void send2(n, c)} />)}
      </div>
      {r.effective && r.effective.reason !== 'Gewählte Szene' && <p className="ml-note">Gerade gilt eine Automation: {r.effective.reason}</p>}
      {fav.length > 0 && <><h3>Favoriten</h3><div className="ml-grid">{fav.map(card)}</div></>}
      <h3>Alle Szenen</h3>
      <div className="ml-grid">{rest.map(card)}</div>
      {err && <p className="ml-note">{err}</p>}
    </div>
  );
}
