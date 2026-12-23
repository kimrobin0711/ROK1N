import { stripLayout } from '../../lib/strips';
import { useEffect, useRef, useState } from 'react';
import { ambient, keyLabel, type AmbientState, type Device, type Placement } from '../../lib/ambient';
import { api } from '../../lib/api';
import { effectsLevel, setupCanvas, useFrame } from '../../lib/anim';
import { I } from './icons';
import { perimeterPos, rr } from './ui';
import { KeyboardPhoto, PreviewLightSlider, type KbView } from './KeyboardPhoto';
import { CaseView, DeskView, MatView, MonitorView } from './DeviceViews';

/*
 * Bühne des Ambient Studio: der Arbeitsplatz als 2.5D-Produktansicht.
 * Zwei statische Ebenen (Tisch, Gehäuse, Gerätekörper bzw. Tastenkappen) werden nur neu gezeichnet, wenn sich Größe,
 * Zoom, Anordnung oder Darstellung ändern. Pro Bild kommen nur die Lichtebenen dazu – ausschließlich die LED-Farben,
 * die die Licht-Engine berechnet und an die Geräte schickt. Monitor und Gehäuse-Innenleben haben keine eigene Beleuchtung.
 */

type Pt = [number, number];
type Rgb3 = [number, number, number];
type Hit = { id: string; poly: Pt[]; box: { x0: number; y0: number; x1: number; y1: number } };
type ViewKind = 'angled' | 'top';
interface View { kind: ViewKind; back: number; depth: number; k: (y: number) => number; proj: (x: number, y: number) => Pt; unproj: (sx: number, sy: number) => Pt }

const VIEWS: Record<ViewKind, View> = {
  angled: {
    kind: 'angled', back: 74, depth: 0.7, k: y => 0.8 + 0.2 * (y / 110),
    proj: (x, y) => { const k = 0.8 + 0.2 * (y / 110); return [135 + (x - 130) * k, 74 + y * 0.7]; },
    unproj: (sx, sy) => { const y = (sy - 74) / 0.7; const k = 0.8 + 0.2 * (y / 110); return [130 + (sx - 135) / k, y]; },
  },
  top: {
    kind: 'top', back: 30, depth: 1, k: () => 1,
    proj: (x, y) => [x + 5, 30 + y],
    unproj: (sx, sy) => [sx - 5, sy - 30],
  },
};
/** Midi-Tower (Seitenansicht ca. 45 × 47 cm) rechts hinten auf dem Tisch – in Bühnen-Einheiten. */
function caseRect(V: View) { const by = V.kind === 'angled' ? 22 : 30; const k = V.k(by); const [x, y] = V.proj(200, by); return { x, y: y - 47 * k * (V.kind === 'angled' ? 1 : 0.95), w: 45 * k, h: 47 * k * (V.kind === 'angled' ? 1 : 0.95) }; }
const SURFACES: Record<string, { name: string; base: string; kind: 'wood' | 'stone' | 'plain'; tint: string[] }> = {
  graphite: { name: 'Graphit', base: '#1c2026', kind: 'plain', tint: ['#232830', '#14171b'] },
  walnut: { name: 'Nussbaum', base: '#2b1b12', kind: 'wood', tint: ['#3a2417', '#20140d'] },
  oak: { name: 'Eiche', base: '#5b4632', kind: 'wood', tint: ['#6e573f', '#4a3827'] },
  white: { name: 'Weiß', base: '#cfd3d7', kind: 'plain', tint: ['#dde0e3', '#bfc4c9'] },
  concrete: { name: 'Beton', base: '#3a3d41', kind: 'stone', tint: ['#45484c', '#2f3236'] },
};
const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3, 4];

