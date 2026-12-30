import { ambient, type AmbientState, type ReactionRule } from '../../lib/ambient';
import { Tog, TogLabel, Slider } from './ui';

const META: Record<string, { label: string; unit?: string; thr?: [number, number, number]; adv?: boolean; hint: string }> = {
  'game.start': { label: 'Spielstart', hint: 'Welle vom Monitor aus, sobald ein Spiel 3 s stabil erkannt ist' },
  'game.end': { label: 'Spielende', hint: 'Ruhige violette Welle' },
  key: { label: 'Tastendruck', hint: 'Kurzer Lichtimpuls von der gedrückten Taste (braucht „Tastendrücke auswerten“)' },
  'cpu.load': { label: 'CPU-Auslastung über', unit: '%', thr: [50, 100, 1], adv: true, hint: 'Orange Welle aus dem Gehäuse' },
  'gpu.load': { label: 'GPU-Auslastung über', unit: '%', thr: [50, 100, 1], adv: true, hint: 'Grüne Welle aus dem Gehäuse' },
  'temp.rise': { label: 'CPU-Temperatur steigt um', unit: '°C in 30 s', thr: [3, 25, 1], hint: 'Warme Welle aus dem Gehäuse' },
  'fps.target': { label: 'FPS-Ziel erreicht', unit: 'FPS', thr: [30, 360, 1], adv: true, hint: 'Welle vom Monitor, wenn das Ziel gehalten wird' },
  warning: { label: 'Systemwarnung', hint: 'Zwei weiche rote Pulse' },
  'audio.beat': { label: 'Musikimpuls (Bass)', hint: 'Braucht den Audio Reactor; höchstens 2 Impulse pro Sekunde' },
  idle: { label: 'Inaktiv nach', unit: 'min', thr: [1, 120, 1], hint: 'Beleuchtung dimmt sanft, bis wieder getippt wird (braucht „Tastendrücke auswerten“)' },
  resume: { label: 'Rückkehr nach Pause ab', unit: 's', thr: [10, 3600, 5], hint: 'Begrüßungswelle nach Energiesparmodus oder längerer Pause' },
};

/** Automationen → Reaktionen: Ereignisse als Lichtakzente mit Schwelle, Hysterese, Glättung und Abklingzeit. */
export function ReactionsSection({ st }: { st: AmbientState }) {
  const s = st.settings; const rules = s.reactions ?? [];
  const save = (p: { enabled?: boolean; rules?: ReactionRule[]; idleDim?: number }) => void ambient.post('/api/ambient/reactions', p);
  const upd = (kind: string, p: Partial<ReactionRule>) => save({ rules: rules.map(r => r.kind === kind ? { ...r, ...p } : r) });
  const num = (v: number, on: (n: number) => void, [lo, hi, step]: [number, number, number], label: string) =>
    <input className="as-input" type="number" style={{ width: 76 }} min={lo} max={hi} step={step} value={v} aria-label={label} onChange={e => { const n = +e.target.value; if (isFinite(n)) on(Math.max(lo, Math.min(hi, n))); }} />;
  return (
    <section className="as-col" style={{ gap: 10 }}>
      <h3>Reaktionen</h3>
      <TogLabel on={!!s.reactionsEnabled} onChange={v => save({ enabled: v })} label="Ereignisse als Lichtakzente"
        hint="Nur echte Messwerte und Eingaben. Jede Reaktion hat Glättung, Hysterese und eine Abklingzeit, damit nichts ständig neu auslöst." />
      <div className={`as-rules${s.reactionsEnabled ? '' : ' as-dim'}`}>
        {rules.map(r => { const m = META[r.kind]; if (!m) return null; return (
          <div key={r.kind} className={`as-rule${r.enabled ? '' : ' off'}`}>
            <div className="as-sentence">
              <span className="kw">WENN</span><span>{m.label}</span>
              {m.thr && num(r.threshold, v => upd(r.kind, { threshold: v }), m.thr, `${m.label} – Schwelle`)}{m.unit && <span>{m.unit}</span>}
              <span className="kw">DANN</span><span className="mut sm">{m.hint}</span>
            </div>
            <details className="as-acc"><summary className="fnt xs">Feinabstimmung</summary>
              <div className="as-row wrap" style={{ gap: 10, padding: '8px 0' }}>
                <label className="as-row fnt xs" style={{ gap: 6 }}>Abklingzeit {num(r.cooldown, v => upd(r.kind, { cooldown: v }), [0, 3600, 0.1], 'Abklingzeit in Sekunden')} s</label>
                {m.adv && <label className="as-row fnt xs" style={{ gap: 6 }}>Hysterese {num(r.hysteresis, v => upd(r.kind, { hysteresis: v }), [0, 100, 1], 'Hysterese')} {m.unit}</label>}
                {(m.adv || r.kind === 'temp.rise') && <label className="as-row fnt xs" style={{ gap: 6 }}>Glättung {num(r.smoothing, v => upd(r.kind, { smoothing: v }), [0, 30, 0.5], 'Glättung in Sekunden')} s</label>}
              </div>
            </details>
            <Tog on={r.enabled} label={`${m.label} aktiv`} onChange={v => upd(r.kind, { enabled: v })} />
          </div>); })}
      </div>
      <div style={{ maxWidth: 420 }}><Slider label="Helligkeit bei Inaktivität" value={Math.round((s.idleDim ?? 0.45) * 100)} min={10} max={100} fmt={v => `${v} %`} onChange={v => save({ idleDim: v / 100 })} /></div>
      {s.reactionsEnabled && <p className="fnt xs">{st.recentEvents?.length ? `Zuletzt: ${st.recentEvents.map(e => `${META[e.kind]?.label ?? e.kind} (vor ${Math.round(e.ago)} s)`).join(' · ')}` : 'In den letzten Sekunden wurde nichts ausgelöst.'}</p>}
    </section>
  );
}
