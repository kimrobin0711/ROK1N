import { useState } from 'react';
import { api } from '../../lib/api';
import { ambient, LIVE_ID, type AmbientState, type GameRule } from '../../lib/ambient';
import { I } from './icons';
import { Tog } from './ui';
import { ReactionsSection } from './Reactions';

/** Automationen als Sätze: WENN … DANN … – mit Vorrang und erkannten Konflikten. */
export function Automations({ st }: { st: AmbientState }) {
  const s = st.settings;
  const set = (p: Partial<typeof s>) => void ambient.post('/api/ambient/settings', p);
  const rules = s.gameRules;
  const saveRules = (r: GameRule[]) => void ambient.post('/api/ambient/gamerules', r);
  const [draft, setDraft] = useState('');
  const scenes = st.scenes.filter(x => x.id !== LIVE_ID);
  const sceneSel = (v: string, on: (v: string) => void, label: string) => (
    <select className="as-input" aria-label={label} value={v} onChange={e => on(e.target.value)}>{scenes.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
  );
  const name = (id: string) => scenes.find(x => x.id === id)?.name ?? id;
  const games = [...new Set([st.currentGame, ...(st.recentGames ?? [])].filter(Boolean) as string[])];

  // Konflikte erkennen
  const conflicts: string[] = [];
  rules.forEach((r, i) => {
    if (!r.enabled || !r.match.trim()) return;
    const earlier = rules.slice(0, i).find(e => e.enabled && e.match.trim() && r.match.toLowerCase().includes(e.match.trim().toLowerCase()));
    if (earlier) conflicts.push(`„${r.match}“ greift nie, weil „${earlier.match}“ weiter oben schon passt. Reihenfolge ändern oder Text genauer fassen.`);
  });
  if (s.nightEnabled && s.nightFrom === s.nightTo) conflicts.push('Nachtzeit: Beginn und Ende sind gleich – die Regel wird nie aktiv.');
  if (s.nightEnabled && s.nightScene === s.activeScene) conflicts.push(`Nachtzeit aktiviert „${name(s.nightScene)}“ – das ist bereits die gewählte Szene, die Regel ändert nichts.`);
  if (rules.some(r => r.enabled) && !st.currentGame && !(st.recentGames?.length)) conflicts.push('RØK1N hat noch kein Spiel erkannt. Spielregeln greifen, sobald ein Spiel läuft und erkannt wird.');

  const reason = st.effective.reason;
  const now = reason.startsWith('Regel für') ? 'game' : reason.startsWith('Spiel erkannt') ? 'any' : reason.startsWith('Nachtzeit') ? 'night' : 'scene';
  const move = (i: number, d: number) => { const r = [...rules]; const j = i + d; if (j < 0 || j >= r.length) return; [r[i], r[j]] = [r[j], r[i]]; saveRules(r); };

  return (
    <div className="as-auto">
      <div className="as-scroll as-col" style={{ gap: 22 }}>
        <ReactionsSection st={st} />
        <section className="as-col" style={{ gap: 10 }}>
          <h3>Spiele</h3>
          <div className="as-rules">
            {rules.map((r, i) => (
              <div key={i} className={`as-rule${r.enabled ? '' : ' off'}`}>
                <span className="as-rule-ico"><I.play /></span>
                <div className="as-sentence">
                  <span className="kw">WENN</span>
                  <input className="as-input game" list="as-games" aria-label="Spiel" value={r.match} placeholder="Spielname" onChange={e => saveRules(rules.map((x, j) => j === i ? { ...x, match: e.target.value } : x))} />
                  <span>gestartet wird,</span><span className="kw">DANN</span><span>aktiviere</span>
                  {sceneSel(r.scene, v => saveRules(rules.map((x, j) => j === i ? { ...x, scene: v } : x)), 'Szene')}
                </div>
                <button className="as-icon sm" title="Nach oben (höherer Vorrang)" aria-label="Nach oben" disabled={i === 0} onClick={() => move(i, -1)}><span style={{ display: 'grid', transform: 'rotate(-90deg)' }}><I.chevron /></span></button>
                <Tog on={r.enabled} label="Regel aktiv" onChange={v => saveRules(rules.map((x, j) => j === i ? { ...x, enabled: v } : x))} />
                <button className="as-icon sm" title="Regel löschen" aria-label="Regel löschen" onClick={() => saveRules(rules.filter((_, j) => j !== i))}><I.trash /></button>
              </div>
            ))}
            <div className="as-rule">
              <span className="as-rule-ico"><I.plus /></span>
              <form className="as-sentence" onSubmit={e => { e.preventDefault(); if (!draft.trim()) return; saveRules([...rules, { match: draft.trim(), scene: s.autoGameScene, enabled: true }]); setDraft(''); }}>
                <span className="kw">NEU</span>
                <input className="as-input game" list="as-games" aria-label="Spielname für neue Regel" value={draft} placeholder="z. B. Microsoft Flight Simulator" onChange={e => setDraft(e.target.value)} />
                <button className="as-btn sm" type="submit" disabled={!draft.trim() || rules.length >= 20}>Regel anlegen</button>
              </form>
            </div>
            <datalist id="as-games">{games.map(g => <option key={g} value={g} />)}</datalist>
            <div className={`as-rule${s.autoGameEnabled ? '' : ' off'}`}>
              <span className="as-rule-ico"><I.play /></span>
              <div className="as-sentence"><span className="kw">WENN</span><span>ein anderes Spiel läuft,</span><span className="kw">DANN</span><span>aktiviere</span>{sceneSel(s.autoGameScene, v => set({ autoGameScene: v }), 'Szene bei jedem Spiel')}</div>
              <Tog on={s.autoGameEnabled} label="Regel für jedes Spiel aktiv" onChange={v => set({ autoGameEnabled: v })} />
            </div>
            <div className="as-rule">
              <span className="as-rule-ico"><I.undo /></span>
              <div className="as-sentence"><span className="kw">WENN</span><span>das Spiel beendet wird,</span><span className="kw">DANN</span><span>kehrt die vorher gewählte Szene zurück.</span></div>
              <span className="fnt xs" style={{ maxWidth: 120 }}>immer so</span>
            </div>
          </div>
        </section>
        <section className="as-col" style={{ gap: 10 }}>
          <h3>Tageszeit und System</h3>
          <div className="as-rules">
            <div className={`as-rule${s.nightEnabled ? '' : ' off'}`}>
              <span className="as-rule-ico"><I.monitor /></span>
              <div className="as-sentence"><span className="kw">ZWISCHEN</span>
                <input className="as-input hour" type="number" min={0} max={23} aria-label="Beginn (Uhr)" value={s.nightFrom} onChange={e => set({ nightFrom: Math.max(0, Math.min(23, +e.target.value)) })} /><span>und</span>
                <input className="as-input hour" type="number" min={0} max={23} aria-label="Ende (Uhr)" value={s.nightTo} onChange={e => set({ nightTo: Math.max(0, Math.min(23, +e.target.value)) })} /><span>Uhr</span>
                <span className="kw">AKTIVIERE</span>{sceneSel(s.nightScene, v => set({ nightScene: v }), 'Szene nachts')}</div>
              <Tog on={s.nightEnabled} label="Nachtregel aktiv" onChange={v => set({ nightEnabled: v })} />
            </div>
            <div className={`as-rule${s.alertPulse ? '' : ' off'}`}>
              <span className="as-rule-ico"><I.info /></span>
              <div className="as-sentence"><span className="kw">WENN</span><span>RØK1N warnt, pulsiert die Beleuchtung sanft – über jeder Szene.</span></div>
              <Tog on={s.alertPulse} label="Warnungen anzeigen" onChange={v => set({ alertPulse: v })} />
            </div>
            <div className={`as-rule${s.bootOnEnable ? '' : ' off'}`}>
              <span className="as-rule-ico"><I.power /></span>
              <div className="as-sentence"><span className="kw">WENN</span><span>die Beleuchtung eingeschaltet wird, läuft die Boot-Sequenz.</span></div>
              <button className="as-btn ghost sm" onClick={() => void api.post('/api/ambient/boot')}>Abspielen</button>
              <Tog on={s.bootOnEnable} label="Boot-Sequenz beim Einschalten" onChange={v => set({ bootOnEnable: v })} />
            </div>
            <div className={`as-rule${s.reactiveKeys ? '' : ' off'}`}>
              <span className="as-rule-ico"><I.keyboard /></span>
              <div className="as-sentence"><span>Tastendrücke für reaktive Effekte auswerten</span><span className="mut sm" style={{ lineHeight: 1.4 }}>Nur welche Tastenposition gedrückt wird, für wenige Sekunden im Arbeitsspeicher. Kein Text, nichts gespeichert oder übertragen.</span></div>
              <Tog on={s.reactiveKeys} label="Tastendrücke auswerten" onChange={v => set({ reactiveKeys: v })} />
            </div>
          </div>
        </section>
      </div>
      <aside className="as-panel as-col" style={{ minHeight: 0 }}>
        <div className="as-sec as-col" style={{ gap: 12 }}>
          <h3>Vorrang</h3>
          <p className="mut sm">Von oben nach unten: Die erste zutreffende Regel bestimmt die Szene.</p>
          <ol className="as-prio">
            <li className={s.alertPulse ? '' : 'idle'}><span>Warnungen</span><span className="fnt xs">liegen über allem</span></li>
            <li className={now === 'game' ? 'now' : rules.some(r => r.enabled) ? '' : 'idle'}><span>Regeln für einzelne Spiele</span>{now === 'game' && <span className="as-badge ok">wirkt gerade</span>}</li>
            <li className={now === 'any' ? 'now' : s.autoGameEnabled ? '' : 'idle'}><span>Jedes andere Spiel</span>{now === 'any' && <span className="as-badge ok">wirkt gerade</span>}</li>
            <li className={now === 'night' ? 'now' : s.nightEnabled ? '' : 'idle'}><span>Nachtzeit</span>{now === 'night' && <span className="as-badge ok">wirkt gerade</span>}</li>
            <li className={now === 'scene' ? 'now' : ''}><span>Gewählte Szene</span>{now === 'scene' && <span className="as-badge ok">wirkt gerade</span>}</li>
          </ol>
          <p className="sm">Gerade aktiv: <b>{name(st.effective.scene)}</b> <span className="mut">· {reason}</span></p>
          {st.currentGame && <p className="sm mut">Erkanntes Spiel: {st.currentGame}</p>}
        </div>
        <div className="as-sec as-col" style={{ gap: 10 }}>
          <h3>Konflikte</h3>
          {conflicts.length ? conflicts.map((c, i) => <p key={i} className="as-note warn">{c}</p>) : <p className="mut sm">Keine Konflikte gefunden.</p>}
        </div>
      </aside>
    </div>
  );
}