/* ---------- Texturen (einmal erzeugt) ---------- */
const texCache = new Map<string, HTMLCanvasElement>();
function rand(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function surfaceTexture(id: string) {
  const key = 'desk:' + id; const hit = texCache.get(key); if (hit) return hit;
  const sf = SURFACES[id] ?? SURFACES.graphite; const N = 512;
  const c = document.createElement('canvas'); c.width = N; c.height = N; const x = c.getContext('2d')!; const r = rand(7);
  x.fillStyle = sf.base; x.fillRect(0, 0, N, N);
  if (sf.kind === 'wood') {
    for (let i = 0; i < 220; i++) {
      const y0 = r() * N; const amp = 2 + r() * 6; const ph = r() * 6.28; x.strokeStyle = r() > 0.5 ? sf.tint[0] : sf.tint[1]; x.globalAlpha = 0.25 + r() * 0.45; x.lineWidth = 0.6 + r() * 2.2;
      x.beginPath(); for (let xx = 0; xx <= N; xx += 8) { const yy = y0 + Math.sin(xx / 70 + ph) * amp + Math.sin(xx / 17 + ph * 2) * 0.8; if (xx) x.lineTo(xx, yy); else x.moveTo(xx, yy); } x.stroke();
    }
  } else {
    const img = x.getImageData(0, 0, N, N); const d = img.data; const amp = sf.kind === 'stone' ? 26 : id === 'white' ? 10 : 8;
    for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * amp; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    x.putImageData(img, 0, 0);
    if (sf.kind === 'stone') for (let i = 0; i < 60; i++) { const gx = r() * N, gy = r() * N, R = 20 + r() * 70; const g = x.createRadialGradient(gx, gy, 0, gx, gy, R); g.addColorStop(0, r() > 0.5 ? '#ffffff0c' : '#0000001a'); g.addColorStop(1, '#0000'); x.fillStyle = g; x.fillRect(gx - R, gy - R, R * 2, R * 2); }
  }
  x.globalAlpha = 1; texCache.set(key, c); return c;
}
function weaveTexture() {
  const hit = texCache.get('weave'); if (hit) return hit;
  const N = 96; const c = document.createElement('canvas'); c.width = N; c.height = N; const x = c.getContext('2d')!; const r = rand(3);
  x.fillStyle = '#0c0d10'; x.fillRect(0, 0, N, N);
  for (let i = 0; i < N; i += 2) { x.fillStyle = i % 4 ? '#ffffff05' : '#00000030'; x.fillRect(0, i, N, 1); x.fillRect(i, 0, 1, N); }
  const img = x.getImageData(0, 0, N, N); for (let i = 0; i < img.data.length; i += 4) { const n = (r() - 0.5) * 6; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; } x.putImageData(img, 0, 0);
  texCache.set('weave', c); return c;
}

/* ---------- Geometrie-Helfer ---------- */
const lum = (c: Rgb3) => Math.max(c[0], c[1], c[2]) / 255;
const avgCol = (cs: Rgb3[]): Rgb3 => { if (!cs.length) return [0, 0, 0]; let a = 0, b = 0, c = 0; for (const x of cs) { a += x[0]; b += x[1]; c += x[2]; } return [a / cs.length | 0, b / cs.length | 0, c / cs.length | 0]; };
function boxOf(q: Pt[]) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of q) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; } return { x0, y0, x1, y1 }; }
function poly(ctx: CanvasRenderingContext2D, pts: Pt[]) { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }
function inPoly(px: number, py: number, q: Pt[]) { let ins = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) { const [xi, yi] = q[i], [xj, yj] = q[j]; if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) ins = !ins; } return ins; }
/** Abbildung lokaler Gerätekoordinaten (cm ab linker oberer Ecke) auf den Bildschirm – mit Drehung. */
function mapper(p: Placement, P: (x: number, y: number) => Pt) {
  const a = (p.rot ?? 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), cx = p.x + p.w / 2, cy = p.y + p.h / 2;
  return (lx: number, ly: number): Pt => { const dx = lx - p.w / 2, dy = ly - p.h / 2; return P(cx + dx * c - dy * s, cy + dx * s + dy * c); };
}
function roundRectPts(M: (x: number, y: number) => Pt, x: number, y: number, w: number, h: number, r: number, seg = 4): Pt[] {
  const pts: Pt[] = []; r = Math.max(0, Math.min(r, w / 2, h / 2));
  const corner = (cx: number, cy: number, a0: number) => { for (let k = 0; k <= seg; k++) { const a = a0 + (k / seg) * Math.PI / 2; pts.push(M(cx + Math.cos(a) * r, cy + Math.sin(a) * r)); } };
  corner(x + w - r, y + r, -Math.PI / 2); corner(x + w - r, y + h - r, 0); corner(x + r, y + h - r, Math.PI / 2); corner(x + r, y + r, Math.PI);
  return pts;
}
const shift = (q: Pt[], dx: number, dy: number): Pt[] => q.map(([x, y]) => [x + dx, y + dy]);
const rgb = (c: Rgb3, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** Weicher Rand eines Mauspads: Farbe zwischen den benachbarten echten LEDs entlang des Umfangs überblenden. */
function perimeterBlend(d: Device) {
  const pts = d.leds.map((l, i) => ({ i, q: perimeterPos(l[3], l[4]) })).sort((a, b) => a.q - b.q);
  return (q: number): [number, number, number] => { // [ledA, ledB, t]
    if (pts.length === 1) return [pts[0].i, pts[0].i, 0];
    let j = pts.findIndex(p => p.q > q); if (j < 0) j = 0;
    const a = pts[(j - 1 + pts.length) % pts.length], b = pts[j];
    const span = ((b.q - a.q) + 1) % 1 || 1; const t = (((q - a.q) + 1) % 1) / span;
    return [a.i, b.i, t * t * (3 - 2 * t)];
  };
}

interface KeyGeo { i: number; label: string; top: Pt[]; cx: number; cy: number; hpx: number; ang: number }
interface Scene {
  key: string; l0: HTMLCanvasElement; l1: HTMLCanvasElement; hits: Hit[];
  keys: Map<string, KeyGeo[]>; mats: Map<string, { ring: Pt[]; blend: ReturnType<typeof perimeterBlend>; clip: Pt[] }>;
  fans: { d: Device; leds: number[]; cx: number; cy: number; R: number; ring: (number | null)[]; ledsPerFan: number }[];
  dots: { d: Device; i: number; x: number; y: number; r: number }[]; strips: { d: Device; leds: number[]; x0: number; x1: number; y: number }[];
  glass: { x: number; y: number; w: number; h: number } | null; screen: { pts: Pt[]; x0: number; x1: number; y0: number; y1: number } | null;
  glowPts: { d: Device; i: number; x: number; y: number; r: number; a: number }[]; halo: { d: Device; i: number; x: number; y: number; ox: number; oy: number }[]; monOuter: Pt[] | null; outlines: Map<string, Pt[]>; labels: { x: number; y: number; t: string; id: string }[];
  f: number;
}

export function Stage(props: { st: AmbientState; target: string; onSelect: (id: string) => void; qwertz?: boolean; compact?: boolean }) {
  const photo = (props.st.settings.stageView ?? 'photo') === 'photo' && !props.compact;
  const toggle = (
    <div className="as-seg as-stage-mode" role="group" aria-label="Darstellung">
      <button aria-pressed={photo} title="Fotorealistische Ansicht deines Arbeitsplatzes mit den echten LED-Farben" onClick={() => void ambient.post('/api/ambient/settings', { stageView: 'photo' })}>Foto</button>
      <button aria-pressed={!photo} title="Geräte anordnen, drehen und Layouts speichern" onClick={() => void ambient.post('/api/ambient/settings', { stageView: 'angled' })}>Anordnen</button>
    </div>
  );
  const kbSel = props.st.devices.find(d => d.id === props.target)?.type === 'Keyboard';
  const [kv, setKv] = useState<KbView>(() => { try { return (localStorage.getItem('rok1n.kbview') as KbView) || 'cinematic'; } catch { return 'cinematic'; } });
  if (photo && kbSel) return (
    <div className="as-stage"><KeyboardPhoto st={props.st} view={kv} />{toggle}
      <div className="as-seg as-stage-kbv" role="group" aria-label="Perspektive der Tastatur">
        {([['cinematic', 'Cinematic'], ['editor', 'Draufsicht']] as const).map(([k, l]) => <button key={k} aria-pressed={kv === k} onClick={() => { setKv(k); try { localStorage.setItem('rok1n.kbview', k); } catch { /* egal */ } }}>{l}</button>)}
      </div>
      <button className="as-btn sm as-stage-back" onClick={() => props.onSelect('all')}>Alle Geräte</button>
      <div className="as-stage-pv"><PreviewLightSlider /></div></div>);
  const selDev = props.st.devices.find(d => d.id === props.target);
  if (photo && selDev?.type === 'Mousemat') return <MatView st={props.st} d={selDev} toggle={toggle} onAll={() => props.onSelect('all')} />;
  if (photo && props.target === '#monitor') return <MonitorView st={props.st} name={props.st.displays?.[0]?.name || 'Monitor'} toggle={toggle} onAll={() => props.onSelect('all')} />;
  if (photo && (props.target === '@case' || selDev?.inCase)) return <CaseView st={props.st} toggle={toggle} onAll={() => props.onSelect('all')} onSelect={props.onSelect} />;
  if (photo) return <DeskView st={props.st} onSelect={props.onSelect} toggle={toggle} />;
  return <EditStage {...props} toggle={props.compact ? null : toggle} />;
}

function EditStage({ st, target, onSelect, qwertz = true, compact, toggle }: { st: AmbientState; target: string; onSelect: (id: string) => void; qwertz?: boolean; compact?: boolean; toggle: React.ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [arrange, setArrange] = useState(false);
  const [menu, setMenu] = useState<null | 'view' | 'layouts'>(null);
  const [full, setFull] = useState(false);
  const [zoomPct, setZoomPct] = useState(100);
  const [layoutName, setLayoutName] = useState('');
  const [msg, setMsg] = useState<string>();
  const undo = useRef<Record<string, Placement>[]>([]); const redo = useRef<Record<string, Placement>[]>([]);
  const [, bump] = useState(0);
  const s = st.settings;
  const view = VIEWS[s.stageView === 'top' ? 'top' : 'angled'];
  const surface = SURFACES[s.deskSurface ?? 'graphite'] ? s.deskSurface ?? 'graphite' : 'graphite';
  const labels = s.stageLabels !== false && !compact;
  const dash = s.monitorDashboard !== false;
  const v = useRef({ z: 1, px: 0, py: 0, f: 1, ox: 0, oy: 0, hover: null as string | null, scene: null as Scene | null, acc: '#00e5ff', accT: 0,
    drag: null as null | { id: string; inCase: boolean; dx: number; dy: number; x: number; y: number; moved: boolean; before: Record<string, Placement> },
    pan: null as null | { sx: number; sy: number; px: number; py: number; moved: boolean } });

  useEffect(() => { const fs = () => setFull(document.fullscreenElement === wrap.current); document.addEventListener('fullscreenchange', fs); return () => document.removeEventListener('fullscreenchange', fs); }, []);

  const layoutNow = (): Record<string, Placement> => Object.fromEntries(st.devices.map(d => [d.id, { ...d.placement }]));
  const applyLayout = async (lay: Record<string, Placement>) => { ambient.set({ ...st, devices: st.devices.map(d => lay[d.id] ? { ...d, placement: lay[d.id] } : d) }); ambient.set(await api.post<AmbientState>('/api/ambient/layout', { layout: lay })); };
  const change = (id: string, patch: Partial<Placement>) => {
    const d = st.devices.find(x => x.id === id); if (!d) return;
    undo.current = [...undo.current.slice(-49), layoutNow()]; redo.current = []; bump(n => n + 1);
    const p = { ...d.placement, ...patch };
    ambient.set({ ...st, devices: st.devices.map(x => x.id === id ? { ...x, placement: p } : x) });
    void ambient.post('/api/ambient/device', { id, x: p.x, y: p.y, w: p.w, h: p.h, rot: p.rot ?? 0 });
  };
  const doUndo = () => { const l = undo.current.pop(); if (!l) return; redo.current.push(layoutNow()); bump(n => n + 1); void applyLayout(l); };
  const doRedo = () => { const l = redo.current.pop(); if (!l) return; undo.current.push(layoutNow()); bump(n => n + 1); void applyLayout(l); };
  const setS = (patch: Record<string, unknown>) => void ambient.post('/api/ambient/settings', patch);

  useFrame(() => {
    const cv = ref.current; if (!cv || !cv.clientWidth) return;
    const fx = effectsLevel();
    const { ctx, w, h, dpr } = setupCanvas(cv, fx === 2 ? 2 : 1.5);
    const S = v.current;
    if (performance.now() - S.accT > 1000) { S.accT = performance.now(); S.acc = getComputedStyle(cv).getPropertyValue('--acc').trim() || '#00e5ff'; }
    const frame = ambient.frame;
    const col = (d: Device, i: number): Rgb3 => { const c = frame?.colors[d.id]; return c && c.length >= i * 3 + 3 ? [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]] : [0, 0, 0]; };
    const devs = st.devices.map(d => ({ d, p: S.drag?.id === d.id ? { ...d.placement, x: S.drag.x, y: S.drag.y } : d.placement }));

    /* --- Einpassen: Monitor, Gehäuse und alle Tischgeräte --- */
    const V = view;
    const disp = st.displays?.[0]; const aspect = disp && disp.height ? disp.width / disp.height : 32 / 9;
    const desk = devs.filter(x => !x.d.inCase);
    const deskBox = desk.length ? boxOf(desk.flatMap(({ p }) => [[p.x, p.y], [p.x + p.w, p.y + p.h]] as Pt[])) : { x0: 50, y0: 50, x1: 150, y1: 100 };
    const monCx = (deskBox.x0 + deskBox.x1) / 2;
    // 49″ 32:9: rund 115 cm breit, Bild 34 cm hoch; schmalere Monitore nach Seitenverhältnis
    const monW = Math.min(118, Math.max(55, 34 * aspect)), monH = monW / aspect;
    const hasCase = devs.some(x => x.d.inCase);
    const pre: Pt[] = [];
    if (V.kind === 'angled') { const k = V.k(6); const [mx] = V.proj(monCx, 6); pre.push([mx - monW * k / 2, V.back + 6 * V.depth - (12 + monH) * k - (compact ? 0 : 9)], [mx + monW * k / 2, V.back + 6 * V.depth]); }
    else pre.push(V.proj(monCx - monW / 2, compact ? -8 : -16), V.proj(monCx + monW / 2, 4));
    if (hasCase) { const C = caseRect(V); pre.push([C.x - 2, C.y - 2], [C.x + C.w + 2, C.y + C.h + (labels ? 7 : 3)]); }
    for (const { p } of desk) { const M = mapper(p, V.proj); for (const q of [M(0, 0), M(p.w, 0), M(p.w, p.h), M(0, p.h)]) pre.push([q[0], q[1] + (labels ? 6 : 2)], [q[0], q[1] - 2]); }
    const bb = boxOf(pre); const pad = compact ? 20 : 48;
    const fit = Math.min((w - pad) / (bb.x1 - bb.x0), (h - pad) / (bb.y1 - bb.y0));
    S.f = fit * S.z; S.ox = (w - (bb.x1 - bb.x0) * S.f) / 2 - bb.x0 * S.f + S.px; S.oy = (h - (bb.y1 - bb.y0) * S.f) / 2 - bb.y0 * S.f + S.py;
    const f = S.f; const X = (u: number) => S.ox + u * f, Y = (u: number) => S.oy + u * f;
    const P = (x: number, y: number): Pt => { const [a, b] = V.proj(x, y); return [X(a), Y(b)]; };

    /* --- statische Ebenen nur bei Änderungen neu aufbauen --- */
    const skey = [w, h, dpr, f.toFixed(4), S.ox.toFixed(1), S.oy.toFixed(1), V.kind, surface, labels, qwertz, compact, aspect.toFixed(3), disp?.name,
      devs.map(({ d, p }) => `${d.id}:${p.x},${p.y},${p.w},${p.h},${p.rot ?? 0},${p.enabled},${d.leds.length}`).join('|'), JSON.stringify(s.fanChannels), JSON.stringify(s.strips ?? [])].join(';');
    if (S.scene?.key !== skey) S.scene = buildScene(skey, { w, h, dpr, f, X, Y, P, V, devs, st, surface, labels, qwertz, compact: !!compact, monCx, monW, monH });
    const sc = S.scene;

    /* --- Bild zusammensetzen --- */
    ctx.drawImage(sc.l0, 0, 0, w, h);
    // LED-Streifen hinter dem Monitor: Schein an der Wand rund um das Panel (das Panel selbst bleibt dunkel)
    if (sc.halo.length) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      if (sc.monOuter) { ctx.beginPath(); ctx.rect(0, 0, w, h); sc.monOuter.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.clip('evenodd'); }
      const R = Math.max(10, 7 * f);
      for (const g of sc.halo) {
        const c = col(g.d, g.i); if (c[0] + c[1] + c[2] < 18) continue; const cx = g.x + g.ox * R * 0.55, cy = g.y + g.oy * R * 0.55;
        const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, R); gr.addColorStop(0, rgb(c, 0.2)); gr.addColorStop(0.45, rgb(c, 0.07)); gr.addColorStop(1, rgb(c, 0));
        ctx.fillStyle = gr; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      }
      ctx.lineCap = 'round';
      for (const g of sc.halo) { const c = col(g.d, g.i); if (c[0] + c[1] + c[2] < 18) continue; ctx.fillStyle = rgb(c, 0.75); ctx.beginPath(); ctx.arc(g.x + g.ox * 1.2, g.y + g.oy * 1.2, Math.max(0.8, 0.35 * f), 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    // Lichtschein der Geräte auf Tisch und Mauspad (Reflexion)
    if (fx > 0) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (const g of sc.glowPts) {
        const c = col(g.d, g.i); if (c[0] + c[1] + c[2] < 24) continue;
        const gr = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, g.r); gr.addColorStop(0, rgb(c, g.a)); gr.addColorStop(1, rgb(c, 0));
        ctx.fillStyle = gr; ctx.fillRect(g.x - g.r, g.y - g.r, g.r * 2, g.r * 2);
      }
      ctx.restore();
    }
    // Mauspad-Rand: weiche Übergänge zwischen den echten Zonen
    for (const [id, m] of sc.mats) {
      const d = st.devices.find(x => x.id === id); if (!d) continue; const N = m.ring.length - 1;
      const cAt = (k: number): Rgb3 => { const [a, b, t] = m.blend(k / N); const ca = col(d, a), cb = col(d, b); return [ca[0] + (cb[0] - ca[0]) * t | 0, ca[1] + (cb[1] - ca[1]) * t | 0, ca[2] + (cb[2] - ca[2]) * t | 0]; };
      ctx.lineCap = 'round';
      for (let pass = fx === 2 ? 0 : 1; pass < 2; pass++) {
        ctx.lineWidth = pass === 0 ? Math.max(5, 2.4 * f) : Math.max(1.4, 0.55 * f);
        for (let k = 0; k < N; k++) { const c = cAt(k + 0.5); ctx.strokeStyle = rgb(c, pass === 0 ? 0.22 : 0.95); ctx.beginPath(); ctx.moveTo(...m.ring[k]); ctx.lineTo(...m.ring[k + 1]); ctx.stroke(); }
      }
      if (fx > 0) { // Licht fällt weich auf die Oberfläche
        ctx.save(); poly(ctx, m.clip); ctx.clip(); ctx.globalCompositeOperation = 'lighter';
        for (let k = 0; k < N; k += 6) { const c = cAt(k + 3); if (lum(c) < 0.05) continue; const [x, y] = m.ring[k + 3] ?? m.ring[k]; const R = 10 * f; const gr = ctx.createRadialGradient(x, y, 0, x, y, R); gr.addColorStop(0, rgb(c, 0.12)); gr.addColorStop(1, rgb(c, 0)); ctx.fillStyle = gr; ctx.fillRect(x - R, y - R, R * 2, R * 2); }
        ctx.restore();
      }
    }
    // Tastatur: Licht zwischen den Kappen (unter Ebene 1)
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const [id, keys] of sc.keys) {
      const d = st.devices.find(x => x.id === id); if (!d) continue;
      for (const k of keys) { const c = col(d, k.i); if (lum(c) < 0.04) continue; const R = k.hpx * 0.95; const gr = ctx.createRadialGradient(k.cx, k.cy, 0, k.cx, k.cy, R); gr.addColorStop(0, rgb(c, 0.55)); gr.addColorStop(1, rgb(c, 0)); ctx.fillStyle = gr; ctx.fillRect(k.cx - R, k.cy - R, R * 2, R * 2); }
    }
    ctx.restore();
    ctx.drawImage(sc.l1, 0, 0, w, h);
    // beleuchtete Beschriftungen
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [id, keys] of sc.keys) {
      const d = st.devices.find(x => x.id === id); if (!d) continue;
      for (const k of keys) {
        const c = col(d, k.i); const L = lum(c);
        if (k.hpx >= 7 && k.label) {
          ctx.save(); ctx.translate(k.cx, k.cy - k.hpx * 0.05); if (k.ang) ctx.rotate(k.ang);
          ctx.font = `600 ${Math.max(5, k.hpx * (k.label.length > 3 ? 0.3 : 0.46))}px 'Saira Semi Condensed', sans-serif`;
          ctx.fillStyle = L > 0.04 ? `rgb(${Math.min(255, c[0] + 60)},${Math.min(255, c[1] + 60)},${Math.min(255, c[2] + 60)})` : '#59616b';
          if (L > 0.2 && fx === 2) { ctx.shadowColor = rgb(c, 0.9); ctx.shadowBlur = k.hpx * 0.35; }
          ctx.fillText(k.label, 0, 0); ctx.restore();
        } else if (L > 0.04) { poly(ctx, k.top); ctx.fillStyle = rgb(c, 0.18 + 0.5 * L); ctx.fill(); }
      }
    }
    ctx.textBaseline = 'alphabetic';
    // Gehäuse: Lüfterringe, Leisten, Einzel-LEDs und Lichtschein im Inneren
    if (sc.glass) {
      const G = sc.glass; ctx.save(); rr(ctx, G.x, G.y, G.w, G.h, 1.4 * f); ctx.clip();
      if (fx > 0) {
        ctx.globalCompositeOperation = 'lighter';
        for (const fn of sc.fans) { const a = avgCol(fn.leds.map(i => col(fn.d, i))); if (lum(a) < 0.03) continue; const gr = ctx.createRadialGradient(fn.cx, fn.cy, fn.R * 0.3, fn.cx, fn.cy, fn.R * 3.2); gr.addColorStop(0, rgb(a, 0.2)); gr.addColorStop(1, rgb(a, 0)); ctx.fillStyle = gr; ctx.fillRect(fn.cx - fn.R * 3.2, fn.cy - fn.R * 3.2, fn.R * 6.4, fn.R * 6.4); }
        ctx.globalCompositeOperation = 'source-over';
      }
      for (const fn of sc.fans) {
        const n = fn.leds.length; ctx.lineWidth = Math.max(1.5, fn.R * 0.15); ctx.lineCap = 'butt';
        fn.leds.forEach((i, k) => {
          const ring = fn.ring[k]; if (ring == null) return; const c = col(fn.d, i); const seg = Math.PI * 2 / Math.max(6, fn.ledsPerFan, n);
          const a0 = ring * Math.PI * 2 - Math.PI / 2; ctx.strokeStyle = lum(c) > 0.02 ? rgb(c) : '#1a1e24';
          ctx.beginPath(); ctx.arc(fn.cx, fn.cy, fn.R * 0.86, a0 - seg * 0.52, a0 + seg * 0.52); ctx.stroke();
          if (fx === 2 && lum(c) > 0.15) { ctx.strokeStyle = rgb(c, 0.25); ctx.lineWidth = fn.R * 0.38; ctx.beginPath(); ctx.arc(fn.cx, fn.cy, fn.R * 0.86, a0 - seg * 0.52, a0 + seg * 0.52); ctx.stroke(); ctx.lineWidth = Math.max(1.5, fn.R * 0.15); }
        });
      }
      for (const sp of sc.strips) { const n = sp.leds.length; sp.leds.forEach((i, k) => { const c = col(sp.d, i); ctx.fillStyle = lum(c) > 0.02 ? rgb(c) : '#20252b'; ctx.beginPath(); ctx.arc(sp.x0 + (sp.x1 - sp.x0) * (k / Math.max(1, n - 1)), sp.y, Math.max(0.9, 0.42 * f), 0, Math.PI * 2); ctx.fill(); }); }
      for (const dt of sc.dots) { const c = col(dt.d, dt.i); ctx.fillStyle = lum(c) > 0.02 ? rgb(c) : '#20252b'; ctx.beginPath(); ctx.arc(dt.x, dt.y, dt.r, 0, Math.PI * 2); ctx.fill(); }
      // Glas: Spiegelung und Kante über allem
      const gl = ctx.createLinearGradient(G.x, G.y, G.x + G.w * 0.7, G.y + G.h); gl.addColorStop(0, '#ffffff12'); gl.addColorStop(0.32, '#ffffff03'); gl.addColorStop(0.33, '#ffffff00'); gl.addColorStop(0.62, '#ffffff00'); gl.addColorStop(0.63, '#ffffff06'); gl.addColorStop(0.75, '#ffffff00');
      ctx.fillStyle = gl; ctx.fillRect(G.x, G.y, G.w, G.h); ctx.restore();
      ctx.strokeStyle = '#ffffff1c'; ctx.lineWidth = 1; rr(ctx, G.x, G.y, G.w, G.h, 1.4 * f); ctx.stroke();
    }
    // Monitor: Miniatur des RØK1N-Dashboards mit echten Messwerten
    if (sc.screen && dash && !compact) drawDashboard(ctx, sc.screen, st, S.acc, f);
    // Auswahl, Hover und Beschriftungen
    for (const [id, q] of sc.outlines) {
      const d = st.devices.find(x => x.id === id); const isSel = d ? (target === d.id || (target === '@desk' && !d.inCase) || (target === '@case' && d.inCase)) : false;
      if (!isSel && S.hover !== id) continue;
      ctx.save(); poly(ctx, q); ctx.strokeStyle = isSel ? S.acc : '#ffffff50'; ctx.lineWidth = isSel ? 2 : 1; if (isSel && fx > 0) { ctx.shadowColor = S.acc; ctx.shadowBlur = 12; } ctx.stroke(); ctx.restore();
    }
    if (labels) {
      ctx.font = `500 ${Math.max(11, Math.min(14, 2.3 * f))}px 'Saira Semi Condensed', sans-serif`; ctx.textAlign = 'center';
      const fs = Math.max(11, Math.min(14, 2.3 * f));
      for (const l of sc.labels) {
        const on = target === l.id || S.hover === l.id; const tw = ctx.measureText(l.t).width + 16;
        ctx.fillStyle = on ? '#0b0d10f0' : '#0b0d10b8'; rr(ctx, l.x - tw / 2, l.y - fs * 1.05, tw, fs * 1.55, fs * 0.78); ctx.fill();
        ctx.fillStyle = on ? '#eef3f7' : '#9aa5b0'; ctx.fillText(l.t, l.x, l.y);
      }
    }
    if (!st.devices.length) { ctx.font = "15px 'Saira Semi Condensed', sans-serif"; ctx.fillStyle = '#8a95a0'; ctx.textAlign = 'center'; ctx.fillText('Noch keine RGB-Geräte gefunden – über das Zahnrad OpenRGB verbinden oder die Simulation einschalten.', w / 2, h * 0.6); }
  });

  /* ---------- Bedienung ---------- */
  const at = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; };
  const pick = (sx: number, sy: number) => {
    const hs = v.current.scene?.hits ?? []; const inside = hs.filter(hh => inPoly(sx, sy, hh.poly));
    const area = (hh: Hit) => (hh.box.x1 - hh.box.x0) * (hh.box.y1 - hh.box.y0);
    return inside.sort((a, b) => area(a) - area(b))[0]?.id ?? null;
  };
  const toUnits = (sx: number, sy: number): Pt => [(sx - v.current.ox) / v.current.f, (sy - v.current.oy) / v.current.f];
  const setZoom = (nz: number, cx?: number, cy?: number) => {
    const S = v.current; const cv = ref.current; if (!cv) return; nz = Math.max(1, Math.min(4, nz));
    const px = cx ?? cv.clientWidth / 2, py = cy ?? cv.clientHeight / 2; const kk = nz / S.z;
    S.px = (S.px - (px - cv.clientWidth / 2)) * kk + (px - cv.clientWidth / 2); S.py = (S.py - (py - cv.clientHeight / 2)) * kk + (py - cv.clientHeight / 2); S.z = nz;
    if (nz === 1) { S.px = 0; S.py = 0; } setZoomPct(Math.round(nz * 100));
  };
  const step = (dir: 1 | -1) => { const z = v.current.z; const nx = dir > 0 ? ZOOMS.find(q => q > z + 0.01) ?? 4 : [...ZOOMS].reverse().find(q => q < z - 0.01) ?? 1; setZoom(nx); };
  const selDev = st.devices.find(d => d.id === target && !d.inCase);
  const toggleFull = () => { const el = wrap.current; if (!el) return; if (document.fullscreenElement) void document.exitFullscreen(); else void el.requestFullscreen?.().catch(() => setMsg('Vollbild wird hier nicht unterstützt')); };
  const layouts = s.deskLayouts ?? [];
  const deskLayout = async (action: 'save' | 'apply' | 'delete', name: string) => {
    try { if (action === 'apply') { undo.current = [...undo.current.slice(-49), layoutNow()]; redo.current = []; } ambient.set(await api.post<AmbientState>('/api/ambient/desklayouts', { action, name })); setMsg(action === 'save' ? `Layout „${name}“ gespeichert` : action === 'apply' ? `Layout „${name}“ übernommen` : undefined); if (action === 'save') setLayoutName(''); }
    catch (x) { setMsg(x instanceof Error ? x.message : 'Fehler'); }
  };

  return (
    <div className={`as-stage${full ? ' full' : ''}`} ref={wrap}>
      <canvas ref={ref} role="img" tabIndex={0} aria-label="Arbeitsplatz-Vorschau mit den aktuell berechneten LED-Farben"
        onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); } }}
        onWheel={e => { const r = e.currentTarget.getBoundingClientRect(); setZoom(v.current.z * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX - r.left, e.clientY - r.top); }}
        onDoubleClick={() => { if (full) toggleFull(); }}
        onPointerDown={e => {
          const { sx, sy } = at(e); const id = pick(sx, sy); const d = st.devices.find(x => x.id === id);
          e.currentTarget.setPointerCapture(e.pointerId);
          if (arrange && d && !d.inCase) {
            const [ux, uy] = toUnits(sx, sy); const [x, y] = view.unproj(ux, uy);
            v.current.drag = { id: d.id, inCase: false, dx: x - d.placement.x, dy: y - d.placement.y, x: d.placement.x, y: d.placement.y, moved: false, before: layoutNow() };
          } else v.current.pan = { sx, sy, px: v.current.px, py: v.current.py, moved: false };
        }}
        onPointerMove={e => {
          const { sx, sy } = at(e); const S = v.current;
          if (S.drag) {
            const [ux, uy] = toUnits(sx, sy); const [x, y] = view.unproj(ux, uy);
            const nx = Math.round((x - S.drag.dx) * 2) / 2, ny = Math.round((y - S.drag.dy) * 2) / 2;
            if (Math.abs(nx - S.drag.x) + Math.abs(ny - S.drag.y) > 0.4) S.drag.moved = true;
            S.drag.x = Math.max(-20, Math.min(250, nx)); S.drag.y = Math.max(-10, Math.min(105, ny)); e.currentTarget.style.cursor = 'grabbing'; return;
          }
          if (S.pan) { const dx = sx - S.pan.sx, dy = sy - S.pan.sy; if (Math.abs(dx) + Math.abs(dy) > 4) S.pan.moved = true; if (S.pan.moved && S.z > 1) { S.px = S.pan.px + dx; S.py = S.pan.py + dy; } return; }
          const id = pick(sx, sy); S.hover = id; const d = st.devices.find(x => x.id === id);
          e.currentTarget.style.cursor = id ? (arrange && d && !d.inCase ? 'grab' : 'pointer') : S.z > 1 ? 'move' : 'default';
        }}
        onPointerUp={e => {
          const S = v.current; const { sx, sy } = at(e);
          if (S.drag) {
            const g = S.drag; S.drag = null;
            if (g.moved) { undo.current = [...undo.current.slice(-49), g.before]; redo.current = []; bump(n => n + 1); ambient.set({ ...st, devices: st.devices.map(d => d.id === g.id ? { ...d, placement: { ...d.placement, x: g.x, y: g.y } } : d) }); void ambient.post('/api/ambient/device', { id: g.id, x: g.x, y: g.y }); }
            onSelect(g.id); return;
          }
          const pan = S.pan; S.pan = null;
          if (pan && !pan.moved) {
            const id = pick(sx, sy);
            if (!id) onSelect('all');
            else if (id === '#case') { const ic = st.devices.filter(d => d.inCase); onSelect(ic.length === 1 ? ic[0].id : '@case'); }
            else if (id !== '#monitor') onSelect(id);
          }
        }}
        onPointerLeave={() => { v.current.hover = null; }} />
      {!full && toggle}
      {full && <div className="as-stage-exit"><button className="as-btn sm" onClick={toggleFull}><I.close />Vollbild beenden (Esc)</button></div>}
      {!compact && !full && (
        <>
          <div className="as-stage-hint">
            {arrange && !selDev && <span className="as-chip">Gerät anklicken oder ziehen – Effekte laufen räumlich über den Tisch</span>}
            {msg && <span className="as-chip" role="status" onClick={() => setMsg(undefined)}>{msg}</span>}
          </div>
          {arrange && selDev && (
            <div className="as-stage-edit" role="group" aria-label={`${selDev.name} anordnen`}>
              <b title={selDev.name}>{selDev.name}</b>
              <button className="as-icon sm" title="15° nach links drehen" aria-label="15° nach links drehen" onClick={() => change(selDev.id, { rot: Math.max(-180, (selDev.placement.rot ?? 0) - 15) })}><I.rotL /></button>
              <input type="range" min={-45} max={45} step={1} value={Math.max(-45, Math.min(45, selDev.placement.rot ?? 0))} aria-label="Drehung" title="Drehung"
                onChange={e => { const r = +e.target.value; ambient.set({ ...st, devices: st.devices.map(x => x.id === selDev.id ? { ...x, placement: { ...x.placement, rot: r } } : x) }); }}
                onPointerUp={e => change(selDev.id, { rot: +(e.target as HTMLInputElement).value })} onKeyUp={e => change(selDev.id, { rot: +(e.target as HTMLInputElement).value })} />
              <span className="num">{Math.round(selDev.placement.rot ?? 0)}°</span>
              <button className="as-icon sm" title="15° nach rechts drehen" aria-label="15° nach rechts drehen" onClick={() => change(selDev.id, { rot: Math.min(180, (selDev.placement.rot ?? 0) + 15) })}><I.rotR /></button>
              <span className="sep" />
              <button className="as-icon sm" title="Kleiner (−5 %)" aria-label="Kleiner" onClick={() => { const p = selDev.placement; const nw = Math.max(2, p.w * 0.95), nh = Math.max(1, p.h * 0.95); change(selDev.id, { w: +nw.toFixed(1), h: +nh.toFixed(1), x: +(p.x + (p.w - nw) / 2).toFixed(1), y: +(p.y + (p.h - nh) / 2).toFixed(1) }); }}><I.shrink /></button>
              <span className="num" title="Größe auf dem Tisch">{selDev.placement.w.toFixed(0)} × {selDev.placement.h.toFixed(0)} cm</span>
              <button className="as-icon sm" title="Größer (+5 %)" aria-label="Größer" onClick={() => { const p = selDev.placement; const nw = Math.min(200, p.w * 1.05), nh = Math.min(120, p.h * 1.05); change(selDev.id, { w: +nw.toFixed(1), h: +nh.toFixed(1), x: +(p.x - (nw - p.w) / 2).toFixed(1), y: +(p.y - (nh - p.h) / 2).toFixed(1) }); }}><I.grow /></button>
              <button className="as-btn sm ghost" disabled={!(selDev.placement.rot ?? 0)} onClick={() => change(selDev.id, { rot: 0 })}>Gerade</button>
            </div>
          )}
        </>
      )}
      {!full && (
        <div className="as-stage-tools">
          <button className="as-icon sm" title="Verkleinern" aria-label="Verkleinern" onClick={() => step(-1)}><I.zoomOut /></button>
          {!compact && <button className="as-zoom num" title="Zoom zurücksetzen" aria-label={`Zoom ${zoomPct} %, zurücksetzen`} onClick={() => setZoom(1)}>{zoomPct} %</button>}
          <button className="as-icon sm" title="Vergrößern" aria-label="Vergrößern" onClick={() => step(1)}><I.zoomIn /></button>
          <button className="as-icon sm" title="Einpassen und zentrieren" aria-label="Einpassen und zentrieren" onClick={() => setZoom(1)}><I.fit /></button>
          {!compact && <>
            <span className="sep" />
            <button className="as-icon sm" aria-pressed={arrange} title="Geräte anordnen (verschieben, drehen, Größe)" aria-label="Geräte anordnen" onClick={() => setArrange(!arrange)}><I.move /></button>
            <button className="as-icon sm" disabled={!undo.current.length} title="Anordnung rückgängig (Strg+Z)" aria-label="Anordnung rückgängig" onClick={doUndo}><I.undo /></button>
            <button className="as-icon sm" disabled={!redo.current.length} title="Anordnung wiederholen (Strg+Y)" aria-label="Anordnung wiederholen" onClick={doRedo}><I.redo /></button>
            <span className="sep" />
            <button className="as-icon sm" aria-expanded={menu === 'layouts'} title="Schreibtischlayouts" aria-label="Schreibtischlayouts" onClick={() => setMenu(menu === 'layouts' ? null : 'layouts')}><I.bookmark /></button>
            <button className="as-icon sm" aria-expanded={menu === 'view'} title="Ansicht: Perspektive, Tischplatte, Beschriftungen" aria-label="Ansicht" onClick={() => setMenu(menu === 'view' ? null : 'view')}><I.view /></button>
            <button className="as-icon sm" title="Vollbild-Vorschau ohne Bedienelemente" aria-label="Vollbild-Vorschau" onClick={toggleFull}><I.expand /></button>
          </>}
        </div>
      )}
      {menu === 'view' && !full && (
        <div className="as-stage-pop" role="dialog" aria-label="Ansicht">
          <div className="as-sw-lbl">Perspektive</div>
          <div className="as-seg">{([['angled', 'Schräg'], ['top', 'Draufsicht']] as const).map(([k, l]) => <button key={k} aria-pressed={view.kind === k} onClick={() => setS({ stageView: k })}>{l}</button>)}</div>
          <div className="as-sw-lbl">Tischplatte</div>
          <div className="as-surfaces">{Object.entries(SURFACES).map(([k, sf]) => <button key={k} className="as-surface" aria-pressed={surface === k} title={sf.name} aria-label={`Tischplatte ${sf.name}`} onClick={() => setS({ deskSurface: k })}><i style={{ background: `linear-gradient(135deg, ${sf.tint[0]}, ${sf.base} 55%, ${sf.tint[1]})` }} /><span>{sf.name}</span></button>)}</div>
          <label className="as-check"><input type="checkbox" checked={labels} onChange={e => setS({ stageLabels: e.target.checked })} />Gerätenamen zeigen</label>
          <label className="as-check"><input type="checkbox" checked={dash} onChange={e => setS({ monitorDashboard: e.target.checked })} />Dashboard-Miniatur im Monitor (echte Messwerte)</label>
        </div>
      )}
      {menu === 'layouts' && !full && (
        <div className="as-stage-pop" role="dialog" aria-label="Schreibtischlayouts">
          <div className="as-sw-lbl">Gespeicherte Layouts</div>
          {layouts.length === 0 && <p className="fnt xs">Noch keins – die aktuelle Anordnung unten unter einem Namen sichern.</p>}
          {layouts.map(l => <div key={l.name} className="as-layout-row"><span>{l.name}</span><button className="as-btn sm" onClick={() => void deskLayout('apply', l.name)}>Übernehmen</button><button className="as-icon sm" title={`„${l.name}“ löschen`} aria-label={`Layout ${l.name} löschen`} onClick={() => void deskLayout('delete', l.name)}><I.close /></button></div>)}
          <form className="as-layout-row" onSubmit={e => { e.preventDefault(); if (layoutName.trim()) void deskLayout('save', layoutName.trim()); }}>
            <input className="as-input" placeholder="Name, z. B. Gaming" aria-label="Name für das aktuelle Layout" maxLength={40} value={layoutName} onChange={e => setLayoutName(e.target.value)} />
            <button className="as-btn sm pri" type="submit" disabled={!layoutName.trim()}>Sichern</button>
          </form>
          <button className="as-btn sm ghost" onClick={() => { undo.current = [...undo.current.slice(-49), layoutNow()]; redo.current = []; void api.post<AmbientState>('/api/ambient/layout/reset').then(x => ambient.set(x)); }}>Standardanordnung wiederherstellen</button>
        </div>
      )}
    </div>
  );
}

