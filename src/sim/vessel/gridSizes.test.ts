import { describe, expect, it } from 'vitest';
import { testCatalog } from '../testing/catalog';
import { defaultParams } from './builder';
import { joinsOf, mergePiece, newPiece, rectsOf } from './freeBuilder';

const catalog = testCatalog();
const GRID = 0.25;
const onGrid = (value: number, step = GRID): boolean => Math.abs(value / step - Math.round(value / step)) < 1e-9;

describe('part sizes and the 0.25 m builder grid', () => {
  const capsule = catalog.parts['capsule']!;
  const stackParts = Object.values(catalog.parts).filter((def) => !def.sideMount && !def.overlay && def.id !== 'strut');

  it('the capsule is 1 m wide, and every stackable part is a whole number of grid steps tall', () => {
    expect(capsule.diameterM).toBe(1);
    for (const def of stackParts) expect(onGrid(def.heightM), `${def.id} is ${def.heightM} m tall`).toBe(true);
  });

  it('every stackable part dropped with its edges on grid lines under the capsule joins it face to face', () => {
    const base = { ...newPiece(catalog, 'capsule', undefined), name: 'Grid' };
    for (const def of stackParts) {
      if (def.id === 'capsule') continue;
      const piece = newPiece(catalog, def.id, defaultParams(catalog, def.id));
      // The capsule's base is at -0.5 (on the grid, measured from its centre); the part hangs below it with both edges on grid lines.
      const y = -(capsule.heightM / 2 + def.heightM / 2);
      const merged = mergePiece(base, piece, catalog, 0, y);
      expect(merged.ok, `${def.id}: ${merged.ok ? '' : merged.reason}`).toBe(true);
      if (!merged.ok) continue;
      const rects = [...rectsOf(merged.rocket, catalog).values()];
      expect(joinsOf(merged.rocket, catalog).length).toBeGreaterThan(0);
      for (const rect of rects) {
        expect(onGrid(rect.y0, GRID / 2) && onGrid(rect.y1, GRID / 2), `${def.id} edges ${rect.y0}..${rect.y1}`).toBe(true);
      }
    }
  });
});
