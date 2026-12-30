import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { type Dynamics, ambient, applyScheme, liveEdit, LIVE_ID, newLayer, saveScene, SCHEMES, type AmbientScene, type AmbientState } from '../../lib/ambient';
import { useTwinPkg } from '../../lib/twinActive';
import { decodeFrame } from './SceneShots';
import { TwinPhoto } from './TwinPhoto';
import { I } from './icons';
import { Slider, TogLabel } from './ui';
import { PreviewProfilePicker } from './KeyboardPhoto';

/** Eigene Bildsprache je mitgelieferter Szene (Akzent und Unterzeile). */
/** line: Beschreibung im Original; neutral: farbneutrale Fassung, wenn ein Farbschema aktiv ist. */
const IDENTITY: Record<string, { tint: string; line: string; neutral?: string }> = {
  'gaming-reactor': { tint: 'radial-gradient(120% 90% at 85% 50%, #00e5ff26, transparent 60%)', line: 'Energie aus dem Gehäuse, die über den Tisch läuft' },
  'thermal-vision': { tint: 'linear-gradient(90deg, #2f6bff1f, #ff8a1f1f 70%, #ff1e3c26)', line: 'Farben folgen den echten Temperaturen' },
  'cyberpunk-city': { tint: 'linear-gradient(135deg, #ff2e8826, transparent 50%, #00e5ff1c)', line: 'Neon-Raster in Magenta und Cyan', neutral: 'Neon-Raster mit langsamen Wellen' },
  'deep-space': { tint: 'radial-gradient(80% 80% at 30% 30%, #2f6bff1c, transparent 70%)', line: 'Wandernde Sterne auf tiefem Blau', neutral: 'Wandernde Sterne auf dunklem Grund' },
  'oled-black': { tint: 'none', line: 'Fast alles aus – nur ein Hauch Licht' },
  'founder-edition': { tint: 'linear-gradient(90deg, #ffc40014, #00e5ff14)', line: 'Gold und Cyan – die RØK1N-Signatur', neutral: 'Ruhige RØK1N-Signatur mit edlem Schimmer' },
  stealth: { tint: 'none', line: 'Gedämpftes Weiß für konzentriertes Arbeiten', neutral: 'Gedämpftes Licht für konzentriertes Arbeiten' },
  aurora: { tint: 'linear-gradient(160deg, #38f5b41f, transparent 50%, #8a5cff1f)', line: 'Polarlicht-Bänder in Grün und Violett', neutral: 'Polarlicht-Bänder, die langsam wandern' },
  'music-reactor': { tint: 'radial-gradient(90% 90% at 80% 50%, #ff2e881c, transparent 65%)', line: 'Licht zur Musik – Audio Reactor in den Einstellungen einschalten' },
  'screen-sync': { tint: 'linear-gradient(90deg, #00e5ff12, #ffc40012)', line: 'Farben vom Bildschirm – Screen Sync in den Einstellungen einschalten' },
  rainbow: { tint: 'linear-gradient(90deg, #ff004012, #ffd00012, #00ff8012, #00a0ff12, #a040ff12)', line: 'Der Klassiker – das ganze Spektrum' },
};
const CATS = ['Signature', 'Motion', 'Alle', 'Favoriten', 'Zuletzt', 'Gaming', 'Atmosphäre', 'Minimal', 'Daten', 'Eigene'] as const;
type Cat = typeof CATS[number];

export function sceneSwatch(sc: AmbientScene) {
  const cols = sc.layers.flatMap(l => l.effect === 'telemetry' ? (l.stops ?? []).map(s => s.color) : l.effect === 'rainbow' || l.effect === 'spectrum' ? ['#FF0040', '#FFD000', '#00FF80', '#00A0FF', '#A040FF'] : l.colors).slice(0, 5);
  return cols.length > 1 ? `linear-gradient(135deg, ${cols.join(',')})` : cols[0] ?? '#111';
}
const catOf = (sc: AmbientScene) => sc.builtin ? (sc.category ?? 'Atmosphäre') : 'Eigene';