/* ---------- Statische Ebenen ---------- */
interface Build {
  w: number; h: number; dpr: number; f: number; X: (u: number) => number; Y: (u: number) => number; P: (x: number, y: number) => Pt; V: View;
  devs: { d: Device; p: Placement }[]; st: AmbientState; surface: string; labels: boolean; qwertz: boolean; compact: boolean; monCx: number; monW: number; monH: number;
}
function layer(b: Build) { const c = document.createElement('canvas'); c.width = Math.round(b.w * b.dpr); c.height = Math.round(b.h * b.dpr); const x = c.getContext('2d')!; x.setTransform(b.dpr, 0, 0, b.dpr, 0, 0); return { c, x }; }

function buildScene(key: string, b: Build): Scene {
  const { f, P, V, w, h } = b; const L0 = layer(b), L1 = layer(b); const ctx = L0.x;
  const sc: Scene = { key, l0: L0.c, l1: L1.c, hits: [], keys: new Map(), mats: new Map(), fans: [], dots: [], strips: [], glass: null, screen: null, glowPts: [], halo: [], monOuter: null, outlines: new Map(), labels: [], f };

  /* Raum und Tischplatte */
  const sf = SURFACES[b.surface] ?? SURFACES.graphite; const light = b.surface === 'white';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  const tl = P(-600, -8), tr = P(860, -8), br = P(860, 116), bl = P(-600, 116);
  const wall = ctx.createLinearGradient(0, 0, 0, tl[1]); wall.addColorStop(0, '#000'); wall.addColorStop(1, light ? '#15171a' : '#080a0d'); ctx.fillStyle = wall; ctx.fillRect(0, 0, w, tl[1]);
  ctx.save(); poly(ctx, [tl, tr, br, bl]); ctx.clip();
  const pat = ctx.createPattern(surfaceTexture(b.surface), 'repeat')!; const m = new DOMMatrix(); pat.setTransform(m.scaleSelf(Math.max(0.35, f / 6), Math.max(0.35, f / 6) * (V.kind === 'angled' ? 0.7 : 1)));
  ctx.fillStyle = pat; ctx.fillRect(0, tl[1], w, br[1] - tl[1]);
  const sh = ctx.createLinearGradient(0, tl[1], 0, br[1]); sh.addColorStop(0, light ? '#0006' : '#0009'); sh.addColorStop(0.3, light ? '#0002' : '#0003'); sh.addColorStop(1, '#0000');
  ctx.fillStyle = sh; ctx.fillRect(0, tl[1], w, br[1] - tl[1]);
  const vg = ctx.createRadialGradient(w / 2, (tl[1] + br[1]) / 2, w * 0.1, w / 2, (tl[1] + br[1]) / 2, w * 0.75); vg.addColorStop(0, '#0000'); vg.addColorStop(1, light ? '#0008' : '#000b'); ctx.fillStyle = vg; ctx.fillRect(0, tl[1], w, br[1] - tl[1]);
  // weiches Raumlicht vom Bildschirm auf die Tischplatte (Kulisse, keine RGB-Farbe)
  const [lx, ly] = P(b.monCx, 14); const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, b.monW * 0.55 * f); lg.addColorStop(0, '#c8d8ff10'); lg.addColorStop(1, '#c8d8ff00'); ctx.fillStyle = lg; ctx.fillRect(0, tl[1], w, br[1] - tl[1]);
  ctx.restore();
  if (V.kind === 'angled') { // Tischkante
    ctx.fillStyle = light ? '#9aa0a6' : sf.tint[1]; ctx.fillRect(0, br[1], w, Math.max(2, 2.2 * f)); ctx.fillStyle = '#0008'; ctx.fillRect(0, br[1] + 1.2 * f, w, Math.max(1, f));
    const fl = ctx.createLinearGradient(0, br[1], 0, h); fl.addColorStop(0, '#040506'); fl.addColorStop(1, '#000'); ctx.fillStyle = fl; ctx.fillRect(0, br[1] + 2.2 * f, w, h);
    ctx.strokeStyle = '#ffffff0d'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, tl[1]); ctx.lineTo(w, tl[1]); ctx.stroke();
  }

  /* Monitor (Kulisse: Beleuchtung nicht steuerbar) */
  drawMonitor(ctx, b, sc);

  /* PC-Gehäuse */
  if (b.devs.some(x => x.d.inCase)) drawCase(ctx, b, sc);

  /* Schreibtischgeräte: Mauspads zuerst */
  const desk = b.devs.filter(x => !x.d.inCase).sort((a, c) => (a.d.type === 'Mousemat' ? -1 : 0) - (c.d.type === 'Mousemat' ? -1 : 0));
  for (const { d, p } of desk) {
    const M = mapper(p, P); const outline = roundRectPts(M, -1, -1, p.w + 2, p.h + 2, 1.6, 3);
    ctx.globalAlpha = p.enabled ? 1 : 0.4; L1.x.globalAlpha = p.enabled ? 1 : 0.4;
    // Schatten
    ctx.save(); ctx.filter = `blur(${Math.max(2, f * 0.8)}px)`; poly(ctx, shift(roundRectPts(M, 0, 0, p.w, p.h, 1.5, 3), 0, f * 0.9)); ctx.fillStyle = '#000000b0'; ctx.fill(); ctx.restore();
    if (d.type === 'Mousemat') drawMat(ctx, d, p, M, b, sc);
    else if (d.type === 'Keyboard' || d.type === 'Keypad') drawKeyboard(ctx, L1.x, d, p, M, b, sc);
    else drawGeneric(ctx, d, p, M, b, sc);
    ctx.globalAlpha = 1; L1.x.globalAlpha = 1;
    const bx = boxOf(outline); sc.hits.push({ id: d.id, poly: outline, box: bx }); sc.outlines.set(d.id, outline);
    if (b.labels) sc.labels.push({ id: d.id, t: d.directCapable ? d.name : `${d.name} · nicht steuerbar`, x: (bx.x0 + bx.x1) / 2, y: bx.y1 + Math.max(13, 3.2 * f) });
  }
  return sc;
}

