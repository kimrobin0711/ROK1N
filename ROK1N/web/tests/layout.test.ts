import { describe, expect, it } from 'vitest';
import { addWidget, applyMove, clampTo, findSpace, overlaps, profileForAspect, removeWidget, validateProfile, type LayoutProfile } from '../src/widgets/layout';
import { DEFAULT_PROFILES } from '../src/widgets/defaults';

const p = (): LayoutProfile => ({ id: 't', name: 't', cols: 10, rows: 10, widgets: [
  { i: 'a', type: 'cpu', x: 0, y: 0, w: 5, h: 5 },
  { i: 'b', type: 'gpu', x: 5, y: 0, w: 5, h: 5 },
] });

describe('Layout', () => {
  it('Standardlayouts sind gültig, überlappungsfrei und füllen das Raster nicht über den Rand', () => {
    for (const prof of DEFAULT_PROFILES) {
      expect(validateProfile(prof)).toBe(true);
      for (const w of prof.widgets) {
        expect(w.x + w.w).toBeLessThanOrEqual(prof.cols);
        expect(w.y + w.h).toBeLessThanOrEqual(prof.rows);
        for (const o of prof.widgets) expect(overlaps(w, o)).toBe(false);
      }
    }
  });
  it('verhindert Überlappung beim Verschieben', () => {
    const prof = p();
    const moved = applyMove(prof, { ...prof.widgets[0], x: 3 });
    expect(moved).toBe(prof);
    const ok = applyMove(prof, { ...prof.widgets[0], y: 5 });
    expect(ok.widgets[0].y).toBe(5);
  });
  it('begrenzt Position und Größe auf das Raster', () => {
    expect(clampTo({ i: 'x', type: 'cpu', x: 9, y: -3, w: 4, h: 40 }, 10, 10)).toMatchObject({ x: 6, y: 0, w: 4, h: 10 });
  });
  it('findet freie Fläche und fügt Widgets hinzu bzw. entfernt sie', () => {
    const prof = p();
    expect(findSpace(prof, 10, 5)).toEqual({ x: 0, y: 5 });
    const added = addWidget(prof, 'ram', 4, 4)!;
    expect(added.widgets).toHaveLength(3);
    expect(removeWidget(added, added.widgets[2].i).widgets).toHaveLength(2);
    const full: LayoutProfile = { ...prof, widgets: [{ i: 'z', type: 'core', x: 0, y: 0, w: 10, h: 10 }] };
    expect(addWidget(full, 'ram', 4, 4)).toBeUndefined();
  });
  it('wählt das Profil passend zum Seitenverhältnis', () => {
    expect(profileForAspect(5120 / 1440)).toBe('ultrawide');
    expect(profileForAspect(16 / 9)).toBe('standard');
    expect(profileForAspect(16 / 10)).toBe('standard');
    expect(profileForAspect(4 / 3)).toBe('compact');
  });
  it('lehnt ungültige Importe ab', () => {
    expect(validateProfile({ id: 'x' })).toBe(false);
    expect(validateProfile({ id: 'x', name: 'n', cols: 500, rows: 10, widgets: [] })).toBe(false);
    expect(validateProfile(null)).toBe(false);
  });
});
