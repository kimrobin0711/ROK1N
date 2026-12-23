import type { CSSProperties, ReactNode } from 'react';

/** HUD-Rahmen: Eckwinkel statt geschlossener Karte; Akzentfarbe pro Modul. */
export function Hud({ title, code, accent, children, frameless, className, extra }: {
  title?: ReactNode; code?: ReactNode; accent?: string; children: ReactNode; frameless?: boolean; className?: string; extra?: ReactNode;
}) {
  return (
    <section className={`hud ${frameless ? 'frameless' : ''} ${className ?? ''}`} style={accent ? ({ '--acc': accent } as CSSProperties) : undefined}>
      <span className="corner c-tl" /><span className="corner c-tr" /><span className="corner c-bl" /><span className="corner c-br" />
      <span className="rail-line" />
      {(title || code || extra) && (
        <header>
          {title && <h3>{title}</h3>}
          {extra}
          {code && <span className="code">{code}</span>}
        </header>
      )}
      <div className="body">{children}</div>
    </section>
  );
}

export function NA({ why }: { why?: string }) {
  return <span className="na" title={why ?? 'Sensor nicht verfügbar'}>—</span>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><div><b>{title}</b>{children}</div></div>;
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} />;
}

export function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg-ctl" role="radiogroup">
      {options.map(([v, l]) => <button key={String(v)} type="button" role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

export function Bar({ value, max = 100, color, seg }: { value?: number | null; max?: number; color?: string; seg?: boolean }) {
  const pct = typeof value === 'number' ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return <div className={`bar ${seg ? 'seg' : ''}`} style={color ? ({ '--acc': color } as CSSProperties) : undefined}><i style={{ width: `${pct}%` }} /></div>;
}
