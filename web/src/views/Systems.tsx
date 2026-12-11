import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { store, useStore } from '../lib/store';
import type { RemoteStatus, Snapshot } from '../lib/types';
import { duration, has, num, DASH } from '../lib/format';
import { Bar } from '../components/Hud';

function SystemTile({ name, state, s, error, onRemove, local }: { name: string; state: string; s?: Snapshot; error?: string; onRemove?: () => void; local?: boolean }) {
  const online = state === 'online';
  const h = s?.health;
  return (
    <article className={`sys-tile ${online ? '' : 'off'}`}>
      <header>
        <i className={`led ${online ? 'on' : ''}`} />
        <h3>{name}</h3>
        {local && <span className="code">DIESES SYSTEM</span>}
        {s?.isDemo && <span className="code a1">DEMO</span>}
        {onRemove && <button className="btn sm ghost" onClick={onRemove} aria-label={`${name} entfernen`}>Entfernen</button>}
      </header>
      {!s ? <p className="dim">{online ? 'Warte auf Daten …' : error ? `Nicht erreichbar: ${error}` : 'Nicht verbunden – neuer Versuch läuft automatisch.'}</p> : (
        <>
          <div className="sys-head">
            <div className="sys-score num" data-grade={h?.grade}>{h?.score ?? DASH}</div>
            <div><b>{h?.grade ?? ''}</b><div className="dim small">{s.os?.name} · Laufzeit {duration(s.os?.uptimeSeconds)}</div>
              <div className="dim small">{s.cpu?.name} · {s.gpus[0]?.name ?? 'keine dedizierte GPU'}</div></div>
          </div>
          <div className="sys-bars">
            <label>CPU</label><Bar value={s.cpu?.load} /><span className="num">{num(s.cpu?.load)}% · {has(s.cpu?.packageTemp) ? `${num(s.cpu!.packageTemp)}°` : DASH}</span>
            <label>GPU</label><Bar value={s.gpus[0]?.load} color="var(--a3)" /><span className="num">{num(s.gpus[0]?.load)}% · {has(s.gpus[0]?.temp) ? `${num(s.gpus[0]!.temp)}°` : DASH}</span>
            <label>RAM</label><Bar value={s.memory?.load} color="var(--a2)" /><span className="num">{num(s.memory?.load)}%</span>
          </div>
          <div className="dim small">
            {s.activeSession ? <span className="a1">● {s.activeSession.game}{s.frames?.available ? ` · ${num(s.frames.fps)} FPS` : ''}</span> : 'Kein Spiel aktiv'}
            {s.alerts.length > 0 && <span className="hot"> · {s.alerts.length} Warnung(en)</span>}
            {has(s.power?.estimatedTotalW) && <> · ≈{num(s.power!.estimatedTotalW)} W</>}
          </div>
        </>
      )}
    </article>
  );
}

export function SystemsView() {
  const st = useStore();
  const [remotes, setRemotes] = useState<RemoteStatus[]>([]);
  const [form, setForm] = useState({ name: '', url: 'http://', code: '' });
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const local = st.status?.principal === 'Local';
  const load = () => api.get<{ remotes: RemoteStatus[] }>('/api/systems').then(r => setRemotes(r.remotes)).catch(() => undefined);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);

  const add = async () => {
    setBusy(true); setErr(undefined);
    try { await api.post('/api/systems', form); setForm({ name: '', url: 'http://', code: '' }); await load(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="page systems">
      <h1>Systeme</h1>
      <p className="lead">Überwache mehrere Windows-PCs gleichzeitig, etwa Gaming-PC, Arbeitsnotebook und Heimserver. Jedes System misst selbst und behält seine eigene Historie. Hier siehst du den Live-Zustand aller verbundenen Systeme.</p>
      <div className="sys-grid">
        <SystemTile name={st.snapshot?.systemName ?? 'Dieses System'} state="online" s={st.snapshot} local />
        {remotes.map(r => (
          <SystemTile key={r.id} name={r.name} state={r.state} s={store.remotes.get(r.id) ?? r.latest} error={r.error}
            onRemove={local ? () => { if (confirm(`${r.name} entfernen?`)) api.del(`/api/systems/${r.id}`).then(load); } : undefined} />
        ))}
      </div>

      {local && (
        <div className="section" style={{ marginTop: 28, maxWidth: 900 }}>
          <h2 style={{ marginTop: 0 }}>System hinzufügen</h2>
          <ol className="steps">
            <li>Auf dem anderen PC RØK1N (Desktop-App oder <code>ROK1N.Agent.exe --lan</code>) starten und unter Optionen → Mobile & Netzwerk den LAN-Zugriff aktivieren.</li>
            <li>Dort „Gerät koppeln“ wählen. Angezeigt werden die Adresse und ein Pairing-Code, der 10 Minuten gültig ist.</li>
            <li>Beides hier eintragen.</li>
          </ol>
          <div className="cols" style={{ gridTemplateColumns: '1fr 1.4fr 1.4fr auto', alignItems: 'end' }}>
            <label className="field"><span>Name</span><input className="input" placeholder="Heimserver" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></label>
            <label className="field"><span>Adresse</span><input className="input" placeholder="http://192.168.1.20:47800" value={form.url} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} /></label>
            <label className="field"><span>Pairing-Code</span><input className="input" value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value.trim() }))} /></label>
            <button className="btn primary" disabled={busy || !form.code || form.url.length < 10} onClick={add}>{busy ? 'Koppeln …' : 'System koppeln'}</button>
          </div>
          {err && <div className="note warn" style={{ marginTop: 12 }}>Kopplung fehlgeschlagen: {err}</div>}
        </div>
      )}
    </div>
  );
}
