import { NOCACHE } from './photoGL';
import { useEffect, useMemo, useState } from 'react';
import { ambient, type AmbientState, type Device } from '../../lib/ambient';
import { matchTwin, useTwinState, zoneColors, zoneLeds, type TwinComponent } from '../../lib/twin';
import { ColorPicker } from './ui';
import { DevicePhoto } from './DevicePhoto';
import { PreviewLightSlider } from './KeyboardPhoto';
import { TwinPhoto, fanName } from './TwinPhoto';
import { ExplodeTwin } from './ExplodeTwin';
import { navigate } from '../../lib/router';
import { useTwinPkg, hasExplode, useVariants, useManFans } from '../../lib/twinActive';
import { fanSlots, segmentColors } from '../../lib/twin';
import { PART_CODES, partLimit, CASE_PLATFORM } from '../TwinVision';
import { useTwinParts, TempGauge, TempSpark } from '../Thermal';
import { has, num } from '../../lib/format';

/* Produktansichten der Zonen-Geräte im Studio: Mauspad und Monitor. Modell und Asset-Paket kommen aus dem digitalen Zwilling. */

function useModel(kind: string, name: string | undefined): { own?: TwinComponent; model?: TwinComponent; problem?: string } {
  const { reg, error } = useTwinState();
  if (error) return { problem: `Hardware-Modelle konnten nicht geladen werden (${error}).` };
  const own = reg && name ? matchTwin(reg, name, kind) : undefined;
  const model = own?.views ? own : reg?.components.find(c => c.kind === kind && c.status === 'ready');
  return { own: own?.views ? own : undefined, model, problem: reg && !model?.views ? `Für ${kind === 'Mousemat' ? 'Mauspads' : kind === 'Monitor' ? 'Monitore' : 'dieses Gerät'} ist noch kein Modell vorhanden.` : undefined };
}
function ViewSeg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div className="as-seg as-stage-kbv" role="group" aria-label={label}>{options.map(([k, l]) => <button key={k} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>;
}
function lsView<T extends string>(key: string, def: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { try { return (localStorage.getItem(key) as T) || def; } catch { return def; } });
  return [v, (n: T) => { setV(n); try { localStorage.setItem(key, n); } catch { /* egal */ } }];
}

export function MatView({ d, onAll, toggle, selected, onZone }: { st?: AmbientState; d: Device; onAll?: () => void; toggle?: React.ReactNode; selected?: number | null; onZone?: (z: number | null) => void }) {
  const { own, model, problem } = useModel('Mousemat', d.name);
  const [view, setView] = lsView<'cinematic' | 'editor'>('rok1n.matview', 'cinematic');
  if (!model?.views) return <div className="as-stage">{toggle}<div className="as-photo-load">{problem ?? 'Modell wird geladen …'}</div>{onAll && <button className="as-btn sm as-stage-back" onClick={onAll}>Alle Geräte</button>}</div>;
  const note = own ? `${own.vendor} ${own.model}` : `Ersatzmodell ${model.vendor} ${model.model} – für „${d.name}“ gibt es noch kein eigenes Modell`;
  return (
    <div className="as-stage">
      <DevicePhoto pkg={`./${model.views[view]}`} label={`Produktansicht ${d.name} mit den aktuellen Zonenfarben`} selected={selected} onZone={onZone}
        colors={zones => zoneColors(d, ambient.frame?.colors[d.id], zones)} />
      {toggle}
      <ViewSeg label="Perspektive des Mauspads" value={view} options={[['cinematic', 'Cinematic'], ['editor', 'Draufsicht']]} onChange={setView} />
      {onAll && <button className="as-btn sm as-stage-back" onClick={onAll}>Alle Geräte</button>}
      <div className="as-stage-pv"><PreviewLightSlider /></div>
      <div className={`as-photo-model${own ? '' : ' warn'}`}>{note}</div>
    </div>
  );
}

export type ScreenMode = 'command' | 'telemetry' | 'core' | 'thermal' | 'dark' | 'off';
const SCREEN_MODES: [ScreenMode, string][] = [['command', 'Command Center'], ['telemetry', 'Gaming-Telemetrie'], ['core', 'System-Core'], ['thermal', 'Thermal Vision'], ['dark', 'Dunkel'], ['off', 'Aus']];

