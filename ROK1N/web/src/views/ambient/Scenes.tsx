import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { ambient, applyScheme, LIVE_ID, newLayer, saveScene, SCHEMES, type AmbientScene, type AmbientState } from '../../lib/ambient';
import { I } from './icons';
import { MiniRig } from './ui';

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
const CATS = ['Alle', 'Favoriten', 'Zuletzt', 'Gaming', 'Atmosphäre', 'Minimal', 'Daten', 'Eigene'] as const;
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
      <div className="as-scroll" style={{ flex: 1 }}><SceneCards st={st} q={q} cat={cat} onEdit={onEdit} /></div>
    </div>
  );
}

export function SceneCards({ st, q = '', cat = 'Alle', compact, onEdit }: { st: AmbientState; q?: string; cat?: Cat; compact?: boolean; onEdit?: () => void }) {
  const s = st.settings;
  const live = st.scenes.find(x => x.id === LIVE_ID);
  const activeId = s.activeScene === LIVE_ID ? live?.origin : s.activeScene;
  let list = st.scenes.filter(x => x.id !== LIVE_ID);
  if (cat === 'Favoriten') list = list.filter(x => s.favoriteScenes.includes(x.id));
  else if (cat === 'Zuletzt') list = s.recentScenes.map(id => list.find(x => x.id === id)).filter(Boolean) as AmbientScene[];
  else if (cat !== 'Alle') list = list.filter(x => catOf(x) === cat);
  if (q.trim()) { const n = q.trim().toLowerCase(); list = list.filter(x => x.name.toLowerCase().includes(n) || (x.description ?? '').toLowerCase().includes(n) || catOf(x).toLowerCase().includes(n)); }
  if (!list.length) return <div className="as-empty"><b>Keine Szene gefunden</b><span className="sm">{cat === 'Favoriten' ? 'Mit ★ auf einer Szene landet sie hier und in der Leiste unter der Vorschau.' : 'Anderen Suchbegriff oder eine andere Kategorie probieren.'}</span></div>;
  return <div className="as-cards">{list.map(sc => <SceneCard key={sc.id} st={st} sc={sc} active={activeId === sc.id} modified={activeId === sc.id && s.activeScene === LIVE_ID} scheme={activeId === sc.id && s.activeScene === LIVE_ID ? live?.scheme ?? null : null} compact={compact} onEdit={onEdit} />)}</div>;
}

function SceneCard({ st, sc, active, modified, scheme, compact, onEdit }: { st: AmbientState; sc: AmbientScene; active: boolean; modified: boolean; scheme?: string | null; compact?: boolean; onEdit?: () => void }) {
  const fav = st.settings.favoriteScenes.includes(sc.id);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const id = IDENTITY[sc.id];
  const activate = () => void ambient.post('/api/ambient/scene', { id: sc.id });
  return (
    <div className={`as-card${active ? ' on' : ''}`} role="button" tabIndex={0} aria-pressed={active} aria-label={`Szene ${sc.name}`} onClick={activate} onKeyDown={e => e.key === 'Enter' && activate()}
      onContextMenu={e => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}>
      <div className="as-card-art">
        <MiniRig mkey={`s:${modified ? LIVE_ID : sc.id}`} />
        {id && id.tint !== 'none' && <span className="tint" style={{ background: id.tint }} />}
        <div className="as-card-flag">
          {active && <span className="as-badge active">{scheme ? `Aktiv · ${scheme}` : modified ? 'Aktiv · angepasst' : 'Aktiv'}</span>}
          {!sc.builtin && <span className="as-badge">Eigene</span>}
        </div>
      </div>
      <div className="as-card-body">
        <div className="as-grow"><h3>{sc.name}{scheme && <span className="as-scheme-name"> in {scheme}</span>}</h3>{!compact && <p>{scheme ? (id?.neutral ?? id?.line ?? sc.description) : id?.line ?? sc.description ?? `${sc.layers.length} Ebenen`}</p>}
          {active && <div style={{ marginTop: 10 }}><SchemePicker st={st} size={compact ? 20 : 24} /></div>}</div>
        <button className={`as-icon sm star${fav ? ' on' : ''}`} aria-pressed={fav} title={fav ? 'Aus Favoriten entfernen' : 'Zu Favoriten'} aria-label={fav ? 'Aus Favoriten entfernen' : 'Zu Favoriten'}
          onClick={e => { e.stopPropagation(); void ambient.post('/api/ambient/favorite', { id: sc.id, on: !fav }); }}>{fav ? <I.starFill /> : <I.star />}</button>
        <button className="as-icon sm" aria-label={`Weitere Aktionen für ${sc.name}`} title="Weitere Aktionen" onClick={e => { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu({ x: r.right, y: r.bottom }); }}><I.more /></button>
      </div>
      {menu && <SceneMenu sc={sc} at={menu} onClose={() => setMenu(null)} onEdit={onEdit} />}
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
