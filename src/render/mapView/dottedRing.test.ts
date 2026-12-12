import { describe, expect, it } from 'vitest';
import { dottedRingSegments } from './dottedRing';

const view = { width: 800, height: 600 };

describe('dottedRingSegments', () => {
  it('draws a small ring as dots with gaps all the way round', () => {
    const dots = dottedRingSegments(400, 300, 100, view, { dotPx: 3, gapPx: 5 });
    expect(dots.length).toBe(Math.round((2 * Math.PI * 100) / 8));
    for (const dot of dots) {
      expect(Math.hypot(dot.x0 - 400, dot.y0 - 300)).toBeCloseTo(100, 6);
      expect(Math.hypot(dot.x1 - dot.x0, dot.y1 - dot.y0)).toBeGreaterThan(2);
      expect(Math.hypot(dot.x1 - dot.x0, dot.y1 - dot.y0)).toBeLessThan(4);
    }
  });

  it('leaves out the dots far off screen', () => {
    const all = Math.round((2 * Math.PI * 3000) / 8);
    const dots = dottedRingSegments(400, 3300, 3000, view);
    expect(dots.length).toBeGreaterThan(50);
    expect(dots.length).toBeLessThan(all / 4);
    for (const dot of dots) expect(dot.y0).toBeLessThanOrEqual(view.height + 8);
  });

  it('draws nothing for a ring of no size', () => {
    expect(dottedRingSegments(0, 0, 0, view)).toEqual([]);
  });
});