function drawMonitor(ctx: CanvasRenderingContext2D, b: Build, sc: Scene) {
  const { f, X, Y, V, P } = b; const disp = b.st.displays?.[0];
  if (V.kind === 'top') {
    // von oben: gebogenes Panel am hinteren Tischrand, Fuß dahinter
    const x0 = b.monCx - b.monW / 2, x1 = b.monCx + b.monW / 2; const pts: Pt[] = [];
    for (let k = 0; k <= 24; k++) { const t = k / 24; const xx = x0 + (x1 - x0) * t; pts.push(P(xx, 2 - Math.sin(t * Math.PI) * 4)); }
    for (let k = 24; k >= 0; k--) { const t = k / 24; const xx = x0 + (x1 - x0) * t; pts.push(P(xx, 5 - Math.sin(t * Math.PI) * 4)); }
    ctx.fillStyle = '#0a0b0d'; poly(ctx, roundRectPts((x, y) => P(x, y), b.monCx - 16, -4, 32, 8, 3)); ctx.fill();
    poly(ctx, pts); const g = ctx.createLinearGradient(0, Y(V.proj(0, -2)[1]), 0, Y(V.proj(0, 5)[1])); g.addColorStop(0, '#24282e'); g.addColorStop(1, '#121417'); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#3a4048'; ctx.lineWidth = 1; ctx.stroke();
    const bx = boxOf(pts); sc.hits.push({ id: '#monitor', poly: pts, box: bx }); sc.monOuter = pts; addHalo(b, sc, bx);
    if (b.labels) sc.labels.push({ id: '#monitor', t: `${disp?.name || 'Monitor'} · ${b.st.settings.strips?.length ? 'LED-Streifen dahinter' : 'Beleuchtung nicht steuerbar'}`, x: (bx.x0 + bx.x1) / 2, y: bx.y0 - 4 });
    return;
  }
  const yb = 6; const k = V.k(yb); const [mx, baseY] = V.proj(b.monCx, yb);
  const W = b.monW * k, H = b.monH * k, lift = 12 * k; const x0 = X(mx - W / 2), x1 = X(mx + W / 2), yB = Y(baseY - lift), yT = Y(baseY - lift - H);
  const curve = (W / 115) * 3.2 * f; // 1000R-Krümmung: Ränder kommen nach vorn
  // Fuß (flach, breit) und Hals
  const fy = Y(baseY + 1.5);
  ctx.save(); ctx.filter = `blur(${Math.max(2, f)}px)`; ctx.fillStyle = '#000c'; ctx.beginPath(); ctx.ellipse(X(mx), fy + 0.6 * f, 21 * k * f, 3.6 * f * V.depth, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  const fg = ctx.createLinearGradient(0, fy - 3 * f, 0, fy + 3 * f); fg.addColorStop(0, '#2a2e34'); fg.addColorStop(1, '#0f1114');
  ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(X(mx) - 20 * k * f, fy + 1.6 * f); ctx.quadraticCurveTo(X(mx), fy - 4.2 * f, X(mx) + 20 * k * f, fy + 1.6 * f); ctx.quadraticCurveTo(X(mx), fy + 3.4 * f, X(mx) - 20 * k * f, fy + 1.6 * f); ctx.fill();
  const ng = ctx.createLinearGradient(X(mx) - 1.8 * f, 0, X(mx) + 1.8 * f, 0); ng.addColorStop(0, '#16191d'); ng.addColorStop(0.5, '#2c3037'); ng.addColorStop(1, '#121418');
  ctx.fillStyle = ng; rr(ctx, X(mx) - 1.8 * f, yB - H * f * 0.45, 3.6 * f, fy - (yB - H * f * 0.45) - 0.4 * f, 1.2 * f); ctx.fill();
  // Panel: gekrümmt, schmaler Rahmen
  const panel = (ins: number): Pt[] => { const pts: Pt[] = []; const n = 28;
    for (let i = 0; i <= n; i++) { const t = i / n; const c = 1 - Math.pow(2 * t - 1, 2); pts.push([x0 + ins + (x1 - x0 - ins * 2) * t, yT + ins + curve * (1 - c) * 0.35 - curve * 0.12]); }
    for (let i = n; i >= 0; i--) { const t = i / n; const c = 1 - Math.pow(2 * t - 1, 2); pts.push([x0 + ins + (x1 - x0 - ins * 2) * t, yB - ins + curve * (1 - c) * 0.6 - curve * 0.1]); }
    return pts; };
  const outer = panel(0); poly(ctx, shift(outer, 0, 0.8 * f)); ctx.fillStyle = '#000'; ctx.fill();
  poly(ctx, outer); const bg = ctx.createLinearGradient(x0, yT, x1, yB); bg.addColorStop(0, '#2a2e34'); bg.addColorStop(0.5, '#15181c'); bg.addColorStop(1, '#23272d'); ctx.fillStyle = bg; ctx.fill();
  const scr = panel(Math.max(1, 0.45 * f)); poly(ctx, scr); const sg = ctx.createLinearGradient(x0, yT, x1, yB); sg.addColorStop(0, '#05070a'); sg.addColorStop(0.5, '#010203'); sg.addColorStop(1, '#05070a'); ctx.fillStyle = sg; ctx.fill();
  ctx.save(); poly(ctx, scr); ctx.clip(); ctx.globalAlpha = 0.03; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x0 + (x1 - x0) * 0.08, yT); ctx.lineTo(x0 + (x1 - x0) * 0.24, yT); ctx.lineTo(x0 + (x1 - x0) * 0.12, yB + curve); ctx.lineTo(x0 - 4, yB + curve); ctx.fill(); ctx.restore();
  // untere Kante mit Lichtreflex (Rahmen)
  ctx.strokeStyle = '#ffffff14'; ctx.lineWidth = 1; ctx.beginPath(); outer.slice(0, 29).forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
  const sb = boxOf(scr); sc.screen = { pts: scr, x0: sb.x0, x1: sb.x1, y0: sb.y0, y1: sb.y1 };
  const ob = boxOf(outer); sc.hits.push({ id: '#monitor', poly: outer, box: ob }); sc.monOuter = outer; addHalo(b, sc, ob);
  if (!b.compact) {
    const lbl = `${disp?.name || 'Monitor'} · ${b.st.settings.strips?.length ? 'LED-Streifen dahinter' : 'Beleuchtung nicht steuerbar'}`;
    ctx.font = `500 ${Math.max(11, Math.min(13, 2.4 * f))}px 'Saira Semi Condensed', sans-serif`; ctx.textAlign = 'center';
    const tw = ctx.measureText(lbl).width + 22, th = 22; const lx = (x0 + x1) / 2 - tw / 2, ly = ob.y0 - th - Math.max(6, 1.6 * f);
    ctx.fillStyle = '#0e1013e6'; rr(ctx, lx, ly, tw, th, th / 2); ctx.fill(); ctx.strokeStyle = '#ffffff14'; ctx.stroke();
    ctx.fillStyle = '#9aa5b0'; ctx.textBaseline = 'middle'; ctx.fillText(lbl, (x0 + x1) / 2, ly + th / 2 + 0.5); ctx.textBaseline = 'alphabetic';
  }
}