export function MonitorView({ st, name, onAll, toggle }: { st: AmbientState; name: string; onAll?: () => void; toggle?: React.ReactNode }) {
  const { own, model, problem } = useModel('Monitor', name);
  const [view, setView] = lsView<'cinematic' | 'back'>('rok1n.monview', 'cinematic');
  const [mode, setMode] = lsView<ScreenMode>('rok1n.monscreen', 'command');
  const [rear, setRear] = useState(false);
  const canvas = useMemo(() => { const c = document.createElement('canvas'); c.width = 2048; c.height = 576; return c; }, []);
  const [ver, setVer] = useState(0);
  const stRef = useMemo(() => ({ st }), []); stRef.st = st;
  useEffect(() => { const draw = () => { drawScreen(canvas, stRef.st, mode); setVer(v => v + 1); }; draw(); const t = setInterval(draw, 1000); return () => clearInterval(t); }, [canvas, mode, stRef]);
  if (!model?.views) return <div className="as-stage">{toggle}<div className="as-photo-load">{problem ?? 'Modell wird geladen …'}</div>{onAll && <button className="as-btn sm as-stage-back" onClick={onAll}>Alle Geräte</button>}</div>;
  const note = own ? `${own.vendor} ${own.model} · Beleuchtung nicht steuerbar` : `Ersatzmodell ${model.vendor} ${model.model} – Beleuchtung nicht steuerbar`;
  return (
    <div className="as-stage">
      <DevicePhoto pkg={`./${model.views[view]}`} label={`Produktansicht ${name}`} screen={mode === 'off' ? null : { canvas, version: ver, gain: mode === 'dark' ? 0.6 : 1.1 }}
        colors={zones => zones.map(z => z.key === 'rear' && rear ? [205, 225, 255] : null)} />
      {toggle}
      <ViewSeg label="Perspektive des Monitors" value={view} options={[['cinematic', 'Vorderseite'], ['back', 'Rückseite']]} onChange={setView} />
      {onAll && <button className="as-btn sm as-stage-back" onClick={onAll}>Alle Geräte</button>}
      <div className="as-stage-pv as-row" style={{ gap: 14 }}>
        <PreviewLightSlider />
        <label className="as-pvlight">Bildschirm
          <select className="as-input sm" value={mode} onChange={e => setMode(e.target.value as ScreenMode)} aria-label="Inhalt des virtuellen Bildschirms">{SCREEN_MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        <label className="as-pvlight" title="Nur Darstellung: Die rückseitige Beleuchtung des G9 lässt sich von RØK1N nicht steuern."><input type="checkbox" checked={rear} onChange={e => setRear(e.target.checked)} />Rückleuchte zeigen (nur Darstellung)</label>
      </div>
      <div className="as-photo-model warn top">{note}</div>
    </div>
  );
}

/** Inhalt des virtuellen Bildschirms – nur echte Messwerte, „–“ wenn keiner vorliegt. */
export function drawScreen(c: HTMLCanvasElement, st: AmbientState, mode: ScreenMode) {
  const x = c.getContext('2d')!; const W = c.width, H = c.height;
  const acc = getComputedStyle(document.documentElement).getPropertyValue('--a1').trim() || '#00e5ff';
  const m = (k: string) => st.metrics.find(q => q.key === k); const val = (k: string) => m(k)?.value ?? null;
  const fmt = (k: string) => { const q = m(k); const v = q?.value; return v == null ? '–' : `${Math.round(v)}${q?.unit === '°C' ? '°' : q?.unit === '%' ? '%' : q?.unit ? ' ' + q.unit : ''}`; };
  const frac = (k: string) => { const q = m(k); if (!q || q.value == null) return null; return Math.max(0, Math.min(1, (q.value - q.min) / ((q.max - q.min) || 1))); };
  x.fillStyle = '#020306'; x.fillRect(0, 0, W, H);
  if (mode === 'dark') { const g = x.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H * 0.4, W * 0.6); g.addColorStop(0, '#0b1018'); g.addColorStop(1, '#020306'); x.fillStyle = g; x.fillRect(0, 0, W, H); return; }
  x.textAlign = 'left'; x.fillStyle = acc; x.fillRect(48, 40, 70, 4); x.font = "600 26px 'Chakra Petch', sans-serif"; x.fillStyle = '#ffffff70';
  x.fillText(mode === 'command' ? 'RØK1N // COMMAND CENTER' : mode === 'telemetry' ? 'RØK1N // GAMING TELEMETRY' : mode === 'core' ? 'RØK1N // SYSTEM CORE' : 'RØK1N // THERMAL VISION', 132, 50);
  if (mode === 'command' || mode === 'core') {
    const tiles: [string, string][] = mode === 'command' ? [['cpu.temp', 'CPU'], ['gpu.temp', 'GPU'], ['cpu.load', 'CPU-Last'], ['gpu.load', 'GPU-Last'], ['ram.load', 'RAM'], ['health', 'Health']] : [['cpu.load', 'CPU'], ['gpu.load', 'GPU'], ['ram.load', 'RAM']];
    const tw = (W - 96) / tiles.length;
    tiles.forEach(([k, l], i) => {
      const x0 = 48 + i * tw + 10, ww = tw - 20, y0 = 90, hh = H - 140; const cx = x0 + ww / 2, cy = y0 + hh * 0.45, R = Math.min(ww, hh) * (mode === 'core' ? 0.36 : 0.3);
      x.fillStyle = '#ffffff07'; x.beginPath(); x.roundRect(x0, y0, ww, hh, 18); x.fill();
      x.lineCap = 'round'; x.lineWidth = mode === 'core' ? 20 : 13; x.strokeStyle = '#ffffff12'; x.beginPath(); x.arc(cx, cy, R, Math.PI * 0.75, Math.PI * 2.25); x.stroke();
      const t = frac(k); if (t != null) { x.strokeStyle = acc; x.beginPath(); x.arc(cx, cy, R, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * t)); x.stroke(); }
      x.textAlign = 'center'; x.fillStyle = '#eef3f7'; x.font = `600 ${mode === 'core' ? 64 : 44}px 'Chakra Petch', sans-serif`; x.fillText(fmt(k), cx, cy + 16);
      x.fillStyle = '#ffffff80'; x.font = "500 28px 'Saira Semi Condensed', sans-serif"; x.fillText(l, cx, y0 + hh - 26);
    });
  } else if (mode === 'telemetry') {
    const rows: [string, string][] = [['fps', 'FPS'], ['cpu.temp', 'CPU °C'], ['gpu.temp', 'GPU °C'], ['gpu.load', 'GPU-Last'], ['cpu.load', 'CPU-Last'], ['gpu.power', 'GPU-Leistung']];
    rows.forEach(([k, l], i) => { const cx = 48 + (i % 3) * ((W - 96) / 3), cy = 120 + Math.floor(i / 3) * 210;
      x.textAlign = 'left'; x.fillStyle = '#ffffff70'; x.font = "500 30px 'Saira Semi Condensed', sans-serif"; x.fillText(l, cx + 20, cy + 20);
      x.fillStyle = val(k) == null ? '#ffffff40' : '#eef3f7'; x.font = "700 110px 'Chakra Petch', sans-serif"; x.fillText(fmt(k).replace('°', ''), cx + 16, cy + 140); });
  } else if (mode === 'thermal') {
    const rows: [string, string][] = [['cpu.temp', 'CPU'], ['gpu.temp', 'GPU'], ['board.temp', 'Mainboard'], ['ssd.temp', 'SSD']];
    rows.forEach(([k, l], i) => { const y0 = 110 + i * 105; const t = frac(k);
      x.textAlign = 'left'; x.fillStyle = '#ffffff90'; x.font = "500 34px 'Saira Semi Condensed', sans-serif"; x.fillText(l, 60, y0 + 46);
      x.fillStyle = '#ffffff10'; x.beginPath(); x.roundRect(300, y0 + 16, W - 600, 40, 20); x.fill();
      if (t != null) { const g = x.createLinearGradient(300, 0, W - 300, 0); g.addColorStop(0, '#1e6bff'); g.addColorStop(0.5, '#ffd23f'); g.addColorStop(1, '#ff2e4c'); x.fillStyle = g; x.beginPath(); x.roundRect(300, y0 + 16, Math.max(40, (W - 600) * t), 40, 20); x.fill(); }
      x.textAlign = 'right'; x.fillStyle = '#eef3f7'; x.font = "600 46px 'Chakra Petch', sans-serif"; x.fillText(fmt(k), W - 60, y0 + 52); });
  }
}

