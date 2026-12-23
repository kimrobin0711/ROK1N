import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useSnapshot } from '../lib/store';
import type { FanControlStatus } from '../lib/types';
import { FAN_PRESETS, suggestPreset, validateCurve } from '../lib/fanPresets';

/**
 * Expertenmodus „Lüfter“. Einzige Funktion in RØK1N, die Hardware verändert – nur Mainboard-Lüfter und Pumpe.
 * Alle Sicherungen sitzen im Dienst (FanControlService); hier nur Bedienung und Anzeige.
 */

type Kind = 'cpu' | 'pump' | 'case';
interface Pt { t: number; p: number }
interface Curve { channelId: string; source: 'cpu' | 'gpu' | 'max'; points: Pt[] }
interface Channel { id: string; name: string; kind: Kind; rpm?: number; percent?: number; min: number }
interface FanState {
  available: boolean; reason?: string; demo: boolean; enabled: boolean; acknowledgedAt?: string; active: boolean; curves: Curve[];
  rules: { pumpMin: number; cpuMin: number; caseMin: number; testSeconds: number; cpuWarn: number; gpuWarn: number };
  channels?: Channel[]; testCurves?: Curve[]; status?: FanControlStatus;
}

const KIND_LABEL: Record<Kind, string> = { cpu: 'CPU-Lüfter', pump: 'Pumpe', case: 'Gehäuselüfter' };
const SRC_LABEL = { cpu: 'CPU', gpu: 'GPU', max: 'CPU oder GPU (höherer Wert)' } as const;
const T_MIN = 20, T_MAX = 100;

function defaultCurve(ch: Channel, r: FanState['rules']): Curve {
  return { channelId: ch.id, ...FAN_PRESETS.find(p => p.id === 'balanced')!.curve(ch.kind, r) };
}
const validate = (c: Curve, min: number, r: FanState['rules']) => validateCurve(c, min, r);

