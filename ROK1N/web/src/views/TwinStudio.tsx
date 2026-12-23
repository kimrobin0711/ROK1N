// DIGITAL TWIN – zentraler Konfigurator: visuelle Eigenschaften (manuell) getrennt von erkannter Hardware,
// vorgerenderte Varianten, optionales lokales Blender-Rendering mit Fortschritt, Abbruch und Cache.
import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { ambient } from '../lib/ambient';
import { navigate } from '../lib/router';
import { useVariants, setCacheViews, type TwinVariant } from '../lib/twinActive';
import { Seg } from '../components/Hud';
import { num } from '../lib/format';

type FanPos = 'side' | 'front' | 'rear' | 'top';
interface TwinFan { pos: FanPos; size: 120 | 140; dir: 'in' | 'out'; type?: string | null }
export interface Visual {
  case: { style: 'panorama' | 'tower' | 'compact'; color: string; glass: number };
  gpu: { mount: 'horizontal' | 'vertical' };
  cooling: { type: 'aio' | 'air'; radiator: 240 | 280 | 360; radPos: 'top' | 'front' };
  fanType: string; fans: TwinFan[]; ram: { count: 2 | 4 }; ledbars: boolean;
}
interface Job { key: string; status: 'running' | 'done' | 'failed' | 'cancelled'; step: string; stepIndex: number; stepCount: number; progress: number; etaSeconds?: number; device?: string; error?: string; log: string[] }
interface Plan { views: string[]; spp: number; estimatedMinutesGpu: number; estimatedMinutesCpu: number }
interface TwinState {
  visual: Visual; active: string; key: string; rendered: boolean;
  detected: { cpu?: string; gpu?: string; board?: string; ramModules: number; fanSensors: { name: string; rpm: number }[]; rgbFanChannels: number; sensorAssignments: number };
  blender: { searched: boolean; found: boolean; path?: string; version?: string; supported: boolean; note?: string; configured?: string; scripts: boolean };
  job: Job | null; cache: { key: string; created: string; device: string; seconds: number; views: string[]; config: Visual }[]; gaming: boolean;
  plans: { standard: Plan; full: Plan; high: Plan };
}