/** Detailansicht Mauspad: Zone im Modell anklicken, Farbe wählen, auf die echten LEDs der Zone legen (Ebene „Einzelne LEDs“). */
export function MatZoneEditor({ d, paint, onPaint }: { d: Device; paint: Record<string, string>; onPaint: (p: Record<string, string>) => void }) {
  const { own, model } = useModel('Mousemat', d.name);
  const [view, setView] = useState<'cinematic' | 'editor'>('editor');
  const [zone, setZone] = useState<number | null>(null);
  const [color, setColor] = useState('#00E5FF');
  const [man, setMan] = useState<{ zones: { key: string; label: string; match?: string[]; side?: 'left' | 'right' | null }[] } | null>(null);
  const pkg = model?.views ? `./${model.views[view]}` : null;
  useEffect(() => { if (!pkg) return; let a = true; fetch(`${pkg}manifest.json`, NOCACHE).then(r => r.json()).then(m => a && setMan(m), () => { /* ohne Manifest keine Zonen */ }); return () => { a = false; }; }, [pkg]);
  if (!pkg) return null;
  const z = zone != null ? man?.zones[zone] : undefined; const leds = z ? zoneLeds(d, z) : [];
  const apply = (c: string | null) => { const n = { ...paint }; for (const i of leds) { if (c) n[i] = c.toUpperCase(); else delete n[i]; } onPaint(n); };
  return (
    <div className="as-matzone">
      <div className="as-matzone-view">
        <DevicePhoto pkg={pkg} label={`Zonen von ${d.name}`} selected={zone} onZone={setZone} colors={zones => zoneColors(d, ambient.frame?.colors[d.id], zones)} />
        <ViewSeg label="Perspektive" value={view} options={[['editor', 'Draufsicht'], ['cinematic', 'Cinematic']]} onChange={setView} />
        <div className={`as-photo-model${own ? '' : ' warn'}`}>{own ? `${own.vendor} ${own.model}` : 'Ersatzmodell – Zonen nach Lage zugeordnet'}</div>
      </div>
      <div className="as-matzone-side">
        <div className="as-row" style={{ gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Zone wählen">
          {man?.zones.map((q, i) => { const n = zoneLeds(d, q).length; return <button key={q.key} className="as-pill" aria-pressed={zone === i} disabled={!n} title={n ? `${n} LED${n === 1 ? '' : 's'}` : 'Dieses Gerät hat keine LEDs in dieser Zone'} onClick={() => setZone(i)}>{q.label}{n ? '' : ' (keine LED)'}</button>; })}
        </div>
        {z ? <>
          <div className="mut sm">Zone <b>{z.label}</b> · {leds.length} LED{leds.length === 1 ? '' : 's'} – im Bild anklicken oder oben wählen.</div>
          <ColorPicker value={color} onChange={setColor} />
          <div className="as-row" style={{ gap: 8 }}>
            <button className="as-btn pri" disabled={!leds.length} onClick={() => apply(color)}>Farbe auf Zone {z.label}</button>
            <button className="as-btn ghost" disabled={!leds.some(i => paint[i])} onClick={() => apply(null)}>Farbe entfernen</button>
          </div>
        </> : <div className="mut sm">Klicke im Modell auf den Leuchtrand oder das Emblem, um eine Zone zu wählen.</div>}
      </div>
    </div>
  );
}

/** Gesamtansicht „Cinematic Desk 2.0“: alle Modelle in einer Komposition, Klick öffnet die Detailansicht des Geräts. */
export function DeskView({ st, onSelect, toggle }: { st: AmbientState; onSelect: (id: string) => void; toggle?: React.ReactNode }) {
  const canvas = useMemo(() => { const c = document.createElement('canvas'); c.width = 2048; c.height = 576; return c; }, []);
  const [ver, setVer] = useState(0); const stRef = useMemo(() => ({ st }), []); stRef.st = st;
  const showDash = st.settings.monitorDashboard !== false;
  useEffect(() => { if (!showDash) return; const draw = () => { drawScreen(canvas, stRef.st, 'command'); setVer(v => v + 1); }; draw(); const t = setInterval(draw, 1000); return () => clearInterval(t); }, [canvas, stRef, showDash]);
  const pick = (code: number | null) => {
    const s = stRef.st;
    if (code === 1) { const d = s.devices.find(x => x.type === 'Keyboard'); if (d) return onSelect(d.id); }
    if (code === 2) { const d = s.devices.find(x => x.type === 'Mousemat'); if (d) return onSelect(d.id); }
    if (code === 3) return onSelect('@case');
    if (code === 4) return onSelect('#monitor');
    onSelect('all');
  };
  const deskPkg = useTwinPkg('desk');
  return (
    <div className="as-stage">
      {!deskPkg.own && <div className="as-photo-model info top">Gesamtansicht zeigt dein Standardgehäuse – die aktive Variante enthält keine Gesamtansicht</div>}
      <TwinPhoto st={st} pkg={deskPkg.pkg} label="Gesamtansicht deines Arbeitsplatzes mit den echten LED-Farben" onPick={pick} zoomKey="desk" platform={{ rx: 0.54, ry: 0.16, dy: 0.3, t: 0.012 }} screen={showDash ? { canvas, version: ver, gain: 1.0 } : null} />
      {toggle}
      <div className="as-stage-pv"><PreviewLightSlider /></div>
    </div>
  );
}

/** Gehäuse mit Innenleben: Lüfterringe je Segment in der echten LED-Farbe, Lichtschein im Gehäuse je Lüfter.
 *  Lüfter und Bauteile sind anklickbar (Inspector mit LED-Zuordnung bzw. Temperatur und Verlauf), die Kamera fährt weich auf die Auswahl. */
export function CaseView({ st, onAll, toggle, onSelect }: { st: AmbientState; onAll?: () => void; toggle?: React.ReactNode; onSelect?: (id: string) => void }) {
  const [view0, setView] = lsView<'cinematic' | 'editor' | 'explode'>('rok1n.caseview', 'cinematic');
  const variants = useVariants(); const { pkg, active } = useTwinPkg(view0);
  const canExplode = hasExplode(active, variants);
  const view = view0 === 'explode' && !canExplode ? 'cinematic' : view0;
  const [open, setOpenS] = useState(() => { try { return localStorage.getItem('rok1n.case.open') === '1'; } catch { return false; } });
  const setOpen = (v: boolean) => { setOpenS(v); try { localStorage.setItem('rok1n.case.open', v ? '1' : '0'); } catch { /* egal */ } };
  const [pick, setPick] = useState<{ fan?: number; part?: number } | null>(null);
  const configured = st.settings.fanChannels.length > 0;
  return (
    <div className="as-stage">
      <TwinView explode={view === 'explode'} st={st} pkg={pkg} label="Produktansicht des PC-Gehäuses mit den echten Lüfterfarben" zoomKey={`case-${view}`}
        platform={view === 'explode' ? undefined : CASE_PLATFORM[view]} open={view !== 'explode' && open} selFan={pick?.fan ?? null}
        onFan={f => setPick(f == null ? null : { fan: f })} onPart={c => setPick(c && PART_CODES[c] ? { part: c } : null)}
        focus={pick?.fan != null ? { key: `fan${pick.fan}`, fan: pick.fan } : pick?.part != null ? { key: `p${pick.part}`, part: pick.part } : null}
        vision={pick?.part != null ? { tint: false, rgb: true, parts: {}, selected: pick.part } : null} />
      {toggle}
      <ViewSeg label="Perspektive des Gehäuses" value={view} options={[['cinematic', 'Cinematic'], ['editor', 'Innenansicht'], ...(canExplode ? [['explode', 'Explosion'] as ['explode', string]] : [])]} onChange={v => { setPick(null); setView(v); }} />
      {onAll && <button className="as-btn sm as-stage-back" onClick={onAll}>Alle Geräte</button>}
      <div className="as-stage-pv"><PreviewLightSlider />
        <label className="as-chk" title="Glas-Seitenwand animiert abnehmen – nur Darstellung"><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} disabled={view === 'explode'} /> Seitenwand offen</label>
        <button className="as-btn sm ghost" onClick={() => navigate('/twin')} title="Gehäuseform, Lüfter und Kühlung des Zwillings festlegen">Modell anpassen</button></div>
      <div className="as-photo-model warn top">{configured ? 'Lüfter nach deiner Lüfter-Einrichtung' : 'Lüfter noch nicht eingerichtet – Zuordnung der Reihe nach'} · Leuchtleisten in Lüfterfarbe · GPU-Leuchtelement mit fester Beleuchtung (nicht steuerbar) · Pumpendisplay nicht angesteuert</div>
      {pick && <CaseInspector st={st} pick={pick} onClose={() => setPick(null)} onSelect={onSelect} onFan={f => setPick({ fan: f })} />}
    </div>
  );
}

/** Zwilling oder Explosionsansicht (gleiche Eigenschaften, Explosion mit Ebenen-Übergang) */
function TwinView({ explode, ...p }: { explode: boolean } & React.ComponentProps<typeof TwinPhoto>) {
  return explode ? <ExplodeTwin {...p} /> : <TwinPhoto {...p} />;
}

/** Inspector im Gehäuse: Lüfter (LED-Gerät, Segmentfarben live) oder Bauteil (Temperatur, Grenze, Verlauf). */
function CaseInspector({ st, pick, onClose, onSelect, onFan }: { st: AmbientState; pick: { fan?: number; part?: number }; onClose: () => void; onSelect?: (id: string) => void; onFan?: (f: number) => void }) {
  const { scene } = useTwinParts(); const manFans = useManFans(useTwinPkg('cinematic').pkg);
  const [, tick] = useState(0); useEffect(() => { if (pick.fan == null) return; const t = setInterval(() => tick(v => v + 1), 250); return () => clearInterval(t); }, [pick.fan]);
  if (pick.fan != null) {
    const slot = fanSlots(st, manFans)[pick.fan]; const fr = slot ? ambient.frame?.colors?.[slot.dev.id] : undefined;
    const seg = slot ? segmentColors(slot, fr, 24) : null;
    return (
      <div className="as-cinsp" role="dialog" aria-label={fanName(pick.fan, manFans)}>
        <div className="as-cinsp-h"><b>{fanName(pick.fan, manFans)}</b><button className="as-btn sm ghost" onClick={onClose} aria-label="Inspector schließen">×</button></div>
        {slot ? <>
          <div className="as-cinsp-ring" aria-hidden="true">{(seg ?? []).map((c, i) => <i key={i} style={{ background: `rgb(${c.join(',')})`, transform: `rotate(${i * 15}deg) translateY(-30px)` }} />)}</div>
          <dl className="as-cinsp-kv">
            <div><dt>LED-Gerät</dt><dd>{st.devices.find(d => d.id === slot.dev.id)?.name ?? slot.dev.id}</dd></div>
            <div><dt>LEDs</dt><dd className="num">{slot.leds.length}</dd></div>
            <div><dt>Rolle</dt><dd>{(manFans?.[String(pick.fan)]?.dir ?? (pick.fan < 3 ? 'in' : 'out')) === 'in' ? 'Ansaugen' : 'Abluft'}</dd></div>
            {(() => { const all = fanSlots(st, manFans); const grp = all.map((x, i) => x && x.dev.id === slot.dev.id ? i : -1).filter(i => i >= 0 && i !== pick.fan);
              return grp.length ? <div><dt>Gleiche Gruppe</dt><dd>{grp.map(i => <button key={i} className="as-link" onClick={() => onFan?.(i)}>{fanName(i, manFans)}</button>)}</dd></div> : null; })()}
          </dl>
          {onSelect && <button className="as-btn sm" onClick={() => onSelect(slot.dev.id)}>Beleuchtung bearbeiten</button>}
        </> : <p className="mut sm">Diesem Lüfter ist keine steuerbare LED-Zone zugeordnet. Er bleibt in der Darstellung unbeleuchtet.</p>}
        <p className="mut sm">Drehzahlen zeigt Thermal Vision. Hier wird nur die Beleuchtung dargestellt.</p>
      </div>
    );
  }
  const id = pick.part != null ? PART_CODES[pick.part] : undefined; const p = scene.parts.find(x => x.id === id);
  if (!p) return (
    <div className="as-cinsp" role="dialog" aria-label="Bauteil"><div className="as-cinsp-h"><b>Bauteil</b><button className="as-btn sm ghost" onClick={onClose} aria-label="Inspector schließen">×</button></div>
      <p className="mut sm">Dieses Bauteil wurde in deinem System nicht erkannt.</p></div>);
  const lim = partLimit(p);
  return (
    <div className="as-cinsp" role="dialog" aria-label={p.label}>
      <div className="as-cinsp-h"><b>{p.label}</b><button className="as-btn sm ghost" onClick={onClose} aria-label="Inspector schließen">×</button></div>
      <div className="as-cinsp-inst">
        <TempGauge value={p.measured ? p.temp : undefined} limit={lim?.limit} label={lim ? `Grenze ${lim.limit} °C` : 'Temperatur'} size={100} />
        <dl className="as-cinsp-kv">
          <div><dt>Temperatur</dt><dd className="num">{p.measured && has(p.temp) ? `${num(p.temp, 1)} °C` : p.flag ? 'unbestätigt – nicht angezeigt' : 'kein Sensor'}</dd></div>
          {lim && <div><dt>Grenze</dt><dd>{lim.src}</dd></div>}
          {has(p.load) && <div><dt>Auslastung</dt><dd className="num">{num(p.load)} %</dd></div>}
        </dl>
      </div>
      {p.measured ? <TempSpark id={p.id} limit={lim?.limit} /> : <p className="mut sm">Für dieses Bauteil gibt es keinen Messwert – es wird keine Temperatur geschätzt.</p>}
    </div>
  );
}