function CurveEditor({ curve, min, warn, liveTemp, onChange }: { curve: Curve; min: number; warn: number; liveTemp?: number; onChange: (c: Curve) => void }) {
  const W = 420, H = 200, L = 34, B = 22, R = 10, T = 10;
  const x = (t: number) => L + (t - T_MIN) / (T_MAX - T_MIN) * (W - L - R);
  const y = (p: number) => T + (1 - p / 100) * (H - T - B);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const toVal = (ev: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const px = (ev.clientX - r.left) / r.width * W, py = (ev.clientY - r.top) / r.height * H;
    return { t: Math.round(T_MIN + (px - L) / (W - L - R) * (T_MAX - T_MIN)), p: Math.round((1 - (py - T) / (H - T - B)) * 100) };
  };
  const move = (ev: React.PointerEvent) => {
    const i = drag.current; if (i === null) return;
    const v = toVal(ev); const pts = curve.points.map(p => ({ ...p }));
    const lo = i > 0 ? pts[i - 1].t + 1 : T_MIN, hi = i < pts.length - 1 ? pts[i + 1].t - 1 : T_MAX;
    pts[i] = { t: Math.min(hi, Math.max(lo, v.t)), p: Math.min(100, Math.max(min, v.p)) };
    onChange({ ...curve, points: pts });
  };
  const d = curve.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)},${y(p.p)}`).join(' ');
  return (
    <svg ref={svg} className="fan-curve" viewBox={`0 0 ${W} ${H}`} onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerLeave={() => (drag.current = null)} role="img" aria-label="Lüfterkurve">
      {[0, 25, 50, 75, 100].map(p => <g key={p}><line x1={L} x2={W - R} y1={y(p)} y2={y(p)} className="grid" /><text x={L - 6} y={y(p) + 4} textAnchor="end">{p}</text></g>)}
      {[20, 40, 60, 80, 100].map(t => <text key={t} x={x(t)} y={H - 6} textAnchor="middle">{t}°</text>)}
      <rect x={L} y={y(min)} width={W - L - R} height={y(0) - y(min)} className="floor" />
      <line x1={x(warn)} x2={x(warn)} y1={T} y2={H - B} className="warn" />
      <text x={x(warn) - 4} y={H - B - 6} textAnchor="end" className="warn-t">Warnschwelle {warn}°</text>
      {liveTemp !== undefined && liveTemp >= T_MIN && <line x1={x(Math.min(T_MAX, liveTemp))} x2={x(Math.min(T_MAX, liveTemp))} y1={T} y2={H - B} className="live" />}
      <path d={`${d} L${x(T_MAX)},${y(curve.points[curve.points.length - 1].p)}`} className="line" />
      {curve.points.map((p, i) => (
        <circle key={i} cx={x(p.t)} cy={y(p.p)} r={7} className="pt" tabIndex={0} aria-label={`Punkt ${i + 1}: ${p.t} °C, ${p.p} %`}
          onPointerDown={ev => { (ev.target as Element).setPointerCapture?.(ev.pointerId); drag.current = i; }}
          onKeyDown={ev => {
            const pts = curve.points.map(q => ({ ...q })); const k = ev.key;
            if (k === 'ArrowUp') pts[i].p = Math.min(100, pts[i].p + 1); else if (k === 'ArrowDown') pts[i].p = Math.max(min, pts[i].p - 1);
            else if (k === 'ArrowRight') pts[i].t = Math.min(i < pts.length - 1 ? pts[i + 1].t - 1 : T_MAX, pts[i].t + 1);
            else if (k === 'ArrowLeft') pts[i].t = Math.max(i > 0 ? pts[i - 1].t + 1 : T_MIN, pts[i].t - 1); else return;
            ev.preventDefault(); onChange({ ...curve, points: pts });
          }} />
      ))}
    </svg>
  );
}

function Acknowledge({ onDone }: { onDone: () => void }) {
  const [ok, setOk] = useState(false); const [err, setErr] = useState<string>();
  return (
    <div className="fan-ack">
      <p><b>Nur für erfahrene Nutzer.</b> Im Expertenmodus steuert RØK1N die Lüfter- und Pumpenanschlüsse deines Mainboards selbst, statt sie dem BIOS zu überlassen.</p>
      <ul>
        <li>Zu langsame Lüfter oder eine stehende Pumpe können CPU und Mainboard überhitzen.</li>
        <li>RØK1N setzt Untergrenzen (Pumpe 50 %, CPU-Lüfter 20 %), schaltet bei Warn-Temperaturen alle gesteuerten Lüfter auf 100 % und gibt beim Beenden, Standby und Absturz alles an das BIOS zurück. Garantien gibt es trotzdem keine.</li>
        <li>Grafikkarten-Lüfter, Spannungen, Takt, Power Limits und BIOS-Einstellungen bleiben unberührt.</li>
        <li>Teste neue Kurven zuerst mit offenem Gehäuse und sieh nach, ob sich alle Lüfter und die Pumpe drehen.</li>
      </ul>
      <label className="row"><input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} /> Ich habe das verstanden und übernehme die Verantwortung.</label>
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn danger" disabled={!ok} onClick={() => api.post('/api/fans/enable', { acknowledge: true }).then(onDone, e => setErr((e as Error).message))}>Expertenmodus einschalten</button>
      </div>
      {err && <div className="note warn">{err}</div>}
    </div>
  );
}

export function FanExpertSection() {
  const [s, setS] = useState<FanState>();
  const [draft, setDraft] = useState<Record<string, Curve | null>>({});
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const snap = useSnapshot();
  const status = snap?.fanControl ?? s?.status;
  const load = () => api.get<FanState>('/api/fans').then(setS, () => { /* nur lokal */ });
  useEffect(() => { void load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, []);

  // Entwurf aus gespeicherten Kurven (einmalig, sobald Anschlüsse bekannt sind)
  const inited = useRef(false);
  useEffect(() => {
    if (!s?.channels || inited.current) return;
    inited.current = true;
    const d: Record<string, Curve | null> = {};
    for (const ch of s.channels) d[ch.id] = s.curves.find(c => c.channelId === ch.id) ?? null;
    setDraft(d);
  }, [s]);

  if (!s) return <p className="dim">Wird geladen…</p>;
  if (!s.enabled) return s.available || s.demo ? <Acknowledge onDone={load} /> : <div className="note">{s.reason}</div>;

  const run = async (url: string, body?: unknown) => {
    setBusy(true); setErr(undefined);
    try { setS(await api.post<FanState>(url, body)); }
    catch (e) {
      if (e instanceof ApiError) setErr(e.message); else setErr(String(e));
    } finally { setBusy(false); }
  };
  const cpuT = snap?.cpu?.packageTemp, gpuT = snap?.gpus[0]?.temp;
  const tempOf = (src: Curve['source']) => src === 'cpu' ? cpuT : src === 'gpu' ? gpuT : Math.max(cpuT ?? -1, gpuT ?? -1) >= 0 ? Math.max(cpuT ?? -1, gpuT ?? -1) : undefined;
  const chosen = Object.values(draft).filter((c): c is Curve => !!c);
  const problems = chosen.flatMap(c => { const ch = s.channels?.find(x => x.id === c.channelId); return ch ? validate(c, ch.min, s.rules).map(e => `${ch.name}: ${e}`) : []; });
  const mode = status?.mode ?? 'bios';
  const fitNow = suggestPreset({ gaming: !!snap?.activeSession, cpuLoad: snap?.cpu?.load, gpuLoad: snap?.gpus[0]?.load });
  const applyPreset = (id: string) => {
    const pr = FAN_PRESETS.find(p => p.id === id)!;
    const checked = Object.entries(draft).filter(([, c]) => !!c).map(([k]) => k);
    const targets = (s.channels ?? []).filter(ch => checked.length ? checked.includes(ch.id) : (ch.rpm ?? 0) > 0);
    const next = { ...draft };
    for (const ch of targets) next[ch.id] = { channelId: ch.id, ...pr.curve(ch.kind, s.rules) };
    setDraft(next);
  };

  return (
    <div className="fan-expert">
      {s.demo && <div className="note">Demo-Modus: simulierte Anschlüsse, es wird keine Hardware angesteuert.</div>}
      {!s.available && <div className="note warn">{s.reason}</div>}

      <div className={`fan-state ${status?.emergency ? 'crit' : mode}`}>
        <b>{status?.emergency ? `Notfall: alle gesteuerten Lüfter 100 % (${status.emergencyReason})` : mode === 'testing' ? `Testlauf – noch ${status?.testSecondsLeft ?? '…'} s, danach zurück ohne Bestätigung` : mode === 'active' ? 'RØK1N steuert die gewählten Lüfter' : 'BIOS steuert alle Lüfter'}</b>
        <div className="row">
          {mode === 'testing' && <><button className="btn primary" disabled={busy} onClick={() => run('/api/fans/confirm')}>Übernehmen</button><button className="btn" disabled={busy} onClick={() => run('/api/fans/cancel')}>Verwerfen</button></>}
          {mode === 'bios' && s.curves.length > 0 && !s.active && <button className="btn" disabled={busy || !s.available} onClick={() => run('/api/fans/resume')}>Bestätigte Kurven wieder aktivieren</button>}
          {mode !== 'bios' && <button className="btn danger" disabled={busy} onClick={() => run('/api/fans/release')}>Alle Lüfter an das BIOS zurückgeben</button>}
        </div>
      </div>
      {status?.lastError && <div className="note warn">Schreibfehler, alles an das BIOS zurückgegeben: {status.lastError}</div>}

      <h3 className="sub">Vorschläge nach Einsatz</h3>
      <p className="dim small">Ausgangspunkte, keine für deinen PC gemessenen Bestwerte. Ein Klick setzt die Kurven für die angehakten Anschlüsse (ohne Haken: für alle, die sich drehen). Danach wie gewohnt 60 s testen und übernehmen.</p>
      <div className="fan-presets">
        {FAN_PRESETS.map(pr => {
          const fit = pr.id === fitNow;
          return (
            <button key={pr.id} className={`fan-preset ${fit ? 'fit' : ''}`} onClick={() => applyPreset(pr.id)}>
              <span className="row"><b>{pr.name}</b>{fit && <span className="pill on"><i className="led" />passt gerade</span>}</span>
              <small className="when">{pr.when}</small>
              <small className="dim">{pr.effect}</small>
            </button>
          );
        })}
      </div>

      <div className="fan-list">
        {(s.channels ?? []).map(ch => {
          const c = draft[ch.id]; const live = status?.channels.find(x => x.id === ch.id);
          const warn = c?.source === 'gpu' ? s.rules.gpuWarn : s.rules.cpuWarn;
          const errs = c ? validate(c, ch.min, s.rules) : [];
          return (
            <div key={ch.id} className={`fan-ch ${c ? 'on' : ''}`}>
              <div className="fan-head">
                <label className="row"><input type="checkbox" checked={!!c} onChange={e => setDraft({ ...draft, [ch.id]: e.target.checked ? defaultCurve(ch, s.rules) : null })} />
                  <b>{ch.name}</b></label>
                <span className="dim small">{KIND_LABEL[ch.kind]} · min. {ch.min} %</span>
                <span className="spacer" />
                <span className="num">{live?.rpm ?? ch.rpm ?? '—'} U/min</span>
                <span className={`pill ${live?.controlled ? 'warn' : ''}`}><i className="led" />{live?.controlled ? `RØK1N ${live.target} %` : 'BIOS'}</span>
              </div>
              {live?.note && <div className="dim small">{live.note}</div>}
              {ch.rpm === 0 && <div className="note warn small">Meldet 0 U/min – entweder nichts angeschlossen oder der Lüfter steht. Nicht steuern, bevor das geklärt ist.</div>}
              {c && (
                <>
                  <div className="row" style={{ gap: 8, margin: '6px 0' }}>
                    <span className="dim small">Temperatur von</span>
                    <select className="input" value={c.source} onChange={e => setDraft({ ...draft, [ch.id]: { ...c, source: e.target.value as Curve['source'] } })}>
                      {(Object.keys(SRC_LABEL) as Curve['source'][]).map(k => <option key={k} value={k}>{SRC_LABEL[k]}</option>)}
                    </select>
                    <button className="btn sm" disabled={c.points.length >= 8} onClick={() => {
                      const p = c.points; let gi = 0, gap = 0;
                      for (let i = 1; i < p.length; i++) if (p[i].t - p[i - 1].t > gap) { gap = p[i].t - p[i - 1].t; gi = i; }
                      if (gap < 4) return;
                      const mid = { t: Math.round((p[gi - 1].t + p[gi].t) / 2), p: Math.round((p[gi - 1].p + p[gi].p) / 2) };
                      setDraft({ ...draft, [ch.id]: { ...c, points: [...p.slice(0, gi), mid, ...p.slice(gi)] } });
                    }}>Punkt hinzufügen</button>
                    <button className="btn sm" disabled={c.points.length <= 2} onClick={() => setDraft({ ...draft, [ch.id]: { ...c, points: c.points.filter((_, i) => i !== Math.floor(c.points.length / 2)) } })}>Punkt entfernen</button>
                    <button className="btn sm" onClick={() => setDraft({ ...draft, [ch.id]: defaultCurve(ch, s.rules) })}>Vorschlag</button>
                  </div>
                  <CurveEditor curve={c} min={ch.min} warn={warn} liveTemp={tempOf(c.source)} onChange={nc => setDraft({ ...draft, [ch.id]: nc })} />
                  <div className="fan-pts num small">{c.points.map((p, i) => <span key={i}>{p.t}° → {p.p} %</span>)}</div>
                  {errs.map(e => <div key={e} className="note warn small">{e}</div>)}
                </>
              )}
            </div>
          );
        })}
      </div>

      <div className="row" style={{ marginTop: 12, gap: 10 }}>
        <button className="btn primary" disabled={busy || !s.available || chosen.length === 0 || problems.length > 0 || mode === 'testing'}
          onClick={() => run('/api/fans/test', { curves: chosen })}>Kurven {s.rules.testSeconds} s testen</button>
        <span className="dim small">Nach dem Test „Übernehmen“ drücken – sonst geht alles automatisch zurück an das BIOS bzw. die vorherigen Kurven.</span>
      </div>
      {err && <div className="note warn" style={{ marginTop: 8 }}>{err}</div>}
      <details style={{ marginTop: 14 }}>
        <summary>Expertenmodus ausschalten</summary>
        <p className="dim small">Gibt alle Lüfter an das BIOS zurück und blendet diesen Bereich wieder aus. Gespeicherte Kurven bleiben erhalten.</p>
        <button className="btn danger sm" disabled={busy} onClick={() => run('/api/fans/disable')}>Ausschalten</button>
      </details>
    </div>
  );
}
