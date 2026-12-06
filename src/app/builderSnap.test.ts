import { describe, expect, it } from 'vitest';
import { newPiece, mergePiece, rectsOf } from '../sim/vessel/freeBuilder';
import { testCatalog } from '../sim/testing/catalog';
import { defaultParams } from '../sim/vessel/builder';
import { resizeToward, snapPlace, wantsTwin, withoutSymmetry } from './builderScene';

/** The builder's snapping (2026-12-05): centred across, faces flush, no small offsets or gaps. */
describe('builder snapping', () => {
  const grid = 0.25;
  const box = (cx: number, cy: number, w: number, h: number) => ({ x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 });
  // A 1 m wide, 2 m tall tank on the axis, base at 0.
  const tank = box(0, 1, 1, 2);

  it('puts a 0.75 m part on top of a 1 m tank exactly on the axis, not by an edge', () => {
    for (const held of [-0.1, -0.05, 0.03, 0.1]) {
      const b = box(held, 2.45, 0.75, 0.5);
      const move = snapPlace(b, [tank], grid, 0);
      expect(b.x0 + move.x + 0.375).toBeCloseTo(0, 9);
      expect(b.y0 + move.y).toBeCloseTo(2, 9);
    }
  });

  it('meets a side face flush even when that face is off the grid', () => {
    // A 1.25 m tank has its faces at ±0.625.
    const wide = box(0, 1, 1.25, 2);
    for (const held of [0.8, 0.9, 1.05]) {
      const b = box(held, 1, 0.5, 1);
      const move = snapPlace(b, [wide], grid, 0);
      expect(b.x0 + move.x).toBeCloseTo(0.625, 9);
    }
  });

  it('places freely on grid lines by the centre when nothing is near', () => {
    const b = box(3.1, 7.07, 0.75, 0.5);
    const move = snapPlace(b, [tank], grid, 0);
    expect((b.x0 + b.x1) / 2 + move.x).toBeCloseTo(3, 9);
  });

  it('allows a part off centre on a wide tank, on a grid line', () => {
    const wide = box(0, 1, 3, 2);
    const b = box(0.52, 2.3, 0.5, 0.5);
    const move = snapPlace(b, [wide], grid, 0);
    expect((b.x0 + b.x1) / 2 + move.x).toBeCloseTo(0.5, 9);
    expect(b.y0 + move.y).toBeCloseTo(2, 9);
  });

  it('centres a part dropped a grid step or so off the middle of the part it stands on', () => {
    // A 1.25 m chute on a 2.5 m capsule (the user's screenshot, 2026-12-05): a quarter of its width reaches 0.31 m.
    const capsule = box(0, 1, 2.5, 2);
    for (const held of [-0.3, -0.25, 0.2, 0.25, 0.3]) {
      const b = box(held, 2.4, 1.25, 0.5);
      const move = snapPlace(b, [capsule], grid, 0);
      expect((b.x0 + b.x1) / 2 + move.x).toBeCloseTo(0, 9);
    }
  });
});

describe('mirror rules', () => {
  const catalog = testCatalog();
  const capsule = newPiece(catalog, 'capsule', undefined);
  const capsuleDef = catalog.parts['capsule']!;

  it('makes no twin for a part on or touching the axis, and one for a part clear of it', () => {
    const top = mergePiece(capsule, newPiece(catalog, 'parachute', defaultParams(catalog, 'parachute')), catalog, 0, capsuleDef.heightM / 2 + catalog.parts['parachute']!.heightM / 2);
    expect(top.ok && wantsTwin(top.rocket, top.ids, catalog)).toBe(false);
    const side = mergePiece(capsule, newPiece(catalog, 'tank', { diameterM: 1, lengthM: 1 }), catalog, capsuleDef.diameterM / 2 + 0.5, 0);
    expect(side.ok && wantsTwin(side.rocket, side.ids, catalog)).toBe(true);
    if (side.ok) expect(rectsOf(side.rocket, catalog).size).toBe(2);
  });

  it('removes symmetry from both parts of a pair', () => {
    const design = { ...capsule, parts: [{ ...capsule.parts[0]!, id: 'a', mirror: 'b' }, { ...capsule.parts[0]!, id: 'b', mirror: 'a' }] };
    expect(withoutSymmetry(design, 'a').parts.every((part) => part.mirror === undefined)).toBe(true);
  });
});

describe('resize handles on every side', () => {
  const catalog = testCatalog();
  const capsuleDef = catalog.parts['capsule']!;
  const capsule = newPiece(catalog, 'capsule', undefined);
  const under = mergePiece(capsule, newPiece(catalog, 'tank', { diameterM: 1, lengthM: 1 }), catalog, 0, -(capsuleDef.heightM / 2 + 0.5));
  if (!under.ok) throw new Error(under.reason);

  it('grows a hanging tank at its tail from the bottom handle, with nothing else moving', () => {
    const result = resizeToward(under.rocket, catalog, under.ids[0]!, { lengthM: 2 }, { x: 0, y: -1 });
    expect(result).toMatchObject({ ok: true, shift: { x: 0, y: 0 } });
  });

  it('moves the rest of the rocket up when the top handle (toward its parent) is dragged', () => {
    const result = resizeToward(under.rocket, catalog, under.ids[0]!, { lengthM: 2 }, { x: 0, y: 1 });
    expect(result.ok && result.shift.y).toBeCloseTo(1, 9);
  });

  it('slides a tank hung beside its parent so its top follows the top handle', () => {
    const side = mergePiece(capsule, newPiece(catalog, 'tank', { diameterM: 0.5, lengthM: 0.5 }), catalog, capsuleDef.diameterM / 2 + 0.25, 0);
    if (!side.ok) throw new Error(side.reason);
    const id = side.ids[0]!;
    const before = rectsOf(side.rocket, catalog).get(id)!;
    const result = resizeToward(side.rocket, catalog, id, { lengthM: 0.75 }, { x: 0, y: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const after = rectsOf(result.rocket, catalog).get(id)!;
    expect(result.shift).toEqual({ x: 0, y: 0 });
    expect(after.y0).toBeCloseTo(before.y0, 9);
    expect(after.y1).toBeCloseTo(before.y1 + 0.25, 9);
  });
});