/** Streifen-LEDs liegen knapp innerhalb des Panelrands; ox/oy zeigen nach außen (Richtung Wand). */
function addHalo(b: Build, sc: Scene, bx: { x0: number; x1: number; y0: number; y1: number }) {
  const ins = Math.min(bx.x1 - bx.x0, bx.y1 - bx.y0) * 0.04;
  for (const c of b.st.settings.strips ?? []) {
    const d = b.st.devices.find(x => x.id === c.deviceId); const z = d?.zones.find(q => q.name === c.zone); if (!d || !z) continue;
    stripLayout(c, z.count).forEach((q, k) => { if (!q) return;
      const o = q.edge === 'left' ? [-1, 0] : q.edge === 'right' ? [1, 0] : q.edge === 'top' ? [0, -1] : [0, 1];
      sc.halo.push({ d, i: z.start + k, x: bx.x0 + ins + q.mx * (bx.x1 - bx.x0 - 2 * ins), y: bx.y0 + ins + q.my * (bx.y1 - bx.y0 - 2 * ins), ox: o[0], oy: o[1] }); });
  }
}

function drawCase(ctx: CanvasRenderingContext2D, b: Build, sc: Scene) {
  const { X, Y, V, st } = b; const C0 = caseRect(V);
  const C = { x: X(C0.x), y: Y(C0.y), w: C0.w * b.f, h: C0.h * b.f };
  const f = b.f * C0.w / 60; // Detailmaße wachsen mit der Gehäusegröße
  const G = { x: C.x + 2.2 * f, y: C.y + 2.2 * f, w: C.w - 7.2 * f, h: C.h - 4.4 * f };
  const gx = (a: number) => G.x + a * G.w, gy = (a: number) => G.y + a * G.h;
  // Schatten und Korpus (Aluminium, Front-Mesh rechts)
  ctx.save(); ctx.filter = `blur(${Math.max(3, 1.6 * f)}px)`; ctx.fillStyle = '#000000d0'; ctx.beginPath(); ctx.ellipse(C.x + C.w / 2, C.y + C.h + 0.6 * f, C.w * 0.6, 3 * f, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  const body = ctx.createLinearGradient(C.x, C.y, C.x + C.w, C.y + C.h); body.addColorStop(0, '#2a2e34'); body.addColorStop(0.15, '#191c20'); body.addColorStop(1, '#0d0f12');
  ctx.fillStyle = body; rr(ctx, C.x, C.y, C.w, C.h, 2.4 * f); ctx.fill(); ctx.strokeStyle = '#3a4047'; ctx.lineWidth = 1; ctx.stroke();
  ctx.strokeStyle = '#ffffff12'; ctx.beginPath(); ctx.moveTo(C.x + 2 * f, C.y + 0.6); ctx.lineTo(C.x + C.w - 2 * f, C.y + 0.6); ctx.stroke();
  // Füße
  ctx.fillStyle = '#08090b'; rr(ctx, C.x + 3 * f, C.y + C.h - 0.2 * f, 6 * f, 1.4 * f, 0.5 * f); ctx.fill(); rr(ctx, C.x + C.w - 9 * f, C.y + C.h - 0.2 * f, 6 * f, 1.4 * f, 0.5 * f); ctx.fill();
  // Front-Mesh
  ctx.fillStyle = '#08090c'; rr(ctx, C.x + C.w - 4.4 * f, C.y + 1.6 * f, 3.2 * f, C.h - 3.2 * f, 1 * f); ctx.fill();
  ctx.fillStyle = '#ffffff0c'; for (let yy = C.y + 2.6 * f; yy < C.y + C.h - 2.6 * f; yy += 1.1 * f) for (let xx = C.x + C.w - 4 * f + ((yy / f) % 2.2 > 1.1 ? 0.55 * f : 0); xx < C.x + C.w - 1.6 * f; xx += 1.1 * f) ctx.fillRect(xx, yy, 0.42 * f, 0.42 * f);
  // Innenraum
  ctx.save(); rr(ctx, G.x, G.y, G.w, G.h, 1.4 * f); ctx.clip();
  const back = ctx.createLinearGradient(G.x, G.y, G.x, G.y + G.h); back.addColorStop(0, '#0b0d10'); back.addColorStop(1, '#060708'); ctx.fillStyle = back; ctx.fillRect(G.x, G.y, G.w, G.h);
  // Kabeldurchführungen
  ctx.fillStyle = '#030304'; for (let k = 0; k < 3; k++) { rr(ctx, gx(0.71), gy(0.12 + k * 0.17), G.w * 0.03, G.h * 0.1, 0.6 * f); ctx.fill(); }
  // Mainboard (ATX) mit Kühlkörpern
  const mb = { x: gx(0.07), y: gy(0.04), w: G.w * 0.6, h: G.h * 0.6 };
  const pcb = ctx.createLinearGradient(mb.x, mb.y, mb.x + mb.w, mb.y + mb.h); pcb.addColorStop(0, '#141a20'); pcb.addColorStop(1, '#0c1015'); ctx.fillStyle = pcb; rr(ctx, mb.x, mb.y, mb.w, mb.h, 0.6 * f); ctx.fill(); ctx.strokeStyle = '#ffffff0c'; ctx.stroke();
  ctx.strokeStyle = '#ffffff07'; ctx.lineWidth = 0.6; ctx.beginPath(); for (let k = 0; k < 14; k++) { const yy = mb.y + mb.h * (0.45 + k * 0.035); ctx.moveTo(mb.x + mb.w * 0.05, yy); ctx.lineTo(mb.x + mb.w * 0.38, yy); ctx.lineTo(mb.x + mb.w * 0.42, yy + mb.h * 0.03); } ctx.stroke();
  const metal = (x: number, y: number, ww: number, hh: number) => { const g = ctx.createLinearGradient(x, y, x, y + hh); g.addColorStop(0, '#3a3f46'); g.addColorStop(0.5, '#23272c'); g.addColorStop(1, '#16191d'); ctx.fillStyle = g; rr(ctx, x, y, ww, hh, 0.5 * f); ctx.fill(); ctx.strokeStyle = '#ffffff10'; ctx.lineWidth = 0.8; ctx.stroke(); };
  metal(mb.x + mb.w * 0.02, mb.y + mb.h * 0.02, mb.w * 0.16, mb.h * 0.3);   // I/O-Abdeckung
  metal(mb.x + mb.w * 0.2, mb.y + mb.h * 0.02, mb.w * 0.4, mb.h * 0.08);    // VRM oben
  metal(mb.x + mb.w * 0.62, mb.y + mb.h * 0.62, mb.w * 0.2, mb.h * 0.2);    // Chipsatz
  metal(mb.x + mb.w * 0.14, mb.y + mb.h * 0.64, mb.w * 0.44, mb.h * 0.06);  // M.2-Kühler
  ctx.fillStyle = '#05070a'; for (let k = 0; k < 3; k++) ctx.fillRect(mb.x + mb.w * 0.1, mb.y + mb.h * (0.76 + k * 0.08), mb.w * 0.55, mb.h * 0.018); // PCIe
  // CPU-Kühler (Tower, Lamellen)
  const cx0 = mb.x + mb.w * 0.24, cy0 = mb.y + mb.h * 0.16, cw = mb.w * 0.32, ch = mb.h * 0.36;
  const fin = ctx.createLinearGradient(cx0, 0, cx0 + cw, 0); fin.addColorStop(0, '#2c3138'); fin.addColorStop(0.5, '#4a5058'); fin.addColorStop(1, '#262a30'); ctx.fillStyle = fin; rr(ctx, cx0, cy0, cw, ch, 0.8 * f); ctx.fill();
  ctx.strokeStyle = '#0000004a'; ctx.lineWidth = 0.7; ctx.beginPath(); for (let k = 1; k < 18; k++) { ctx.moveTo(cx0 + 1, cy0 + ch * k / 18); ctx.lineTo(cx0 + cw - 1, cy0 + ch * k / 18); } ctx.stroke();
  ctx.fillStyle = '#121418'; rr(ctx, cx0 + cw * 0.38, cy0 - ch * 0.06, cw * 0.24, ch * 0.08, 0.4 * f); ctx.fill();
  // RAM (zwei DDR5-Module)
  for (let k = 0; k < 2; k++) { const rx = mb.x + mb.w * (0.64 + k * 0.07), ry = mb.y + mb.h * 0.12; const rg = ctx.createLinearGradient(rx, 0, rx + mb.w * 0.05, 0); rg.addColorStop(0, '#1d2126'); rg.addColorStop(0.5, '#353a41'); rg.addColorStop(1, '#16191d'); ctx.fillStyle = rg; rr(ctx, rx, ry, mb.w * 0.045, mb.h * 0.42, 0.4 * f); ctx.fill(); ctx.strokeStyle = '#ffffff12'; ctx.stroke(); }
  // Kabel: 24-Pin rechts, 8-Pin oben links, Grafikkarte
  const cable = (pts: Pt[], wdt: number) => { ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0a0b0d'; ctx.lineWidth = wdt; ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); ctx.strokeStyle = '#ffffff0e'; ctx.lineWidth = wdt * 0.3; ctx.stroke(); };
  cable([[mb.x + mb.w * 0.98, mb.y + mb.h * 0.42], [gx(0.72), mb.y + mb.h * 0.42], [gx(0.73), gy(0.3)]], 1.6 * f);
  cable([[mb.x + mb.w * 0.08, mb.y + mb.h * 0.02], [mb.x + mb.w * 0.08, gy(0.01)]], 0.9 * f);
  // Grafikkarte (lange Karte, Blick auf die Seite mit Kühlerabdeckung)
  const gpu = { x: gx(0.06), y: gy(0.66), w: G.w * 0.72, h: G.h * 0.12 };
  const gg = ctx.createLinearGradient(0, gpu.y, 0, gpu.y + gpu.h); gg.addColorStop(0, '#30353c'); gg.addColorStop(0.18, '#1c1f24'); gg.addColorStop(1, '#0f1114'); ctx.fillStyle = gg; rr(ctx, gpu.x, gpu.y, gpu.w, gpu.h, 0.9 * f); ctx.fill(); ctx.strokeStyle = '#ffffff14'; ctx.stroke();
  ctx.fillStyle = '#0a0b0d'; for (let k = 0; k < 7; k++) ctx.fillRect(gpu.x + gpu.w * (0.1 + k * 0.11), gpu.y + gpu.h * 0.55, gpu.w * 0.07, gpu.h * 0.22);
  ctx.fillStyle = '#2b3036'; ctx.fillRect(gpu.x - 0.6 * f, gpu.y - 0.6 * f, 1.2 * f, gpu.h + 1.2 * f); // Slotblech
  cable([[gpu.x + gpu.w * 0.7, gpu.y], [gpu.x + gpu.w * 0.7, gpu.y - G.h * 0.04], [gx(0.72), gpu.y - G.h * 0.06]], 1.1 * f);
  // Netzteilabdeckung
  const ps = ctx.createLinearGradient(0, gy(0.84), 0, gy(1)); ps.addColorStop(0, '#1a1d22'); ps.addColorStop(1, '#0c0d10'); ctx.fillStyle = ps; ctx.fillRect(G.x, gy(0.84), G.w, G.h * 0.16);
  ctx.strokeStyle = '#ffffff12'; ctx.beginPath(); ctx.moveTo(G.x, gy(0.84)); ctx.lineTo(G.x + G.w, gy(0.84)); ctx.stroke();

  // Geräte im Gehäuse: Lüfter an ihren Positionen, ARGB-Leisten, Einzel-LEDs
  const inCase = b.devs.filter(x => x.d.inCase);
  const cl = { x0: Math.min(...inCase.map(x => x.p.x)) - 2, y0: Math.min(...inCase.map(x => x.p.y)) - 2, x1: Math.max(...inCase.map(x => x.p.x + x.p.w)) + 2, y1: Math.max(...inCase.map(x => x.p.y + x.p.h)) + 2 };
  const mapC = (x: number, y: number): Pt => [G.x + (x - cl.x0) / (cl.x1 - cl.x0) * G.w, G.y + (y - cl.y0) / (cl.y1 - cl.y0) * G.h];
  const slots = new Map<string, number>(); const totals = new Map<string, number>();
  for (const c of st.settings.fanChannels) if (inCase.some(x => x.d.id === c.deviceId)) totals.set(c.position, (totals.get(c.position) ?? 0) + Math.max(1, c.fanCount));
  let tray = 0;
  for (const { d, p } of inCase) {
    const handled = new Set<number>(); const pts: Pt[] = [];
    for (const c of (st.settings.strips ?? []).filter(c => c.deviceId === d.id)) { const z = d.zones.find(q => q.name === c.zone); if (z) for (let k = 0; k < z.count; k++) handled.add(z.start + k); }   // hängen hinter dem Monitor
    ctx.globalAlpha = p.enabled ? 1 : 0.4;
    for (const c of st.settings.fanChannels.filter(c => c.deviceId === d.id)) {
      const z = d.zones.find(q => q.name === c.zone); if (!z || !z.count) continue;
      const n = Math.max(1, c.fanCount); const tot = totals.get(c.position) ?? n;
      for (let fi = 0; fi < n; fi++) {
        const k = slots.get(c.position) ?? 0; slots.set(c.position, k + 1);
        const [cx, cy, R] = fanSlot(c.position, k, tot, G); drawFan(ctx, cx, cy, R);
        const leds = d.leds.filter(l => l[0] >= z.start && l[0] < z.start + z.count && (c.mirrored || l[5] === fi));
        leds.forEach(l => handled.add(l[0]));
        sc.fans.push({ d, leds: leds.map(l => l[0]), cx, cy, R, ring: leds.map(l => (l[6] ?? -1) < 0 ? null : l[6]!), ledsPerFan: c.ledsPerFan });
        pts.push([cx - R, cy - R], [cx + R, cy + R]);
      }
    }
    for (const z of d.zones) {
      if (!z.count || z.kind === 'matrix') continue;
      const rest = d.leds.filter(l => l[0] >= z.start && l[0] < z.start + z.count && !handled.has(l[0])); if (!rest.length) continue;
      if (!(d.type === 'Motherboard' || d.type === 'LedStrip' || d.type === 'Case')) continue;
      rest.forEach(l => handled.add(l[0]));
      if (z.count === 1) { const x = gx(0.6), y = gy(0.48 + (tray % 4) * 0.05); sc.dots.push({ d, i: z.start, x, y, r: Math.max(1.2, 0.9 * f) }); if (!b.compact && f > 3) { ctx.font = `${Math.max(9, 1.6 * f)}px 'Saira Semi Condensed', sans-serif`; ctx.fillStyle = '#6d7782'; ctx.textAlign = 'left'; ctx.fillText(z.name, x + 2 * f, y + 0.6 * f); } pts.push([x - 2, y - 2], [x + 2, y + 2]); tray++; continue; }
      const row = tray++; const y = gy(0.875 + (row % 3) * 0.042); const x0 = gx(0.05), x1 = gx(0.9);
      sc.strips.push({ d, leds: rest.map(l => l[0]), x0, x1, y });
      const argb = d.type === 'Motherboard' && (z.count >= 8 || /rainbow|argb|jrgb|d_led|header|addressable/i.test(z.name));
      if (!b.compact && f > 3) { ctx.font = `${Math.max(9, 1.5 * f)}px 'Saira Semi Condensed', sans-serif`; ctx.fillStyle = argb ? '#a08a5a' : '#6d7782'; ctx.textAlign = 'right'; ctx.fillText(`${z.name} · ${z.count} LEDs${argb ? ' · keinem Lüfter zugeordnet' : ''}`, x1, y - 0.9 * f); }
      pts.push([x0, y - 2], [x1, y + 2]);
    }
    d.leds.forEach((l, i) => { if (handled.has(l[0])) return; const [x, y] = mapC(p.x + l[3] * p.w, p.y + l[4] * p.h); sc.dots.push({ d, i, x, y, r: Math.max(0.9, 0.5 * f) }); pts.push([x - 2, y - 2], [x + 2, y + 2]); });
    ctx.globalAlpha = 1;
    if (pts.length) { const bx = boxOf(pts); const q: Pt[] = [[bx.x0 - 2, bx.y0 - 2], [bx.x1 + 2, bx.y0 - 2], [bx.x1 + 2, bx.y1 + 2], [bx.x0 - 2, bx.y1 + 2]]; sc.hits.push({ id: d.id, poly: q, box: boxOf(q) }); sc.outlines.set(d.id, q); }
  }
  ctx.restore();
  sc.glass = G;
  const cq: Pt[] = [[C.x, C.y], [C.x + C.w, C.y], [C.x + C.w, C.y + C.h], [C.x, C.y + C.h]];
  sc.hits.push({ id: '#case', poly: cq, box: boxOf(cq) });
  if (!b.compact) sc.labels.push({ id: '#case', t: 'PC-Gehäuse', x: C.x + C.w / 2, y: C.y + C.h + Math.max(14, 4.4 * f) });
}

function drawMat(ctx: CanvasRenderingContext2D, d: Device, p: Placement, M: (x: number, y: number) => Pt, b: Build, sc: Scene) {
  const { f } = b; const outline = roundRectPts(M, 0, 0, p.w, p.h, 2.2, 4);
  poly(ctx, shift(outline, 0, Math.max(1, 0.35 * f))); ctx.fillStyle = '#050506'; ctx.fill(); // Kante
  ctx.save(); poly(ctx, outline); ctx.clip();
  const pat = ctx.createPattern(weaveTexture(), 'repeat')!; pat.setTransform(new DOMMatrix().scaleSelf(Math.max(0.3, f / 8)));
  ctx.fillStyle = pat; const bx = boxOf(outline); ctx.fillRect(bx.x0, bx.y0, bx.x1 - bx.x0, bx.y1 - bx.y0);
  const g = ctx.createLinearGradient(0, bx.y0, 0, bx.y1); g.addColorStop(0, '#ffffff06'); g.addColorStop(1, '#00000040'); ctx.fillStyle = g; ctx.fillRect(bx.x0, bx.y0, bx.x1 - bx.x0, bx.y1 - bx.y0);
  ctx.restore();
  // umlaufender Lichtleiter (unbeleuchtet sichtbar)
  const inset = 0.8, N = 160; const ring: Pt[] = [];
  const at = (q: number): Pt => { const x0 = inset, y0 = inset, w = p.w - inset * 2, hh = p.h - inset * 2, per = 2 * (w + hh); let t = q * per;
    if (t < w) return M(x0 + t, y0); t -= w; if (t < hh) return M(x0 + w, y0 + t); t -= hh; if (t < w) return M(x0 + w - t, y0 + hh); t -= w; return M(x0, y0 + hh - t); };
  for (let k = 0; k <= N; k++) ring.push(at(k / N));
  poly(ctx, ring); ctx.strokeStyle = '#1e2228'; ctx.lineWidth = Math.max(1.2, 0.5 * f); ctx.stroke();
  sc.mats.set(d.id, { ring, blend: perimeterBlend(d), clip: outline });
}

function drawKeyboard(ctx: CanvasRenderingContext2D, top: CanvasRenderingContext2D, d: Device, p: Placement, M: (x: number, y: number) => Pt, b: Build, sc: Scene) {
  const { f, V } = b;
  // Aluminiumgehäuse mit Seitenkante
  const body = roundRectPts(M, -0.9, -0.9, p.w + 1.8, p.h + 1.8, 1.2, 3);
  poly(ctx, shift(body, 0, V.kind === 'angled' ? 1.3 * f : 0.4 * f)); ctx.fillStyle = '#060708'; ctx.fill();
  const bx = boxOf(body); const g = ctx.createLinearGradient(bx.x0, bx.y0, bx.x1, bx.y1); g.addColorStop(0, '#2a2e34'); g.addColorStop(0.4, '#1a1d21'); g.addColorStop(1, '#121417');
  poly(ctx, body); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#3b4148'; ctx.lineWidth = 1; ctx.stroke();
  // Platte (Schalter sichtbar, schwebende Tasten)
  poly(ctx, roundRectPts(M, -0.2, -0.2, p.w + 0.4, p.h + 0.4, 0.6, 2)); ctx.fillStyle = '#0b0c0e'; ctx.fill();
  const mz = d.zones.find(z => z.kind === 'matrix'); const cols = mz?.matrixWidth || 22, rows = mz?.matrixHeight || 6;
  const kw = 1 / cols, kh = 1 / rows; const ang = ((p.rot ?? 0) * Math.PI) / 180;
  const keys: KeyGeo[] = [];
  d.leds.forEach(([i, name, , u, v, , , lw, lh]) => {
    if ((lw ?? 0) < 0) return;
    const wide = /Space|Leertaste/i.test(name) ? 5.6 : /Enter|Shift|Umschalt|Backspace|Rück|Caps|Feststell|Number Pad 0$/i.test(name) ? 1.7 : /Tab|Control|Strg/i.test(name) ? 1.3 : 1;
    const ww = (lw ? lw : kw * wide) * p.w, hh = (lh ? lh : kh) * p.h; const cx = u * p.w, cy = v * p.h;
    const gap = Math.min(0.12, ww * 0.06);
    const sk: Pt[] = [M(cx - ww / 2 + gap, cy - hh / 2 + gap), M(cx + ww / 2 - gap, cy - hh / 2 + gap), M(cx + ww / 2 - gap, cy + hh / 2 - gap), M(cx - ww / 2 + gap, cy + hh / 2 - gap)];
    const ix = Math.min(0.26, ww * 0.16), it = Math.min(0.22, hh * 0.12), ib = Math.min(0.42, hh * 0.24);
    const tp: Pt[] = [M(cx - ww / 2 + ix, cy - hh / 2 + it), M(cx + ww / 2 - ix, cy - hh / 2 + it), M(cx + ww / 2 - ix, cy + hh / 2 - ib), M(cx - ww / 2 + ix, cy + hh / 2 - ib)];
    // Kappe: Rand dunkel, Oberseite heller, Lichtkante oben
    poly(top, sk); top.fillStyle = '#16181c'; top.fill();
    const tb = boxOf(tp); const tg = top.createLinearGradient(0, tb.y0, 0, tb.y1); tg.addColorStop(0, '#2a2e34'); tg.addColorStop(1, '#1d2025');
    poly(top, tp); top.fillStyle = tg; top.fill(); top.strokeStyle = '#ffffff10'; top.lineWidth = 0.8; top.beginPath(); top.moveTo(...tp[0]); top.lineTo(...tp[1]); top.stroke();
    const c = M(cx, cy - hh * 0.06); const hpx = Math.abs(tb.y1 - tb.y0) * 1.25 + 0.0001;
    keys.push({ i, label: keyLabel(name, b.qwertz, d.simulated), top: tp, cx: c[0], cy: c[1], hpx: Math.min(hpx, Math.abs(tb.x1 - tb.x0) * 1.2), ang });
    // Licht der Taste fällt aufs Mauspad / den Tisch
    sc.glowPts.push({ d, i, x: c[0], y: c[1] + 0.4 * f, r: Math.max(4, 2.6 * f), a: 0.09 });
  });
  sc.keys.set(d.id, keys);
}

function drawGeneric(ctx: CanvasRenderingContext2D, d: Device, p: Placement, M: (x: number, y: number) => Pt, b: Build, sc: Scene) {
  const q = roundRectPts(M, 0, 0, p.w, p.h, d.type === 'Mouse' ? Math.min(p.w, p.h) / 2 : 1, 4);
  const bx = boxOf(q); const g = ctx.createLinearGradient(bx.x0, bx.y0, bx.x1, bx.y1); g.addColorStop(0, '#2a2e34'); g.addColorStop(1, '#121417');
  poly(ctx, q); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#3a4047'; ctx.lineWidth = 1; ctx.stroke();
  d.leds.forEach(([, , , u, v], i) => { const [x, y] = M(u * p.w, v * p.h); sc.dots.push({ d, i, x, y, r: Math.max(1.2, 0.55 * b.f) }); sc.glowPts.push({ d, i, x, y, r: 5 * b.f, a: 0.1 }); });
}

/** Platz eines Lüfters im Gehäuse je nach eingetragener Position. */
function fanSlot(pos: string, k: number, total: number, G: { x: number; y: number; w: number; h: number }): [number, number, number] {
  const n = Math.max(1, total);
  switch (pos) {
    case 'top': case 'radiator': { const R = Math.min(G.w * 0.8 / n / 2.3, G.h * 0.08); return [G.x + G.w * 0.1 + (G.w * 0.72) * (k + 0.5) / n, G.y + R * 1.2, R]; }
    case 'bottom': { const R = Math.min(G.w * 0.8 / n / 2.3, G.h * 0.07); return [G.x + G.w * 0.1 + (G.w * 0.8) * (k + 0.5) / n, G.y + G.h * 0.92, R]; }
    case 'rear': { const R = Math.min(G.w * 0.1, G.h * 0.5 / n / 2.3); return [G.x + R * 1.2, G.y + G.h * 0.1 + G.h * 0.45 * (k + 0.5) / n, R]; }
    case 'cooler': { const R = G.w * 0.085; return [G.x + G.w * (0.33 + k * 0.05), G.y + G.h * 0.17, R]; }
    case 'side': { const R = Math.min(G.w * 0.13, G.h * 0.7 / n / 2.3); return [G.x + G.w * 0.5, G.y + G.h * 0.1 + G.h * 0.7 * (k + 0.5) / n, R]; }
    default: { const R = Math.min(G.w * 0.14, G.h * 0.8 / n / 2.25); return [G.x + G.w - R * 1.15, G.y + G.h * 0.03 + G.h * 0.8 * (k + 0.5) / n, R]; }
  }
}

function drawFan(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number) {
  ctx.fillStyle = '#101216'; rr(ctx, cx - R * 1.08, cy - R * 1.08, R * 2.16, R * 2.16, R * 0.2); ctx.fill(); ctx.strokeStyle = '#ffffff0c'; ctx.lineWidth = 0.8; ctx.stroke();
  ctx.fillStyle = '#0a0b0e'; for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.beginPath(); ctx.arc(cx + dx * R * 0.9, cy + dy * R * 0.9, R * 0.07, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#050607'; ctx.beginPath(); ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2); ctx.fill();
  // durchscheinende Rotorblätter
  for (let k = 0; k < 9; k++) {
    const a = k / 9 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.26, cy + Math.sin(a) * R * 0.26);
    ctx.quadraticCurveTo(cx + Math.cos(a + 0.35) * R * 0.66, cy + Math.sin(a + 0.35) * R * 0.66, cx + Math.cos(a + 0.62) * R * 0.78, cy + Math.sin(a + 0.62) * R * 0.78);
    ctx.quadraticCurveTo(cx + Math.cos(a + 0.2) * R * 0.5, cy + Math.sin(a + 0.2) * R * 0.5, cx + Math.cos(a - 0.15) * R * 0.28, cy + Math.sin(a - 0.15) * R * 0.28);
    ctx.fillStyle = '#20242b'; ctx.fill(); ctx.strokeStyle = '#ffffff0a'; ctx.lineWidth = 0.6; ctx.stroke();
  }
  const hub = ctx.createRadialGradient(cx - R * 0.08, cy - R * 0.08, 0, cx, cy, R * 0.26); hub.addColorStop(0, '#30353c'); hub.addColorStop(1, '#14171b'); ctx.fillStyle = hub; ctx.beginPath(); ctx.arc(cx, cy, R * 0.25, 0, Math.PI * 2); ctx.fill();
}

/** Monitor-Inhalt: RØK1N-Dashboard im Kleinen – nur echte Messwerte, „–“ wenn keiner vorliegt. */
function drawDashboard(ctx: CanvasRenderingContext2D, s: NonNullable<Scene['screen']>, st: AmbientState, acc: string, f: number) {
  const W = s.x1 - s.x0, H = s.y1 - s.y0; if (W < 160) return;
  ctx.save(); poly(ctx, s.pts); ctx.clip();
  ctx.globalAlpha = 0.92;
  const val = (k: string) => st.metrics.find(m => m.key === k);
  const tiles: [string, string][] = [['cpu.temp', 'CPU'], ['gpu.temp', 'GPU'], ['cpu.load', 'CPU-Last'], ['gpu.load', 'GPU-Last'], ['ram.load', 'RAM'], ['health', 'Health']];
  const pad = W * 0.03, top = s.y0 + H * 0.2, th = H * 0.55, tw = (W - pad * 2) / tiles.length;
  ctx.fillStyle = acc; ctx.globalAlpha = 0.5; ctx.fillRect(s.x0 + pad, s.y0 + H * 0.12, W * 0.06, Math.max(1, H * 0.012)); ctx.globalAlpha = 0.92;
  ctx.font = `600 ${Math.max(7, H * 0.06)}px 'Chakra Petch', sans-serif`; ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff40'; ctx.fillText('RØK1N', s.x0 + pad + W * 0.07, s.y0 + H * 0.14);
  tiles.forEach(([k, l], i) => {
    const m = val(k); const x = s.x0 + pad + i * tw + tw * 0.08, ww = tw * 0.84; const v = m?.value;
    ctx.fillStyle = '#ffffff07'; rr(ctx, x, top, ww, th, Math.min(4, f)); ctx.fill();
    const cx = x + ww / 2, cy = top + th * 0.5, R = Math.min(ww, th) * 0.32;
    ctx.lineWidth = Math.max(1, R * 0.12); ctx.strokeStyle = '#ffffff10'; ctx.beginPath(); ctx.arc(cx, cy, R, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
    if (v != null && m) { const t = Math.max(0, Math.min(1, (v - m.min) / (m.max - m.min || 1))); ctx.strokeStyle = acc; ctx.beginPath(); ctx.arc(cx, cy, R, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * t)); ctx.stroke(); }
    ctx.textAlign = 'center'; ctx.fillStyle = '#e8eef3'; ctx.font = `600 ${Math.max(6, R * 0.55)}px 'Chakra Petch', sans-serif`;
    ctx.fillText(v == null ? '–' : `${Math.round(v)}${m?.unit === '°C' ? '°' : m?.unit === '%' ? '%' : ''}`, cx, cy + R * 0.2);
    ctx.fillStyle = '#ffffff60'; ctx.font = `500 ${Math.max(5, R * 0.36)}px 'Saira Semi Condensed', sans-serif`; ctx.fillText(l, cx, top + th * 0.92);
  });
  ctx.restore();
}
