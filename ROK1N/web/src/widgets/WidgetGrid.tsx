import { CoreLinks } from '../components/CoreLinks';
import { DETAIL_TYPES } from '../components/DetailDrawer';
import { useRef, useState, type CSSProperties } from 'react';
import { applyMove, removeWidget, type LayoutProfile, type WidgetPlacement } from './layout';
import { WIDGETS, widgetDef, useThrottledSnapshot } from './registry';
import { METRICS } from '../lib/metrics';
import { Icon } from '../components/Icons';
import { sfx } from '../lib/sound';

const SWATCHES = ['', 'var(--a1)', 'var(--a2)', 'var(--a3)', 'var(--ok)', 'var(--hot)', '#FFB020', '#FFFFFF'];

function Cell({ p, profile, edit, onChange, onRemove, gridRef, onOpen }: {
  p: WidgetPlacement; profile: LayoutProfile; edit: boolean; gridRef: React.RefObject<HTMLDivElement | null>;
  onChange: (n: WidgetPlacement) => void; onRemove: () => void; onOpen?: (type: string) => void;
}) {
  const def = widgetDef(p.type);
  const s = useThrottledSnapshot(p.refreshMs ?? 0);
  const [drag, setDrag] = useState<WidgetPlacement | null>(null);
  const [menu, setMenu] = useState(false);
  const start = useRef({ x: 0, y: 0, p });
  const cur = drag ?? p;
  const style: CSSProperties = {
    left: `${(cur.x / profile.cols) * 100}%`, top: `${(cur.y / profile.rows) * 100}%`,
    width: `${(cur.w / profile.cols) * 100}%`, height: `${(cur.h / profile.rows) * 100}%`,
  };

  const begin = (mode: 'move' | 'size') => (e: React.PointerEvent) => {
    if (!edit) return;
    e.preventDefault(); e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY, p };
    const rect = gridRef.current!.getBoundingClientRect();
    const cw = rect.width / profile.cols, ch = rect.height / profile.rows;
    const move = (ev: PointerEvent) => {
      const dx = Math.round((ev.clientX - start.current.x) / cw), dy = Math.round((ev.clientY - start.current.y) / ch);
      const b = start.current.p;
      setDrag(mode === 'move' ? { ...b, x: b.x + dx, y: b.y + dy } : { ...b, w: Math.max(def?.minW ?? 2, b.w + dx), h: Math.max(def?.minH ?? 2, b.h + dy) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      setDrag(d => { if (d) onChange(d); return null; });
      sfx.tick();
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  if (!def) return null;
  return (
    <div className={`cell ${edit ? 'editing' : ''} ${drag ? 'dragging' : ''} ${!edit && onOpen ? 'clickable' : ''}`} style={style} data-widget={p.type}
      {...(!edit && onOpen ? {
        role: 'button', tabIndex: 0, 'aria-label': `${widgetDef(p.type)?.name ?? p.type}: Details öffnen`,
        onClick: (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('button, a, input, select, label')) onOpen(p.type); },
        onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(p.type); },
      } : {})}>
      <div className="cell-in" style={p.color ? ({ '--a1': p.color } as CSSProperties) : undefined}>
        {def.render({ s, config: p.config ?? {}, color: p.color || undefined, w: p.w, h: p.h })}
      </div>
      {edit && (
        <div className="cell-edit" onPointerDown={begin('move')}>
          <div className="cell-bar" onPointerDown={e => e.stopPropagation()}>
            <b>{def.name}</b>
            <span className="dim num">{cur.w}×{cur.h}</span>
            <button className="btn sm ghost" onClick={() => setMenu(m => !m)} aria-label="Widget anpassen"><Icon.settings /></button>
            <button className="btn sm danger" onClick={onRemove} aria-label="Widget entfernen"><Icon.close /></button>
          </div>
          {menu && (
            <div className="cell-menu" onPointerDown={e => e.stopPropagation()}>
              <label className="field"><span>Farbe</span>
                <div className="swatches">{SWATCHES.map(c => <button key={c} className={(p.color ?? '') === c ? 'on' : ''} style={{ background: c || 'transparent' }} title={c || 'Theme-Standard'} onClick={() => onChange({ ...p, color: c || undefined })} />)}</div>
              </label>
              <label className="field"><span>Aktualisierung</span>
                <select className="input" value={p.refreshMs ?? 0} onChange={e => onChange({ ...p, refreshMs: +e.target.value })}>
                  <option value={0}>Jeder Messwert</option><option value={2000}>alle 2 s</option><option value={5000}>alle 5 s</option><option value={15000}>alle 15 s</option>
                </select>
              </label>
              {def.configurable === 'metric' && (
                <label className="field"><span>Kennzahl</span>
                  <select className="input" value={String(p.config?.metric ?? '')} onChange={e => onChange({ ...p, config: { ...p.config, metric: e.target.value } })}>
                    {Object.entries(METRICS).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
                  </select>
                </label>
              )}
              {def.configurable === 'metrics' && (
                <>
                  <div className="field"><span>Kennzahlen (max. 4)</span>
                    <div className="metric-pick">{Object.entries(METRICS).map(([k, m]) => {
                      const sel = ((p.config?.metrics as string[]) ?? []).includes(k);
                      return <button key={k} className={sel ? 'on' : ''} onClick={() => {
                        const cur = (p.config?.metrics as string[]) ?? [];
                        const next = sel ? cur.filter(x => x !== k) : [...cur, k].slice(-4);
                        if (next.length) onChange({ ...p, config: { ...p.config, metrics: next } });
                      }}>{m.short}</button>;
                    })}</div>
                  </div>
                  <label className="field"><span>Zeitfenster</span>
                    <select className="input" value={Number(p.config?.window ?? 300)} onChange={e => onChange({ ...p, config: { ...p.config, window: +e.target.value } })}>
                      <option value={60}>1 min</option><option value={300}>5 min</option><option value={600}>10 min</option>
                    </select>
                  </label>
                </>
              )}
            </div>
          )}
          <span className="cell-size" onPointerDown={begin('size')} aria-label="Größe ändern" />
        </div>
      )}
    </div>
  );
}

export function WidgetGrid({ profile, edit, onChange, onOpen }: { profile: LayoutProfile; edit: boolean; onChange: (p: LayoutProfile) => void; onOpen?: (type: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className={`wgrid ${edit ? 'edit' : ''}`} ref={ref} style={{ '--cols': profile.cols, '--rows': profile.rows } as CSSProperties}>
      {profile.widgets.map(p => (
        <Cell key={p.i} p={p} profile={profile} edit={edit} gridRef={ref} onOpen={onOpen && DETAIL_TYPES.has(p.type) ? onOpen : undefined}
          onChange={n => {
            const d = widgetDef(n.type);
            const isGeom = n.x !== p.x || n.y !== p.y || n.w !== p.w || n.h !== p.h;
            onChange(isGeom ? applyMove(profile, n, d?.minW, d?.minH) : { ...profile, widgets: profile.widgets.map(w => (w.i === n.i ? n : w)) });
          }}
          onRemove={() => onChange(removeWidget(profile, p.i))} />
      ))}
      {!edit && <CoreLinks grid={ref} />}
    </div>
  );
}

export { WIDGETS };
