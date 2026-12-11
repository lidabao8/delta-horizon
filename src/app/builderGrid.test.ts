import { describe, expect, it } from 'vitest';
import { crossesAxis, FINE_GRID_M, GRID_M, gridMove, movedBox, type Box } from './builderGrid';

/** The builder's grid snap (2026-12-11): the mixed rule, against the fixed grid and the mirror axis at x = 0. */
const placed = (box: Box, step = GRID_M): Box => {
  const move = gridMove(box, step);
  return movedBox(box, move.x, move.y);
};

describe('the builder grid', () => {
  it('snaps a part that crosses the axis by its centre, so even a 1.25 m wide engine sits exactly on the axis', () => {
    const engine = placed({ x0: -0.7, x1: 0.55, y0: 0.1, y1: 1.35 });
    expect((engine.x0 + engine.x1) / 2).toBeCloseTo(0, 12);
    expect(engine.x1 - engine.x0).toBeCloseTo(1.25, 12);
  });

  it('snaps a part right of the axis by its left edge and one left of it by its right edge (the edges nearest the axis)', () => {
    const right = placed({ x0: 0.58, x1: 0.83, y0: 0, y1: 0.75 });
    expect(right.x0).toBeCloseTo(0.5, 12);
    const left = placed({ x0: -0.83, x1: -0.58, y0: 0, y1: 0.75 });
    expect(left.x1).toBeCloseTo(-0.5, 12);
  });

  it('snaps every part by its bottom edge, so a 0.25 m decoupler stacks flush on a part whose top is on the grid', () => {
    const decoupler = placed({ x0: -0.5, x1: 0.5, y0: 2.07, y1: 2.32 });
    expect(decoupler.y0).toBeCloseTo(2, 12);
    expect(decoupler.y1).toBeCloseTo(2.25, 12);
  });

  it('with Shift, snaps to every 0.125 m', () => {
    const leg = placed({ x0: 0.66, x1: 1.035, y0: 0.2, y1: 1.7 }, FINE_GRID_M);
    expect(leg.x0).toBeCloseTo(0.625, 12);
    expect(leg.y0).toBeCloseTo(0.25, 12);
    // The coarse grid would not reach 0.625.
    expect(placed({ x0: 0.66, x1: 1.035, y0: 0.2, y1: 1.7 }).x0).toBeCloseTo(0.75, 12);
  });

  it('a part touching the axis from one side does not cross it', () => {
    expect(crossesAxis({ x0: 0, x1: 1, y0: 0, y1: 1 })).toBe(false);
    expect(crossesAxis({ x0: -0.01, x1: 1, y0: 0, y1: 1 })).toBe(true);
  });
});
