import { describe, expect, it } from 'vitest';
import { dashPolyline } from './dashLine';

describe('dashPolyline', () => {
  it('gives dashes of the same length however the line is sampled', () => {
    // A straight 100 px line sampled at uneven spacing.
    const xs = [0, 0.3, 7, 7.2, 19, 40, 41, 63.5, 64, 100];
    const segs = dashPolyline(xs.map((x) => ({ x, y: 0 })), 6, 4);
    // Merge pieces that touch (a dash split at a sample point) and measure each dash.
    const dashes: number[] = [];
    let end = NaN;
    for (const s of segs) {
      if (Math.abs(s.x0 - end) < 1e-9) dashes[dashes.length - 1]! += s.x1 - s.x0;
      else dashes.push(s.x1 - s.x0);
      end = s.x1;
    }
    expect(dashes).toHaveLength(10);
    for (const d of dashes) expect(d).toBeCloseTo(6, 9);
  });

  it('restarts the pattern after a gap point', () => {
    const segs = dashPolyline([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 50, y: 0, gap: true }, { x: 60, y: 0 }], 6, 4);
    expect(segs[0]).toMatchObject({ x0: 0, x1: 3 });
    expect(segs[1]).toMatchObject({ x0: 50, x1: 56 });
  });
});
