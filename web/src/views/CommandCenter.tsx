import { useCallback, useEffect, useMemo, useState } from 'react';
import { DetailDrawer } from '../components/DetailDrawer';
import { WidgetGrid } from '../widgets/WidgetGrid';
import { WIDGETS } from '../widgets/registry';
import { addWidget, profileForAspect, validateProfile, type LayoutProfile } from '../widgets/layout';
import { DEFAULT_PROFILES } from '../widgets/defaults';
import { screenKey, ui, useUi } from '../lib/ui';
import { downloadText } from '../lib/api';
import { Icon } from '../components/Icons';
import { sfx } from '../lib/sound';
import { enterImmersive } from './Immersive';

export function useActiveProfile(): [LayoutProfile, (p: LayoutProfile) => void] {
  const u = useUi();
  const [aspect, setAspect] = useState(innerWidth / Math.max(1, innerHeight));
  useEffect(() => { const f = () => setAspect(innerWidth / Math.max(1, innerHeight)); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  const id = u.screenBindings[screenKey()] ?? (u.activeProfile === 'auto' ? profileForAspect(aspect) : u.activeProfile);
  const profile = u.profiles.find(p => p.id === id) ?? u.profiles[0];
  const set = (p: LayoutProfile) => ui.set(cur => ({ profiles: cur.profiles.map(x => (x.id === p.id ? p : x)) }));
  return [profile, set];
}

export function CommandCenter({ cinema = false }: { cinema?: boolean }) {
  const u = useUi();
  const [profile, setProfile] = useActiveProfile();
  const [edit, setEdit] = useState(false);
  const [msg, setMsg] = useState<string>();
  const [detail, setDetail] = useState<string | null>(null);
  const closeDetail = useCallback(() => setDetail(null), []);
  useEffect(() => { if (msg) { const t = setTimeout(() => setMsg(undefined), 2600); return () => clearTimeout(t); } }, [msg]);
  const bound = u.screenBindings[screenKey()];

  const actions = useMemo(() => ({
    select(id: string) { ui.set({ activeProfile: id }); sfx.nav(); },
    duplicate() {
      const copy: LayoutProfile = { ...structuredClone(profile), id: `p-${Date.now().toString(36)}`, name: `${profile.name} (Kopie)`, builtin: false };
      ui.set(c => ({ profiles: [...c.profiles, copy], activeProfile: copy.id })); setMsg('Profil dupliziert');
    },
    rename() {
      const name = prompt('Name des Profils', profile.name);
      if (name?.trim()) setProfile({ ...profile, name: name.trim().slice(0, 40) });
    },
    remove() {
      if (profile.builtin) return;
      if (!confirm(`Profil „${profile.name}“ löschen?`)) return;
      ui.set(c => ({ profiles: c.profiles.filter(p => p.id !== profile.id), activeProfile: 'auto' }));
    },
    reset() {
      const def = DEFAULT_PROFILES.find(p => p.id === profile.id);
      if (def && confirm('Standardlayout wiederherstellen?')) setProfile(structuredClone(def));
    },
    exportIt() { downloadText(`rok1n-layout-${profile.id}.json`, JSON.stringify(profile, null, 2)); },
    importIt() {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = async () => {
        try {
          const data = JSON.parse(await inp.files![0].text());
          const list = Array.isArray(data) ? data : [data];
          const valid = list.filter(validateProfile).map(p => ({ ...p, id: `p-${Math.random().toString(36).slice(2, 9)}`, builtin: false, widgets: p.widgets.filter(w => WIDGETS.some(d => d.type === w.type)) }));
          if (!valid.length) { setMsg('Datei enthält kein gültiges Layout'); return; }
          ui.set(c => ({ profiles: [...c.profiles, ...valid], activeProfile: valid[0].id }));
          setMsg(`${valid.length} Layout(s) importiert`);
        } catch { setMsg('Datei konnte nicht gelesen werden'); }
      };
      inp.click();
    },
    bind() {
      const k = screenKey();
      ui.set(c => { const b = { ...c.screenBindings }; if (b[k] === profile.id) delete b[k]; else b[k] = profile.id; return { screenBindings: b }; });
      setMsg(bound === profile.id ? 'Bindung an diesen Bildschirm entfernt' : `„${profile.name}“ wird auf ${k} automatisch verwendet`);
    },
    add(type: string) {
      const d = WIDGETS.find(w => w.type === type)!;
      const next = addWidget(profile, type, d.defW, d.defH);
      if (next) { const w = next.widgets[next.widgets.length - 1]; if (type === 'gauge') w.config = { metric: 'cpu.temp' }; if (type === 'chart') w.config = { metrics: ['cpu.temp', 'gpu.temp'], window: 300 }; setProfile(next); sfx.confirm(); }
      else setMsg('Kein freier Platz – Widget verkleinern oder entfernen');
    },
  }), [profile, bound, setProfile]);

  return (
    <div className={`cc ${cinema ? 'cinema' : ''}`}>
      <WidgetGrid profile={profile} edit={edit} onChange={setProfile} onOpen={cinema ? undefined : t => { setDetail(t); sfx.nav(); }} />
      <DetailDrawer type={detail} onClose={closeDetail} />
      {!cinema && (
        <div className={`cc-tools statics ${edit ? 'open' : ''}`}>
          <select className="input" value={u.screenBindings[screenKey()] ? profile.id : u.activeProfile} onChange={e => actions.select(e.target.value)} aria-label="Layout-Profil">
            <option value="auto">Automatisch ({profile.name})</option>
            {u.profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className={`btn sm ${edit ? 'primary' : 'ghost'}`} onClick={() => { setEdit(e => !e); sfx.toggle(!edit); }}><Icon.edit />{edit ? 'Fertig' : 'Anpassen'}</button>
          <button className="btn sm ghost" onClick={enterImmersive} title="Immersive Mode: Vollbild ohne Navigation (F11)"><Icon.cinema />Immersive</button>
        </div>
      )}
      {edit && (
        <div className="editor">
          <div className="editor-col">
            <span className="lbl">Widget hinzufügen</span>
            <div className="palette">{WIDGETS.map(w => <button key={w.type} className="btn sm ghost" title={w.description} onClick={() => actions.add(w.type)}><Icon.plus />{w.name}</button>)}</div>
          </div>
          <div className="editor-col">
            <span className="lbl">Profil „{profile.name}“ · Raster {profile.cols}×{profile.rows}</span>
            <div className="row">
              <button className="btn sm" onClick={actions.duplicate}>Duplizieren</button>
              <button className="btn sm" onClick={actions.rename}>Umbenennen</button>
              {profile.builtin ? <button className="btn sm" onClick={actions.reset}>Standard wiederherstellen</button> : <button className="btn sm danger" onClick={actions.remove}>Löschen</button>}
              <button className={`btn sm ${bound === profile.id ? 'primary' : ''}`} onClick={actions.bind}>{bound === profile.id ? 'An Bildschirm gebunden' : 'Für diesen Bildschirm verwenden'}</button>
              <button className="btn sm ghost" onClick={actions.exportIt}>Exportieren</button>
              <button className="btn sm ghost" onClick={actions.importIt}>Importieren</button>
            </div>
            <small className="dim">Widgets ziehen zum Verschieben, Ecke unten rechts zum Skalieren. Überlappungen werden verhindert. Änderungen werden automatisch gespeichert.</small>
          </div>
        </div>
      )}
      {msg && <div className="toast">{msg}</div>}
    </div>
  );
}
