import { useState } from 'react';
import { ambient, type AmbientState } from '../../lib/ambient';
import { TogLabel } from './ui';

const set = (p: object) => void ambient.post('/api/ambient/settings', p);

/** Schalter und Status für Audio Reactor, wenn ein Audio-Effekt gewählt ist. */
export function AudioControls({ st, compact }: { st: AmbientState; compact?: boolean }) {
  const s = st.settings; const a = st.audio;
  const [askMic, setAskMic] = useState(false);
  if (!a?.available) return <p className="as-note">Audio Reactor gibt es nur in der Windows-App.</p>;
  return (
    <div className="as-col" style={{ gap: 10 }}>
      <TogLabel on={s.audioEnabled} onChange={v => set({ audioEnabled: v })} label="Audio Reactor einschalten" hint={s.audioMicrophone ? 'Quelle: Mikrofon' : 'Quelle: was Windows gerade abspielt (Loopback)'} />
      {!compact && (s.audioMicrophone
        ? <TogLabel on onChange={() => set({ audioMicrophone: false })} label="Mikrofon statt Windows-Ausgang" hint="Ausschalten, um wieder den Windows-Ausgang zu nutzen." />
        : askMic
          ? <div className="as-note warn as-col" style={{ gap: 8 }}><span>Das Mikrofon hört dann den Raum mit. RØK1N wertet nur die Lautstärke je Frequenzband aus – nichts wird aufgenommen, gespeichert oder übertragen.</span>
              <div className="as-row"><button className="as-btn sm" onClick={() => { set({ audioMicrophone: true }); setAskMic(false); }}>Mikrofon verwenden</button><button className="as-btn ghost sm" onClick={() => setAskMic(false)}>Abbrechen</button></div></div>
          : <button className="as-btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAskMic(true)}>Stattdessen das Mikrofon verwenden …</button>)}
      {s.audioEnabled && <AudioMeter st={st} />}
      <p className="fnt xs">Ausgewertet werden nur 16 Frequenzbänder im Arbeitsspeicher. Keine Aufnahme, keine Speicherung, keine Übertragung. Die Quelle läuft nur, solange eine Szene mit Audio-Effekt aktiv ist.</p>
    </div>
  );
}

function AudioMeter({ st }: { st: AmbientState }) {
  const a = st.audio!;
  return (
    <div className="as-col" style={{ gap: 6 }}>
      <span className="sm">{a.running ? <>Läuft · {a.source}{a.simulated && <span className="as-badge sim" style={{ marginLeft: 6 }}>Simulation</span>}</> : a.error ? <span style={{ color: 'var(--warn)' }}>{a.error}</span> : <span className="mut">Startet, sobald eine Szene mit Audio-Effekt läuft.</span>}</span>
      {a.running && a.bands && <div style={{ display: 'flex', gap: 3, height: 34, alignItems: 'flex-end' }}>{a.bands.map((v, i) => <i key={i} style={{ flex: 1, height: `${Math.max(4, v * 100)}%`, borderRadius: 2, background: 'linear-gradient(0deg, #00e5ff, #8a5cff)' }} />)}</div>}
    </div>
  );
}

/** Schalter und Status für Screen Sync, wenn ein Bildschirm-Effekt gewählt ist. */
export function ScreenControls({ st, compact }: { st: AmbientState; compact?: boolean }) {
  const s = st.settings; const c = st.screen;
  if (!c?.available) return <p className="as-note">Screen Sync gibt es nur in der Windows-App.</p>;
  return (
    <div className="as-col" style={{ gap: 10 }}>
      <TogLabel on={s.screenEnabled} onChange={v => set({ screenEnabled: v })} label="Screen Sync einschalten" hint="LEDs übernehmen die Farben des Bildes." />
      {!compact && c.monitors.length > 1 && (
        <label className="as-col" style={{ gap: 4 }}><span className="fnt xs">Bildschirm</span>
          <select className="as-input" value={s.screenMonitor} onChange={e => set({ screenMonitor: +e.target.value })}>{c.monitors.map((m, i) => <option key={i} value={i}>{m}</option>)}</select></label>
      )}
      {s.screenEnabled && <span className="sm">{c.running ? <>Läuft{c.simulated && <span className="as-badge sim" style={{ marginLeft: 6 }}>Simulation</span>}</> : c.error ? <span style={{ color: 'var(--warn)' }}>{c.error}</span> : <span className="mut">Startet, sobald eine Szene mit Bildschirm-Effekt läuft.</span>}</span>}
      <p className="fnt xs">Der Bildschirm wird beim Lesen auf 48 × 27 Pixel verkleinert und nur im Arbeitsspeicher gehalten – keine Screenshots, keine Speicherung, keine Übertragung. Geschützte Inhalte (z. B. Streamingdienste) liefert Windows schwarz; das wird nicht umgangen.</p>
    </div>
  );
}
