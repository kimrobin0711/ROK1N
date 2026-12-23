// Reine Layout-Logik (ohne React) – unit-getestet.

export interface WidgetPlacement {
  i: string;           // eindeutige ID
  type: string;        // Widget-Typ aus der Registry
  x: number; y: number; w: number; h: number;
  color?: string;      // individuelle Akzentfarbe
  refreshMs?: number;  // individuelles Aktualisierungsintervall (0 = jeder Snapshot)
  config?: Record<string, unknown>;
}

export interface LayoutProfile {
  id: string; name: string;
  cols: number; rows: number;
  widgets: WidgetPlacement[];
  builtin?: boolean;
}

export const overlaps = (a: WidgetPlacement, b: WidgetPlacement) =>
  a.i !== b.i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function clampTo(p: WidgetPlacement, cols: number, rows: number, minW = 2, minH = 2): WidgetPlacement {
  const w = Math.max(minW, Math.min(cols, Math.round(p.w)));
  const h = Math.max(minH, Math.min(rows, Math.round(p.h)));
  return { ...p, w, h, x: Math.max(0, Math.min(cols - w, Math.round(p.x))), y: Math.max(0, Math.min(rows - h, Math.round(p.y))) };
}

export function collides(profile: LayoutProfile, p: WidgetPlacement) {
  return profile.widgets.some(o => overlaps(o, p));
}

/** Verschiebt/skaliert ein Widget; bei Kollision bleibt die alte Position (vorhersehbares Verhalten). */
export function applyMove(profile: LayoutProfile, next: WidgetPlacement, minW = 2, minH = 2): LayoutProfile {
  const c = clampTo(next, profile.cols, profile.rows, minW, minH);
  if (collides(profile, c)) return profile;
  return { ...profile, widgets: profile.widgets.map(w => (w.i === c.i ? c : w)) };
}

/** Sucht die erste freie Fläche (zeilenweise) für ein neues Widget. */
export function findSpace(profile: LayoutProfile, w: number, h: number): { x: number; y: number } | undefined {
  for (let y = 0; y + h <= profile.rows; y++)
    for (let x = 0; x + w <= profile.cols; x++)
      if (!collides(profile, { i: '__new', type: '', x, y, w, h })) return { x, y };
  return undefined;
}

export function addWidget(profile: LayoutProfile, type: string, w: number, h: number): LayoutProfile | undefined {
  for (const [ww, hh] of [[w, h], [Math.max(2, w - 2), Math.max(2, h - 2)], [3, 3], [2, 2]]) {
    const pos = findSpace(profile, ww, hh);
    if (pos) return { ...profile, widgets: [...profile.widgets, { i: `${type}-${Date.now().toString(36)}`, type, ...pos, w: ww, h: hh }] };
  }
  return undefined;
}

export function removeWidget(profile: LayoutProfile, i: string): LayoutProfile {
  return { ...profile, widgets: profile.widgets.filter(w => w.i !== i) };
}

/** Wählt das Standardprofil anhand des Seitenverhältnisses (32:9 → Ultrawide). */
export function profileForAspect(aspect: number): string {
  if (aspect >= 2.6) return 'ultrawide';
  if (aspect >= 1.55) return 'standard';
  return 'compact';
}

export function validateProfile(x: unknown): x is LayoutProfile {
  if (!x || typeof x !== 'object') return false;
  const p = x as LayoutProfile;
  return typeof p.id === 'string' && typeof p.name === 'string' && Number.isInteger(p.cols) && Number.isInteger(p.rows)
    && p.cols >= 4 && p.cols <= 128 && p.rows >= 4 && p.rows <= 64 && Array.isArray(p.widgets)
    && p.widgets.every(w => typeof w.i === 'string' && typeof w.type === 'string' && [w.x, w.y, w.w, w.h].every(Number.isFinite));
}