export function exportScene(sc: AmbientScene) {
  const clean = { ...sc, id: '', builtin: false, origin: null };
  const b = new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' }); const u = URL.createObjectURL(b);
  const a = document.createElement('a'); a.href = u; a.download = `ROK1N-Szene-${sc.name.replace(/[^\w\- ]+/g, '').trim() || 'Szene'}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 2000);
}

export function ScenesView({ st, onEdit }: { st: AmbientState; onEdit: () => void }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<Cat>('Alle');
  const [msg, setMsg] = useState<string>();
  const importScene = (f: File) => f.text().then(t => { const sc = JSON.parse(t) as AmbientScene; if (!Array.isArray(sc.layers)) throw new Error(); return saveScene({ ...sc, id: '', builtin: false, origin: null, category: 'Eigene' }, false); })
    .then(() => setMsg(undefined)).catch(() => setMsg('Die Datei ist keine gültige RØK1N-Szene.'));
  return (
    <div className="as-gallery">
      <div className="as-gal-tools">
        <div className="as-search"><I.search /><input className="as-input" placeholder="Szene suchen" aria-label="Szene suchen" value={q} onChange={e => setQ(e.target.value)} /></div>
        <div className="as-pill-list" role="group" aria-label="Kategorien">{CATS.map(c => <button key={c} className="as-pill" aria-pressed={cat === c} onClick={() => setCat(c)}>{c}</button>)}</div>
        <span className="as-grow" />
        {msg && <span className="as-badge warn">{msg}</span>}
        <label className="as-btn ghost" style={{ cursor: 'pointer' }}><I.upload />Importieren<input type="file" accept="application/json,.json" hidden onChange={e => e.target.files?.[0] && void importScene(e.target.files[0])} /></label>
        <button className="as-btn pri" onClick={() => void saveScene({ id: '', name: 'Neue Szene', builtin: false, brightness: 1, category: 'Eigene', layers: [newLayer('gradient', st.effects.find(e => e.id === 'gradient'))] }).then(onEdit)}><I.plus />Neue Szene</button>
      </div>
      {cat === 'Motion' && !q && <MotionHead st={st} />}
      {(cat === 'Signature' || cat === 'Alle') && !q && <div className="as-sig-head"><h2>RØK1N Signature Collection</h2><p>Handgestaltete Lichtkompositionen für deinen Arbeitsplatz – jede Szene mit eigener Wirkung auf Wand, Gehäuse, Tastatur und Mauspad. Eine Karte öffnet die Präsentation im digitalen Zwilling – alles nur virtuell, bis du „Szene anwenden“ wählst.</p></div>}
      <div className="as-scroll" style={{ flex: 1 }}><SceneCards st={st} q={q} cat={cat} onEdit={onEdit} /></div>
    </div>
  );
}

export function SceneCards({ st, q = '', cat = 'Alle', compact, onEdit }: { st: AmbientState; q?: string; cat?: Cat; compact?: boolean; onEdit?: () => void }) {
  const s = st.settings;
  const live = st.scenes.find(x => x.id === LIVE_ID);
  const activeId = s.activeScene === LIVE_ID ? live?.origin : s.activeScene;
  let list = st.scenes.filter(x => x.id !== LIVE_ID);
  if (q.trim()) { /* Suche über alle Kategorien */ }
  else if (cat === 'Favoriten') list = list.filter(x => s.favoriteScenes.includes(x.id));
  else if (cat === 'Zuletzt') list = s.recentScenes.map(id => list.find(x => x.id === id)).filter(Boolean) as AmbientScene[];
  else if (cat !== 'Alle') list = list.filter(x => catOf(x) === cat);
  else if (!compact) {   // Alle: Signature Collection zuerst, darunter die übrigen Szenen
    const sig = list.filter(x => x.category === 'Signature'), mo = list.filter(x => x.category === 'Motion'), rest = list.filter(x => x.category !== 'Signature' && x.category !== 'Motion');
    const card = (sc: AmbientScene) => <SceneCard key={sc.id} st={st} sc={sc} active={activeId === sc.id} modified={activeId === sc.id && s.activeScene === LIVE_ID} scheme={activeId === sc.id && s.activeScene === LIVE_ID ? live?.scheme ?? null : null} onEdit={onEdit} />;
    if (sig.length && rest.length) return <><div className="as-cards as-covers">{sig.map(card)}</div>
      {mo.length > 0 && <><MotionHead st={st} section /><div className="as-cards as-covers">{mo.map(card)}</div></>}
      <h3 className="as-gal-sec">Weitere Szenen</h3><div className="as-cards as-covers">{rest.map(card)}</div></>;
  }
  if (q.trim()) { const n = q.trim().toLowerCase(); list = list.filter(x => x.name.toLowerCase().includes(n) || (x.description ?? '').toLowerCase().includes(n) || catOf(x).toLowerCase().includes(n)); }
  if (!list.length) return <div className="as-empty"><b>Keine Szene gefunden</b><span className="sm">{cat === 'Favoriten' ? 'Mit ★ auf einer Szene landet sie hier und in der Leiste unter der Vorschau.' : 'Anderen Suchbegriff oder eine andere Kategorie probieren.'}</span></div>;
  return <div className={`as-cards${compact ? '' : ' as-covers'}`}>{list.map(sc => <SceneCard key={sc.id} st={st} sc={sc} active={activeId === sc.id} modified={activeId === sc.id && s.activeScene === LIVE_ID} scheme={activeId === sc.id && s.activeScene === LIVE_ID ? live?.scheme ?? null : null} compact={compact} onEdit={onEdit} />)}</div>;
}

/** Cover-Artwork: eigenes Motiv je Signature-Szene, für alle anderen eine aus der Palette erzeugte Komposition */
export const coverOf = (sc: AmbientScene, big = false) => sc.id.startsWith('sig-') || (sc.builtin && sc.id.startsWith('motion-')) ? `./covers/${sc.id}${big ? '' : '-s'}.webp` : autoCover(sc);
/** animiertes Cover (nur Motion Collection), wird erst beim Überfahren geladen */
export const animCoverOf = (sc: AmbientScene) => sc.builtin && sc.id.startsWith('motion-') ? `./covers/${sc.id}-a.webp` : null;
const reducedMotionUi = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Kopf der Motion Collection mit Hinweis auf reduzierte Bewegung und Reaktionen */
function MotionHead({ st, section }: { st: AmbientState; section?: boolean }) {
  const s = st.settings;
  return (
    <div className={`as-sig-head${section ? ' as-mo-sec' : ''}`}>
      <h2>RØK1N Motion Collection</h2>
      <p>Lichtchoreografien mit Phasen, Ruhepausen, räumlicher Ausbreitung und kontrolliertem Zufall – live für deine Geräte berechnet, keine Videos. Jede Szene hat einen Dynamik-Regler (Calm, Balanced, Intense). Keine Stroboskopeffekte.</p>
      <div className="as-row wrap" style={{ gap: 8, marginTop: 8 }}>
        <TogLabel on={!!s.reducedMotion} onChange={v => void ambient.post('/api/ambient/settings', { reducedMotion: v })} label="Reduzierte Bewegung" hint={s.reducedMotion ? 'Motion-Szenen zeigen nur langsame, ortsfeste Farbübergänge.' : 'Volle Choreografien. Einschalten, wenn Bewegung stört.'} />
        {s.reactionsEnabled && <span className="as-badge">Reaktionen aktiv</span>}
      </div>
    </div>
  );
}
const autoCache = new Map<string, string>();
function autoCover(sc: AmbientScene): string {
  const pal = scenePalette(sc); const key = sc.id + pal.join('') + sc.layers.map(l => l.effect).join();
  const hit = autoCache.get(key); if (hit) return hit;
  const W = 640, H = 360; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!;
  let seed = 0; for (const ch of key) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  g.fillStyle = '#04060a'; g.fillRect(0, 0, W, H);
  const cols = pal.length ? pal : ['#2a3a4a'];
  const fx = sc.layers.map(l => l.effect);
  g.globalCompositeOperation = 'lighter';
  // weiche Lichtfelder
  for (let i = 0; i < 5; i++) { const x = W * (0.2 + rnd() * 0.7), y = H * (0.2 + rnd() * 0.5), r = W * (0.25 + rnd() * 0.35); const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, cols[i % cols.length] + '55'); gr.addColorStop(1, '#00000000'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
  // Motiv nach Effektart: Wellen, Punkte, Raster oder Strahlen
  const kind = fx.some(e => /wave|gradient|aurora|plasma|spatial/.test(e)) ? 'wave' : fx.some(e => /twinkle|stars|matrix/.test(e)) ? 'dots' : fx.some(e => /grid|scanner/.test(e)) ? 'grid' : fx.some(e => /audio|reactor|pulse|warp/.test(e)) ? 'rays' : 'wave';
  g.lineCap = 'round';
  if (kind === 'wave') for (let i = 0; i < 7; i++) { const y0 = H * (0.35 + i * 0.05), a = 18 + rnd() * 30, f = 0.008 + rnd() * 0.01, ph = rnd() * 6; g.strokeStyle = cols[i % cols.length] + 'cc'; g.lineWidth = 1 + (i % 3); g.shadowColor = cols[i % cols.length]; g.shadowBlur = 18; g.beginPath(); for (let x = -10; x <= W + 10; x += 8) { const y = y0 + Math.sin(x * f + ph) * a + Math.sin(x * f * 2.3 + ph * 2) * a * 0.3; x < 0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); }
  if (kind === 'dots') for (let i = 0; i < 70; i++) { const x = rnd() * W, y = rnd() * H, r = 0.6 + rnd() * rnd() * 5; g.fillStyle = cols[i % cols.length]; g.shadowColor = cols[i % cols.length]; g.shadowBlur = 10; g.globalAlpha = 0.3 + rnd() * 0.7; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  if (kind === 'grid') { const hz = H * 0.42; g.strokeStyle = cols[0] + '99'; g.lineWidth = 1; g.shadowColor = cols[0]; g.shadowBlur = 8; for (let i = -12; i <= 12; i++) { g.beginPath(); g.moveTo(W / 2 + i * 8, hz); g.lineTo(W / 2 + i * 70, H); g.stroke(); } for (let k = 1; k < 9; k++) { const y = hz + (H - hz) * Math.pow(k / 9, 1.8); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); } }
  if (kind === 'rays') { const cx = W * 0.6, cy = H * 0.45; for (let i = 0; i < 48; i++) { const a = rnd() * Math.PI * 2, l = W * (0.2 + rnd() * 0.6); g.strokeStyle = cols[i % cols.length] + '99'; g.lineWidth = 1 + rnd() * 1.5; g.shadowColor = cols[i % cols.length]; g.shadowBlur = 12; g.beginPath(); g.moveTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30); g.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l); g.stroke(); } }
  g.globalAlpha = 1; g.shadowBlur = 0; g.globalCompositeOperation = 'source-over';
  const vg = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7); vg.addColorStop(0, '#00000000'); vg.addColorStop(1, '#000000cc'); g.fillStyle = vg; g.fillRect(0, 0, W, H);
  const url = c.toDataURL('image/jpeg', 0.88); autoCache.set(key, url); return url;
}
/** Bewegungscharakter der Szene für die Hover-Animation des Covers (nur Darstellung, nie Hardware) */
export function motionOf(sc: AmbientScene): string {
  const fx = sc.layers.filter(l => l.enabled !== false).map(l => l.effect);
  const has = (re: RegExp) => fx.some(e => re.test(e));
  if (has(/^screen-/)) return 'screen';
  if (has(/^telemetry$/)) return 'heat';
  if (has(/^audio-|reactor|^pulse$|warp/)) return 'pulse';
  if (has(/twinkle|stars|matrix/)) return 'twinkle';
  if (has(/scanner|comet|spatial-sweep|grid/)) return 'sweep';
  if (has(/wave|gradient|aurora|plasma|frost|fan-ring|rainbow|spectrum/)) return 'flow';
  if (has(/breathing|golden/)) return 'breathe';
  return 'still';
}
/** tatsächliche Farben der Szene (aus den Ebenen), höchstens fünf */
export function scenePalette(sc: AmbientScene): string[] {
  const out: string[] = [];
  for (const l of sc.layers) {
    const cs = l.effect === 'telemetry' ? (l.stops ?? []).map(s => s.color) : l.effect === 'rainbow' || l.effect === 'spectrum' ? ['#FF0040', '#FFD000', '#00FF80', '#00A0FF', '#A040FF'] : l.colors;
    for (const c of cs) { const u = c.toUpperCase(); const n = parseInt(u.slice(1), 16); const lum = ((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255); if (lum > 40 && !out.includes(u)) out.push(u); }
  }
  return out.slice(0, 5);
}

function SceneCard({ st, sc, active, modified, scheme, compact, onEdit }: { st: AmbientState; sc: AmbientScene; active: boolean; modified: boolean; scheme?: string | null; compact?: boolean; onEdit?: () => void }) {
  const fav = st.settings.favoriteScenes.includes(sc.id);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [pv, setPv] = useState(false); const [hover, setHover] = useState(false); const anim = animCoverOf(sc);
  const id = IDENTITY[sc.id];
  const activate = () => void ambient.post('/api/ambient/scene', { id: sc.id });
  const open = () => compact ? activate() : setPv(true);
  const pal = scenePalette(sc);
  const favBtn = <button className={`as-icon sm star${fav ? ' on' : ''}`} aria-pressed={fav} title={fav ? 'Aus Favoriten entfernen' : 'Zu Favoriten'} aria-label={fav ? 'Aus Favoriten entfernen' : 'Zu Favoriten'}
    onClick={e => { e.stopPropagation(); void ambient.post('/api/ambient/favorite', { id: sc.id, on: !fav }); }}>{fav ? <I.starFill /> : <I.star />}</button>;
  const moreBtn = <button className="as-icon sm" aria-label={`Weitere Aktionen für ${sc.name}`} title="Weitere Aktionen" onClick={e => { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu({ x: r.right, y: r.bottom }); }}><I.more /></button>;
  const badge = active && <span className="as-badge active">{scheme ? `Aktiv · ${scheme}` : modified ? 'Aktiv · angepasst' : 'Aktiv'}</span>;
  if (compact) return (
    <div className={`as-card${active ? ' on' : ''}`} role="button" tabIndex={0} aria-pressed={active} aria-label={`Szene ${sc.name}`} onClick={open} onKeyDown={e => e.key === 'Enter' && open()}
      onContextMenu={e => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}>
      <div className="as-card-art"><img className="as-card-shot" src={coverOf(sc)} alt="" draggable={false} /><div className="as-card-flag">{badge}</div></div>
      <div className="as-card-body"><div className="as-grow"><h3>{sc.name}{scheme && <span className="as-scheme-name"> in {scheme}</span>}</h3>{active && <div style={{ marginTop: 10 }}><SchemePicker st={st} size={20} /></div>}</div>{favBtn}{moreBtn}</div>
      {menu && <SceneMenu sc={sc} at={menu} onClose={() => setMenu(null)} onEdit={onEdit} />}
    </div>
  );
  return (
    <div className={`as-card as-cover${active ? ' on' : ''}`} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} data-motion={anim ? 'still' : motionOf(sc)} style={{ ['--c1' as string]: pal[0] ?? '#00E5FF', ['--c2' as string]: pal[1] ?? pal[0] ?? '#8A5CFF' }} role="button" tabIndex={0} aria-pressed={active} aria-label={`Szene ${sc.name} öffnen`} onClick={open} onKeyDown={e => e.key === 'Enter' && open()}
      onContextMenu={e => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}>
      <div className="as-cover-art">
        <img src={coverOf(sc)} alt="" draggable={false} loading="lazy" />
        {anim && hover && !reducedMotionUi() && <img className="as-cover-anim" src={anim} alt="" draggable={false} />}
        <span className="as-cover-fx" aria-hidden="true" />
        <span className="as-cover-sheen" aria-hidden="true" />
        <div className="as-cover-top">{badge}{!sc.builtin && <span className="as-badge">Eigene</span>}<span className="as-grow" />{favBtn}{moreBtn}</div>
        <div className="as-cover-foot">
          <div className="as-grow" style={{ minWidth: 0 }}>
            <h3>{sc.name}{scheme && <span className="as-scheme-name"> in {scheme}</span>}</h3>
            <p>{scheme ? (id?.neutral ?? id?.line ?? sc.description) : id?.line ?? sc.description ?? `${sc.layers.length} Ebenen`}</p>
          </div>
          <span className="as-cover-pal" aria-label="Farben der Szene">{pal.map(c => <i key={c} style={{ background: c }} />)}</span>
        </div>
        <div className="as-cover-act">
          <button className="as-btn sm pri" onClick={e => { e.stopPropagation(); activate(); }}>{active ? 'Aktiv' : 'Anwenden'}</button>
          <button className="as-btn sm" aria-label={`Vorschau von ${sc.name}`} onClick={e => { e.stopPropagation(); setPv(true); }}><I.play />Vorschau</button>
        </div>
      </div>
      {active && <div className="as-cover-scheme" onClick={e => e.stopPropagation()}><SchemePicker st={st} size={22} /></div>}
      {menu && <SceneMenu sc={sc} at={menu} onClose={() => setMenu(null)} onEdit={onEdit} />}
      {pv && createPortal(<ScenePreview st={st} sc={sc} onClose={() => setPv(false)} />, document.body)}
    </div>
  );
}

function SceneMenu({ sc, at, onClose, onEdit }: { sc: AmbientScene; at: { x: number; y: number }; onClose: () => void; onEdit?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [rename, setRename] = useState(false);
  const [name, setName] = useState(sc.name);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    setTimeout(() => document.addEventListener('mousedown', h)); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [onClose]);
  const x = Math.min(at.x - 210, window.innerWidth - 230), y = Math.min(at.y + 6, window.innerHeight - 280);
  const act = (fn: () => unknown) => (e: React.MouseEvent) => { e.stopPropagation(); void fn(); onClose(); };
  return createPortal(
    <div ref={ref} className="as as-menu" style={{ position: 'fixed', left: Math.max(8, x), top: y, right: 'auto', bottom: 'auto' }} onClick={e => e.stopPropagation()} role="menu">
      {rename ? (
        <form className="as-col" style={{ padding: 6 }} onSubmit={e => { e.preventDefault(); void saveScene({ ...sc, name: name.trim() || sc.name }, false); onClose(); }}>
          <input className="as-input" autoFocus value={name} maxLength={40} onChange={e => setName(e.target.value)} aria-label="Neuer Name" />
          <button className="as-btn pri sm" type="submit">Umbenennen</button>
        </form>
      ) : <>
        <button role="menuitem" onClick={act(async () => { await ambient.post('/api/ambient/scene', { id: sc.id }); onEdit?.(); })}><I.sliders />Im Effekt-Labor bearbeiten</button>
        <button role="menuitem" onClick={act(() => saveScene({ ...structuredClone(sc), id: '', builtin: false, origin: null, category: 'Eigene', name: `${sc.name} (Kopie)` }, false))}><I.copy />Duplizieren</button>
        {!sc.builtin && <button role="menuitem" onClick={e => { e.stopPropagation(); setRename(true); }}><I.edit />Umbenennen</button>}
        <button role="menuitem" onClick={act(() => exportScene(sc))}><I.download />Exportieren</button>
        {!sc.builtin && <><hr /><button role="menuitem" className="danger" onClick={act(() => api.del<AmbientState>(`/api/ambient/scenes/${sc.id}`).then(s => ambient.set(s)))}><I.trash />Löschen</button></>}
      </>}
    </div>, document.body);
}

/** Farbschema-Auswahl für die aktive Szene: ein Klick färbt alles um, „Original“ setzt zurück. */
export function SchemePicker({ st, size = 26, label }: { st: AmbientState; size?: number; label?: boolean }) {
  const live = st.scenes.find(x => x.id === LIVE_ID && st.settings.activeScene === LIVE_ID);
  const cur = live?.scheme ?? null;
  const [err, setErr] = useState<string>();
  // bewusst eine Funktion, keine Komponente: sonst baut React die Knöpfe bei jedem Live-Update neu auf und Klicks gehen verloren
  const dot = (name: string, cols: string[] | null) => {
    const on = cols ? cur === name : !cur;
    return (
      <button key={name} className="as-scheme" aria-pressed={on} title={name} aria-label={`Farbschema ${name}`} style={{ width: size, height: size, background: cols ? `conic-gradient(${[...cols, cols[0]].join(',')})` : 'conic-gradient(#555, #999, #555)' }}
        onClick={e => { e.stopPropagation(); setErr(undefined); applyScheme(cols ? name : null, cols).catch((x: unknown) => setErr(`Farbschema konnte nicht angewendet werden: ${x instanceof Error ? x.message : String(x)}`)); }}>
        {!cols && <span>↺</span>}
      </button>
    );
  };
  // Szenen, deren Farben von Bildschirm, Temperaturen oder dem Regenbogen kommen, lassen sich nicht umfärben
  const curScene = live ?? st.scenes.find(x => x.id === st.settings.activeScene);
  const NOCOLOR = new Set(['telemetry', 'paint', 'off', 'alert', 'screen-ambient', 'screen-average', 'rainbow', 'spectrum']);
  const recolorable = !curScene || curScene.layers.some(l => l.enabled !== false && !NOCOLOR.has(l.effect) && l.colors.length > 0);
  if (!recolorable && !cur) return (
    <div className="as-schemes" role="note">
      {label && <span className="as-sw-lbl" style={{ width: 'auto', marginRight: 4 }}>Farben</span>}
      <span className="fnt xs">{curScene?.layers.some(l => l.effect.startsWith('screen-')) ? 'Farben kommen vom Bildschirm – Farbschemas gelten hier nicht' : curScene?.layers.some(l => l.effect === 'telemetry') ? 'Farben zeigen Temperaturen – Farbschemas gelten hier nicht' : 'Diese Szene hat keine eigenen Farben zum Umfärben'}</span>
    </div>
  );
  return (
    <div className="as-schemes" role="group" aria-label="Farbschema">
      {label && <span className="as-sw-lbl" style={{ width: 'auto', marginRight: 4 }}>Farben</span>}
      {dot('Original', null)}
      {SCHEMES.map(([n, c]) => dot(n, c))}
      {err && <span className="as-badge warn" role="alert" style={{ flexBasis: '100%' }}>{err}</span>}
    </div>
  );
}

type Solo = 'all' | 'wall' | 'case' | 'kb' | 'mat';
const SOLO: [Solo, string][] = [['all', 'Alle'], ['wall', 'Wand'], ['case', 'Gehäuse'], ['kb', 'Tastatur'], ['mat', 'Mauspad']];
/** nur ein Gerät zeigen: alle anderen LEDs der Vorschau dunkel (die Leisten sind Teil des Mainboards) */
function soloFrame(st: AmbientState, f: Record<string, Uint8Array>, solo: Solo): Record<string, Uint8Array> {
  if (solo === 'all') return f;
  const out: Record<string, Uint8Array> = {};
  const strip = new Map<string, number[]>();
  for (const c of st.settings.strips ?? []) { const d = st.devices.find(x => x.id === c.deviceId); const z = d?.zones.find(q => q.name === c.zone); if (z) strip.set(c.deviceId, [...(strip.get(c.deviceId) ?? []), ...Array.from({ length: z.count }, (_, k) => z.start + k)]); }
  for (const [id, buf] of Object.entries(f)) {
    const d = st.devices.find(x => x.id === id); const o = new Uint8Array(buf.length); const sIdx = new Set(strip.get(id) ?? []);
    const keep = (i: number) => solo === 'wall' ? sIdx.has(i) : solo === 'case' ? !!d?.inCase && !sIdx.has(i) : solo === 'kb' ? d?.type === 'Keyboard' || d?.type === 'Keypad' : d?.type === 'Mousemat';
    for (let i = 0; i < buf.length / 3; i++) if (keep(i)) { o[i * 3] = buf[i * 3]; o[i * 3 + 1] = buf[i * 3 + 1]; o[i * 3 + 2] = buf[i * 3 + 2]; }
    out[id] = o;
  }
  return out;
}

/** Szenenpräsentation: vom Cover-Artwork zum echten digitalen Zwilling. Alles virtuell – erst „Szene anwenden“ ändert die Hardware. */
function ScenePreview({ st, sc, onClose }: { st: AmbientState; sc: AmbientScene; onClose: () => void }) {
  const desk = useTwinPkg('desk');
  const [bright, setBright] = useState(sc.brightness); const [speed, setSpeed] = useState(1); const [solo, setSolo] = useState<Solo>('all');
  const isMotion = sc.layers.some(l => l.effect.startsWith('motion-') || l.effect === 'choreo'); const keyFx = sc.layers.some(l => l.effect === 'motion-midas' || l.effect === 'motion-sentience');
  const [dyn, setDyn] = useState<Dynamics>(() => (sc.layers.find(l => l.effect.startsWith('motion-'))?.dynamics as Dynamics) ?? 'balanced');
  const [frame, setFrame] = useState<Record<string, Uint8Array> | null>(null); const [reveal, setReveal] = useState(false);
  const box = useRef<HTMLDivElement>(null); const [full, setFull] = useState(false);
  const mod = useMemo(() => ({ ...sc, brightness: bright, layers: sc.layers.map(l => ({ ...l, speed: l.speed * speed, ...(l.effect.startsWith('motion-') ? { dynamics: dyn } : {}) })) }), [sc, bright, speed, dyn]);
  useEffect(() => {
    let alive = true; let t = 2; const timers: number[] = [];
    const batch = async () => {
      if (!alive) return;
      const ts = Array.from({ length: 8 }, (_, k) => t + k * 0.125); t += 1;
      try {
        const r = await api.post<{ frames: Record<string, string>[] }>('/api/ambient/sceneframe', { scene: mod, t: ts });
        r.frames.forEach((f, k) => timers.push(window.setTimeout(() => alive && setFrame(decodeFrame(f)), k * 125)));
      } catch { /* Vorschau pausiert */ }
      timers.push(window.setTimeout(() => void batch(), 1000));
    };
    void batch();
    return () => { alive = false; timers.forEach(clearTimeout); };
  }, [mod]);
  useEffect(() => { if (frame && !reveal) { const t = window.setTimeout(() => setReveal(true), 700); return () => clearTimeout(t); } }, [frame, reveal]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && !document.fullscreenElement && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void box.current?.requestFullscreen?.(); };
  const apply = async () => {
    await ambient.post('/api/ambient/scene', { id: sc.id });
    const dynChanged = isMotion && sc.layers.some(l => l.effect.startsWith('motion-') && (l.dynamics ?? 'balanced') !== dyn);
    if (Math.abs(bright - sc.brightness) > 0.005 || Math.abs(speed - 1) > 0.005 || dynChanged) liveEdit(s => ({ ...s, brightness: bright, layers: s.layers.map(l => ({ ...l, speed: l.speed * speed, ...(l.effect.startsWith('motion-') ? { dynamics: dyn } : {}) })) }));
    if (document.fullscreenElement) void document.exitFullscreen();
    onClose();
  };
  const pal = scenePalette(sc); const shown = frame ? soloFrame(st, frame, solo) : null;
  return (
    <div className="as as-modal-bg" role="dialog" aria-label={`Vorschau ${sc.name}`} onClick={onClose}>
      <div className={`as-scpv${full ? ' full' : ''}`} ref={box} onClick={e => e.stopPropagation()}>
        <div className="as-scpv-stage">
          {shown && <TwinPhoto st={st} pkg={desk.pkg} label={`Vorschau ${sc.name} im digitalen Zwilling`} fill frame={shown} />}
          <img className={`as-scpv-cover${reveal ? ' gone' : ''}`} src={coverOf(sc, true)} alt="" />
          <div className="as-scpv-title"><span>RØK1N {sc.category === 'Signature' ? 'Signature Collection' : sc.category === 'Motion' ? 'Motion Collection' : 'Szene'}</span><h2>{sc.name}</h2></div>
          <span className="as-badge as-scpv-flag">Nur Vorschau · deine Beleuchtung bleibt unverändert</span>
          <button className="as-btn sm as-scpv-fs" onClick={toggleFull}>{full ? 'Vollbild verlassen' : 'Vollbild'}</button>
        </div>
        <div className="as-scpv-side">
          <div><p className="mut sm" style={{ margin: 0 }}>{sc.description}</p>
            {pal.length > 0 && <div className="as-scpv-pal" aria-label="Farbpalette der Szene">{pal.map(c => <span key={c}><i style={{ background: c }} />{c}</span>)}</div>}</div>
          {isMotion && <div className="as-col" style={{ gap: 6 }}><span className="fnt xs">Dynamik</span>
            <div className="as-row wrap" style={{ gap: 6 }} role="group" aria-label="Dynamik">{([['calm', 'Calm'], ['balanced', 'Balanced'], ['intense', 'Intense']] as const).map(([k, lb]) => <button key={k} className="as-pill" aria-pressed={dyn === k} onClick={() => setDyn(k)}>{lb}</button>)}</div>
            <span className="fnt xs">{dyn === 'calm' ? 'Ruhig und atmosphärisch, lange Ruhephasen.' : dyn === 'balanced' ? 'Abwechslungsreich und harmonisch.' : 'Schneller und komplexer – ohne Stroboskop.'}{st.settings.reducedMotion ? ' Reduzierte Bewegung ist eingeschaltet – die Vorschau zeigt die ruhige Fassung.' : ''}</span></div>}
          {keyFx && <p className="fnt xs">In der Vorschau werden Tastendrücke simuliert. Auf deinem PC reagiert die Szene auf echte Tastendrücke (Einstellung „Tastendrücke auswerten“).</p>}
          <Slider label="Helligkeit" value={Math.round(bright * 100)} min={5} max={100} fmt={v => `${v} %`} onChange={v => setBright(v / 100)} />
          <Slider label="Effektgeschwindigkeit" value={Math.round(speed * 100)} min={25} max={300} step={5} fmt={v => `${v} %`} onChange={v => setSpeed(v / 100)} />
          <div className="as-col" style={{ gap: 6 }}><span className="fnt xs">Gerät einzeln ansehen</span>
            <div className="as-row wrap" style={{ gap: 6 }} role="group" aria-label="Gerät einzeln ansehen">{SOLO.map(([k, l]) => <button key={k} className="as-pill" aria-pressed={solo === k} onClick={() => setSolo(k)}>{l}</button>)}</div></div>
          <div className="as-col" style={{ gap: 6 }}><span className="fnt xs">Darstellung</span><PreviewProfilePicker /></div>
          <p className="fnt xs">Einzelne Geräte passt du nach dem Anwenden im Studio an. Dauerhaft wird eine Anpassung mit „Als neue Szene speichern“ oder „Duplizieren“.</p>
          <span className="as-grow" />
          <div className="as-row" style={{ gap: 8 }}><button className="as-btn ghost" onClick={onClose}>Schließen</button><span className="as-grow" /><button className="as-btn pri" onClick={() => void apply()}>Szene anwenden</button></div>
        </div>
      </div>
    </div>
  );
}