const FAN_TYPES: [string, string][] = [['infinity', 'Infinity Mirror'], ['classic', 'Classic ARGB'], ['dual', 'Dual Ring'], ['bladeglow', 'Blade Glow'], ['minimal', 'Minimal Black'], ['lcd', 'LCD Style']];
const POS_LABEL: Record<FanPos, string> = { side: 'Seitlich', front: 'Vorne', rear: 'Hinten', top: 'Oben' };
const STYLE_LABEL = { panorama: 'Panorama-Glas', tower: 'Klassischer Tower', compact: 'Kompakt' } as const;
const fmtMin = (s?: number) => s == null ? '–' : s < 90 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`;

export function TwinStudioView() {
  const [st, setSt] = useState<TwinState | null>(null);
  const [draft, setDraft] = useState<Visual | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [opts, setOpts] = useState({ explode: true, desk: false, quality: 'standard' as 'standard' | 'high' });
  const [blenderPath, setBlenderPath] = useState('');
  const variants = useVariants();
  const load = () => api.get<TwinState>('/api/twin').then(s => { setSt(s); setCacheViews(s.cache); setDraft(d => d ?? s.visual); }).catch(e => setErr(e instanceof ApiError ? e.message : 'Keine Verbindung.'));
  useEffect(() => { void load(); }, []);
  useEffect(() => {      // während eines Renderings eng nachfragen, sonst gelegentlich
    const t = setInterval(load, st?.job?.status === 'running' ? 1000 : 6000); return () => clearInterval(t);
  }, [st?.job?.status]);
  const dirty = !!st && !!draft && JSON.stringify(draft) !== JSON.stringify(st.visual);
  const call = async (p: Promise<TwinState>) => { setErr(null); try { const s = await p; setSt(s); setCacheViews(s.cache); await ambient.reload(); return s; } catch (e) { setErr(e instanceof ApiError ? e.message : 'Fehler'); return null; } };
  const save = () => draft && call(api.post<TwinState>('/api/twin/visual', draft)).then(s => s && setDraft(s.visual));
  const activate = (a: string) => call(api.post<TwinState>('/api/twin/active', { active: a }));
  const plan = st ? (opts.quality === 'high' ? st.plans.high : opts.desk ? st.plans.full : st.plans.standard) : null;
  const matching = useMemo(() => draft ? variants.find(v => JSON.stringify(norm(v.config as Visual)) === JSON.stringify(norm(draft))) : undefined, [draft, variants]);

  if (!st || !draft) return <div className="page"><h1>Digital Twin</h1><p className="dim">{err ?? 'Lädt …'}</p></div>;
  const job = st.job;
  return (
    <div className="page twin-studio">
      <div className="ts-head">
        <div><h1>Digital Twin</h1><p className="lead">Ein Modell für alle Ansichten: Ambient Studio, Thermal, Hybrid, Airflow, Explosion und Showcase. Erkannte Hardware und Sensoren bleiben unverändert – hier legst du nur das Aussehen fest.</p></div>
        <button className="btn primary" onClick={() => navigate('/showcase')}>Cinematic Showcase starten</button>
      </div>
      {err && <div className="ts-err" role="alert">{err}</div>}

      <section className="panel">
        <h2>Aktives Modell</h2>
        <div className="ts-variants">
          {variants.map(v => <VariantCard key={v.id} v={v} active={st.active === `variant:${v.id}` || (v.id === 'default' && st.active === 'default')} onUse={() => activate(v.id === 'default' ? 'default' : `variant:${v.id}`)} />)}
          {st.cache.map(c => (
            <div key={c.key} className={`ts-var ${st.active === `cache:${c.key}` ? 'on' : ''}`}>
              <img src={`/twin-cache/${c.key}/cinematic/base.webp`} alt="" loading="lazy" />
              <div className="ts-var-b"><b>Eigene Konfiguration</b><span className="dim small">{STYLE_LABEL[c.config.case.style]} · {FAN_TYPES.find(f => f[0] === c.config.fanType)?.[1]} · lokal gerendert ({c.device}, {fmtMin(c.seconds)})</span>
                <div className="ts-row">{st.active === `cache:${c.key}` ? <span className="ts-badge">aktiv</span> : <button className="btn sm" onClick={() => activate(`cache:${c.key}`)}>Verwenden</button>}
                  <button className="btn sm ghost" onClick={() => call(api.post<TwinState>('/api/twin/cache/delete', { key: c.key }))}>Löschen</button></div></div>
            </div>))}
        </div>
      </section>

      <div className="ts-grid">
        <section className="panel">
          <h2>Konfigurator</h2>
          <p className="dim small">Manuell festgelegte, rein visuelle Eigenschaften. RGB-Zuordnung (Lüfter-Einrichtung in Ambient Studio) und Sensorzuordnung (Thermal Vision) ändern nichts an den gerenderten Bildern und brauchen kein neues Rendering.</p>
          <Field label="Gehäuseform"><Seg value={draft.case.style} onChange={v => setDraft(fixup({ ...draft, case: { ...draft.case, style: v } }))} options={[['panorama', 'Panorama-Glas'], ['tower', 'Klassischer Tower'], ['compact', 'Kompakt']]} /></Field>
          <Field label="Gehäusefarbe"><input type="color" value={draft.case.color} onChange={e => setDraft({ ...draft, case: { ...draft.case, color: e.target.value } })} aria-label="Gehäusefarbe" /><span className="dim small">{draft.case.color}</span></Field>
          <Field label="Glastönung"><input type="range" min={0} max={1} step={0.05} value={draft.case.glass} onChange={e => setDraft({ ...draft, case: { ...draft.case, glass: +e.target.value } })} aria-label="Glastönung" /><span className="num small">{Math.round(draft.case.glass * 100)} %</span></Field>
          <Field label="GPU-Montage"><Seg value={draft.gpu.mount} onChange={v => setDraft({ ...draft, gpu: { mount: v } })} options={[['horizontal', 'Horizontal'], ['vertical', 'Vertikal']]} /></Field>
          <Field label="Kühlung"><Seg value={draft.cooling.type} onChange={v => setDraft({ ...draft, cooling: { ...draft.cooling, type: v } })} options={[['aio', 'AIO-Wasserkühlung'], ['air', 'Luftkühlung']]} /></Field>
          {draft.cooling.type === 'aio' && <>
            <Field label="Radiator"><Seg value={draft.cooling.radiator} onChange={v => setDraft({ ...draft, cooling: { ...draft.cooling, radiator: v } })} options={[[240, '240 mm'], [280, '280 mm'], [360, '360 mm']]} /></Field>
            {draft.case.style !== 'panorama' && <Field label="Radiatorposition"><Seg value={draft.cooling.radPos} onChange={v => setDraft({ ...draft, cooling: { ...draft.cooling, radPos: v } })} options={[['top', 'Oben'], ['front', 'Vorne']]} /></Field>}
          </>}
          <Field label="Lüftertyp"><select value={draft.fanType} onChange={e => setDraft({ ...draft, fanType: e.target.value })} aria-label="Lüftertyp">{FAN_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <div className="ts-fans">
            <div className="ts-fans-h"><b>Lüfter</b><span className="dim small">Position, Größe, Richtung, Typ</span></div>
            {draft.fans.map((f, i) => (
              <div className="ts-fan" key={i}>
                <select value={f.pos} onChange={e => setFan(i, { pos: e.target.value as FanPos })} aria-label={`Lüfter ${i + 1}: Position`}>{(['side', 'front', 'rear', 'top'] as FanPos[]).filter(p => draft.case.style === 'panorama' ? p !== 'front' : p !== 'side').map(p => <option key={p} value={p}>{POS_LABEL[p]}</option>)}</select>
                <select value={f.size} onChange={e => setFan(i, { size: +e.target.value as 120 | 140 })} aria-label={`Lüfter ${i + 1}: Größe`}><option value={120}>120 mm</option><option value={140}>140 mm</option></select>
                <select value={f.dir} onChange={e => setFan(i, { dir: e.target.value as 'in' | 'out' })} aria-label={`Lüfter ${i + 1}: Richtung`}><option value="in">Einblasen</option><option value="out">Ausblasen</option></select>
                <select value={f.type ?? ''} onChange={e => setFan(i, { type: e.target.value || null })} aria-label={`Lüfter ${i + 1}: Typ`}><option value="">wie oben</option>{FAN_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <button className="btn sm ghost" onClick={() => setDraft({ ...draft, fans: draft.fans.filter((_, j) => j !== i) })} aria-label={`Lüfter ${i + 1} entfernen`}>Entfernen</button>
              </div>))}
            {draft.fans.length < 10 && <button className="btn sm" onClick={() => setDraft({ ...draft, fans: [...draft.fans, { pos: 'rear', size: 120, dir: 'out' }] })}>Lüfter hinzufügen</button>}
            <p className="dim small">LED-Zuordnung je Lüfter: <button className="as-link" onClick={() => navigate('/ambient')}>Ambient Studio → Lüfter-Einrichtung</button> · Drehzahlsensoren: <button className="as-link" onClick={() => navigate('/thermal')}>Thermal Vision</button>. Beides gilt sofort in allen Ansichten und braucht kein neues Rendering.</p>
            {draft.cooling.type === 'aio' && draft.cooling.radPos === 'top' && <p className="dim small">Bei einem Radiator oben bestimmt die Radiatorgröße die Zahl der oberen Lüfter (240/280: 2, 360: 3).</p>}
          </div>
          <Field label="RAM-Module"><Seg value={draft.ram.count} onChange={v => setDraft({ ...draft, ram: { count: v } })} options={[[2, '2'], [4, '4']]} /></Field>
          <Field label="Leuchtleisten"><label className="chk"><input type="checkbox" checked={draft.ledbars} disabled={draft.case.style !== 'panorama'} onChange={e => setDraft({ ...draft, ledbars: e.target.checked })} /> neben seitlichen Lüftern{draft.case.style !== 'panorama' ? ' (nur Panorama-Glas)' : ''}</label></Field>
          <div className="ts-row">
            <button className="btn primary" disabled={!dirty} onClick={save}>Konfiguration speichern</button>
            <button className="btn ghost" disabled={!dirty} onClick={() => setDraft(st.visual)}>Verwerfen</button>
          </div>
          <p className="small ts-status">{matching ? `Entspricht der vorgerenderten Variante „${matching.title}“ – sofort nutzbar.` : st.rendered && !dirty ? 'Für diese Konfiguration liegt ein lokal gerenderter Satz vor.' : 'Diese Konfiguration ist noch nicht gerendert – rechts siehst du die schnelle schematische Vorschau.'}</p>
        </section>

        <section className="panel ts-preview">
          <h2>Schematische Vorschau</h2>
          <Schematic v={draft} />
          <p className="dim small">Schnelle Vorschau aus der Konfiguration – Lage und Größe angenähert. Pfeile zeigen die eingestellte Luftrichtung (schematisch).</p>
          <h3>Automatisch erkannt</h3>
          <dl className="kv ts-kv">
            <dt>CPU</dt><dd>{st.detected.cpu ?? '–'}</dd>
            <dt>Grafikkarte</dt><dd>{st.detected.gpu ?? '–'}</dd>
            <dt>Mainboard</dt><dd>{st.detected.board || '–'}</dd>
            <dt>RAM-Module</dt><dd>{st.detected.ramModules || '–'}</dd>
            <dt>Lüfter mit Drehzahl</dt><dd>{st.detected.fanSensors.length ? st.detected.fanSensors.map(f => `${f.name} ${num(f.rpm)} U/min`).join(' · ') : '–'}</dd>
            <dt>RGB-Lüfter eingerichtet</dt><dd>{st.detected.rgbFanChannels}</dd>
            <dt>Sensorzuordnungen</dt><dd>{st.detected.sensorAssignments}</dd>
          </dl>
          <p className="dim small">Erkannte Daten werden nicht vom Konfigurator verändert. Sensoren und RGB-Steuerung entstehen nur aus tatsächlich erkannter Hardware.</p>
        </section>
      </div>

      <section className="panel">
        <h2>Lokal mit Blender rendern <span className="ts-opt">optional</span></h2>
        <p className="dim small">Für vollständig eigene Konfigurationen rendert RØK1N den Zwilling auf deinem PC mit Blender (falls installiert) – auf einer NVIDIA-Karte über OptiX. Gerendert wird nur nach Bestätigung, nicht während eines Spiels; bei Fehler oder Abbruch bleibt das bisherige Modell aktiv.</p>
        <div className="ts-blender">
          {!st.blender.searched ? <span className="dim">Noch nicht gesucht.</span>
            : st.blender.found ? <span>Blender {st.blender.version} gefunden: <code>{st.blender.path}</code>{!st.blender.supported && <b className="hot"> – {st.blender.note}</b>}</span>
            : <span className="dim">Blender wurde nicht gefunden. Ohne Blender stehen die vorgerenderten Varianten zur Verfügung.</span>}
          <button className="btn sm" onClick={() => call(api.post<TwinState>('/api/twin/blender', { path: blenderPath || st.blender.configured || null }))}>{st.blender.searched ? 'Erneut suchen' : 'Blender suchen'}</button>
          <input className="ts-path" placeholder="optional: Pfad zu blender.exe" value={blenderPath} onChange={e => setBlenderPath(e.target.value)} aria-label="Pfad zu blender.exe" />
          {!st.blender.scripts && <span className="hot small">Renderskripte fehlen in dieser Installation.</span>}
        </div>
        {job && job.status === 'running' ? (
          <div className="ts-job" role="status">
            <div className="ts-row"><b>Rendern läuft</b><span className="dim small">Schritt {job.stepIndex}/{job.stepCount}: {job.step}{job.device ? ` · ${job.device}` : ''}</span></div>
            <div className="ts-bar"><i style={{ width: `${Math.round(job.progress * 100)}%` }} /></div>
            <div className="ts-row"><span className="num">{Math.round(job.progress * 100)} %</span><span className="dim small">Restdauer ca. {fmtMin(job.etaSeconds)}</span>
              <button className="btn sm danger" onClick={() => call(api.post<TwinState>('/api/twin/render/cancel'))}>Abbrechen</button></div>
          </div>
        ) : (
          <div className="ts-render">
            <label className="chk"><input type="checkbox" checked={opts.explode} onChange={e => setOpts({ ...opts, explode: e.target.checked })} /> Explosionsansicht</label>
            <label className="chk"><input type="checkbox" checked={opts.desk} onChange={e => setOpts({ ...opts, desk: e.target.checked })} /> Gesamtansicht (Monitor, Tastatur, Mauspad)</label>
            <Seg value={opts.quality} onChange={v => setOpts({ ...opts, quality: v })} options={[['standard', 'Standard'], ['high', 'Hoch']]} />
            <span className="dim small">ca. {plan ? Math.round(plan.estimatedMinutesGpu * (opts.explode ? 1 : 0.75)) : '–'} min mit RTX-Grafikkarte · ca. {plan ? Math.round(plan.estimatedMinutesCpu * (opts.explode ? 1 : 0.75)) : '–'} min nur mit CPU</span>
            <button className="btn primary" disabled={!st.blender.found || !st.blender.supported || st.gaming || dirty || !!matching} onClick={() => setConfirm(true)}
              title={dirty ? 'Erst die Konfiguration speichern' : matching ? 'Gibt es bereits als vorgerenderte Variante' : st.gaming ? 'Während eines Spiels wird nicht gerendert' : undefined}>{st.rendered && !dirty ? 'Erneut rendern …' : 'Hochwertig rendern …'}</button>
            {job && job.status !== 'running' && <span className={`small ${job.status === 'done' ? '' : 'hot'}`}>{job.status === 'done' ? 'Letztes Rendering abgeschlossen und aktiviert.' : `Letztes Rendering: ${job.error ?? job.status}`}</span>}
          </div>
        )}
      </section>

      {confirm && plan && (
        <div className="ts-modal" role="dialog" aria-modal="true" aria-label="Rendern bestätigen" onKeyDown={e => { if (e.key === 'Escape') setConfirm(false); }}>
          <div className="panel">
            <h2>Rendering starten?</h2>
            <p>Blender rendert {opts.explode ? 'Cinematic, Innenansicht und Explosion' : 'Cinematic und Innenansicht'}{opts.desk ? ' sowie die Gesamtansicht' : ''} in {opts.quality === 'high' ? 'hoher Qualität' : 'Standardqualität'}. Das belastet die Grafikkarte für ca. {Math.round(plan.estimatedMinutesGpu)} min (nur CPU: ca. {Math.round(plan.estimatedMinutesCpu)} min). Startet ein Spiel, wird abgebrochen.</p>
            <div className="ts-row"><button className="btn primary" onClick={async () => { setConfirm(false); await call(api.post<TwinState>('/api/twin/render', { confirm: true, explode: opts.explode, desk: opts.desk, quality: opts.quality })); }}>Jetzt rendern</button>
              <button className="btn ghost" onClick={() => setConfirm(false)}>Abbrechen</button></div>
          </div>
        </div>
      )}
    </div>
  );

  function setFan(i: number, p: Partial<TwinFan>) { setDraft(d => d && { ...d, fans: d.fans.map((f, j) => j === i ? { ...f, ...p } : f) }); }
}

/** Gehäuseform gewechselt → Lüfterpositionen anpassen (seitlich ↔ vorne) und unzulässige Radiatorlage korrigieren */
function fixup(v: Visual): Visual {
  const pano = v.case.style === 'panorama';
  return { ...v, fans: v.fans.map(f => ({ ...f, pos: pano && f.pos === 'front' ? 'side' : !pano && f.pos === 'side' ? 'front' : f.pos })), cooling: { ...v.cooling, radPos: pano ? 'top' : v.cooling.radPos } };
}
function norm(v: Visual) { return { ...v, case: { ...v.case, color: v.case.color.toLowerCase(), glass: Math.round(v.case.glass * 100) }, fans: v.fans.map(f => ({ pos: f.pos, size: f.size, dir: f.dir, type: f.type ?? null })) }; }

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="ts-field"><span className="ts-lbl">{label}</span><div className="ts-ctl">{children}</div></div>;
}

function VariantCard({ v, active, onUse }: { v: TwinVariant; active: boolean; onUse: () => void }) {
  return (
    <div className={`ts-var ${active ? 'on' : ''}`}>
      {v.pkg.cinematic && <img src={v.pkg.cinematic + 'base.webp'} alt="" loading="lazy" />}
      <div className="ts-var-b"><b>{v.title}</b><span className="dim small">{v.note}</span>
        <div className="ts-row">{active ? <span className="ts-badge">aktiv</span> : <button className="btn sm" onClick={onUse}>Verwenden</button>}{!v.pkg.explode && <span className="dim small">ohne Explosion</span>}</div></div>
    </div>
  );
}

/** Schematische Seitenansicht (von der Glasseite, vorne rechts): Gehäuse, Mainboard, GPU, Kühlung und Lüfter mit Luftrichtung.
 *  Lüfter in der Seitenwand erscheinen als Kreise, Lüfter in Front, Rückwand und Deckel von der Kante. */
export function Schematic({ v }: { v: Visual }) {
  const [Lx, Hh] = { panorama: [448, 488], tower: [460, 490], compact: [400, 430] }[v.case.style];
  const W = 560, H = 560, s = Math.min((W - 80) / Lx, (H - 90) / Hh), ox = (W - Lx * s) / 2, oy = 30;
  const X = (x: number) => ox + x * s, Y = (z: number) => oy + (Hh - z) * s, S = (mm: number) => mm * s;
  const pano = v.case.style === 'panorama', mATX = v.case.style === 'compact';
  const SH = 105, BH = mATX ? 244 : 305, B0 = 22, BT = Hh - 28;                 // Netzteilabdeckung, Mainboard (von hinten)
  const sockX = B0 + 150, sockZ = BT - 75;
  const radN = v.cooling.type === 'aio' ? (v.cooling.radiator === 360 ? 3 : 2) : 0, radF = v.cooling.radiator === 280 ? 140 : 120;
  const radLen = radN * (radF + 5) + 30, radTop = radN > 0 && (pano || v.cooling.radPos === 'top'), radFront = radN > 0 && !radTop;
  const intake = v.fans.filter(f => f.pos === 'side' || f.pos === 'front').slice(0, 3);
  const rear = v.fans.filter(f => f.pos === 'rear').slice(0, 1);
  const top = radTop ? Array.from({ length: radN }, (_, k) => ({ size: radF, dir: v.fans.filter(f => f.pos === 'top')[k]?.dir ?? 'out' as const })) : v.fans.filter(f => f.pos === 'top').slice(0, 3);
  const col = v.case.color; const light = parseInt(col.slice(1, 3), 16) + parseInt(col.slice(3, 5), 16) + parseInt(col.slice(5, 7), 16) > 380;
  const arrow = (x: number, y: number, dx: number, dy: number, dir: 'in' | 'out', k: string) => {
    const L = 30; return <path key={k} d={`M${x - dx * L / 2} ${y - dy * L / 2} L${x + dx * L / 2} ${y + dy * L / 2}`} className={`sch-air ${dir}`} markerEnd={`url(#arr-${dir})`} />;
  };
  /** Lüfter von der Kante: Rechteck (25 mm tief) und Pfeil; n = Einwärtsrichtung (Bildschirm) */
  const edge = (cx: number, cz: number, size: number, vertical: boolean, n: [number, number], dir: 'in' | 'out', k: string) => {
    const w = vertical ? 25 : size, h = vertical ? size : 25; const sx = X(cx) - S(w) / 2, sy = Y(cz) - S(h) / 2; const d = dir === 'in' ? 1 : -1;
    return <g key={k}><rect x={sx} y={sy} width={S(w)} height={S(h)} rx={3} className="sch-fan" />{arrow(X(cx) + n[0] * S(30), Y(cz) + n[1] * S(30), n[0] * d, n[1] * d, dir, k + 'a')}</g>;
  };
  const SFX = Lx - 92;                                                               // Seitenlüfter vor dem Mainboard (Panorama)
  return (
    <svg className="schematic" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Schematische Vorschau der Konfiguration">
      <defs>{(['in', 'out'] as const).map(d => <marker key={d} id={`arr-${d}`} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L10 5 L0 10 z" className={`sch-head ${d}`} /></marker>)}</defs>
      <rect x={X(0)} y={Y(Hh)} width={S(Lx)} height={S(Hh)} rx={8} className="sch-case" style={{ fill: col, fillOpacity: light ? 0.22 : 0.55, stroke: light ? '#d5d9de' : '#3d434c' }} />
      <rect x={X(6)} y={Y(Hh - 6)} width={S(Lx - 12)} height={S(Hh - 12)} rx={5} className="sch-glass" style={{ fillOpacity: 0.04 + v.case.glass * 0.25 }} />
      {!pano && <rect x={X(Lx - 10)} y={Y(Hh - 8)} width={S(8)} height={S(Hh - 16)} className="sch-mesh" />}
      <rect x={X(4)} y={Y(SH)} width={S(Lx - 8)} height={S(SH - 4)} className="sch-shroud" />
      <rect x={X(B0)} y={Y(BT)} width={S(244)} height={S(BH)} rx={2} className="sch-board" />
      {Array.from({ length: v.ram.count }).map((_, i) => <rect key={i} x={X(B0 + 205 + (v.ram.count === 4 ? i : i * 2 + 1) * 8.5)} y={Y(BT - 12)} width={S(5)} height={S(133)} className="sch-ram" />)}
      {v.gpu.mount === 'horizontal'
        ? <rect x={X(B0 - 8)} y={Y(BT - 152)} width={S(267)} height={S(52)} rx={4} className="sch-gpu" />
        : <rect x={X(B0 + 40)} y={Y(SH + 20 + 112)} width={S(267)} height={S(112)} rx={4} className="sch-gpu" />}
      {v.cooling.type === 'aio'
        ? <circle cx={X(sockX)} cy={Y(sockZ)} r={S(34)} className="sch-pump" />
        : <><rect x={X(sockX - 26)} y={Y(sockZ + 80)} width={S(52)} height={S(158)} rx={3} className="sch-cooler" />{edge(sockX + 40, sockZ, 120, true, [-1, 0], 'in', 'cool')}</>}
      {radTop && <rect x={X(Lx - 30 - radLen)} y={Y(Hh - 14 - 25 - 4)} width={S(radLen)} height={S(27)} rx={3} className="sch-rad" />}
      {radFront && <rect x={X(Lx - 14 - 25 - 4 - 27)} y={Y(Hh - 40)} width={S(27)} height={S(radLen)} rx={3} className="sch-rad" />}
      {intake.map((f, k) => pano
        ? <g key={'i' + k}><circle cx={X(SFX)} cy={Y(BT - 55 - k * (f.size + 10))} r={S(f.size / 2 - 2)} className="sch-fan" /><circle cx={X(SFX)} cy={Y(BT - 55 - k * (f.size + 10))} r={S(f.size * 0.16)} className="sch-hub" />
            {arrow(X(SFX - f.size / 2 - 22), Y(BT - 55 - k * (f.size + 10)), f.dir === 'in' ? -1 : 1, 0, f.dir, 'ia' + k)}</g>
        : edge(Lx - 14 - 12.5, (radFront ? Hh - 40 - 15 : Hh - 50) - f.size / 2 - k * (f.size + 8), f.size, true, [-1, 0], f.dir, 'i' + k))}
      {rear.map((f, k) => edge(14 + 12.5, Hh - 105, f.size, true, [1, 0], f.dir, 'r' + k))}
      {top.map((f, k) => edge(radTop ? Lx - 30 - radLen + 15 + (k + 0.5) * (radF + 5) : Lx - 70 - f.size / 2 - k * (f.size + 8), Hh - 14 - 12.5, f.size, false, [0, 1], f.dir, 't' + k))}
      <text x={X(Lx)} y={Y(Hh) - 10} textAnchor="end" className="sch-lbl">vorne</text>
      <text x={X(0)} y={Y(Hh) - 10} className="sch-lbl">hinten</text>
      <g className="sch-legend" transform={`translate(${X(0)}, ${Y(0) + 22})`}><path d="M0 0 L22 0" className="sch-air in" markerEnd="url(#arr-in)" /><text x="30" y="4" className="sch-lbl">Ansaugen</text>
        <path d="M110 0 L132 0" className="sch-air out" markerEnd="url(#arr-out)" /><text x="140" y="4" className="sch-lbl">Abluft</text></g>
    </svg>
  );
}
