import { describe, expect, it } from 'vitest';
import type { ThrustPathPoint } from '../../sim/world/thrustPath';
import { buildDashedSegments, buildLitRuns, type MapScreenProjector } from './thrustPathLayer';

const identity: MapScreenProjector = (_bodyId, x, y) => ({ x, y });

describe('buildDashedSegments', () => {
  it('returns nothing for fewer than two points', () => {
    expect(buildDashedSegments([], identity)).toEqual([]);
    expect(buildDashedSegments([{ x: 0, y: 0, bodyId: 'cradle' }], identity)).toEqual([]);
  });

  it('alternates dashes and gaps along a segment', () => {
    const points: ThrustPathPoint[] = [
      { x: 0, y: 0, bodyId: 'cradle' },
      { x: 30, y: 0, bodyId: 'cradle' },
    ];
    const segs = buildDashedSegments(points, identity, { dashPx: 8, gapPx: 6 });
    expect(segs).toEqual([
      { x0: 0, y0: 0, x1: 8, y1: 0 },
      { x0: 14, y0: 0, x1: 22, y1: 0 },
      { x0: 28, y0: 0, x1: 30, y1: 0 },
    ]);
  });

  it('carries dash phase across dense vertices without turning solid', () => {
    const points: ThrustPathPoint[] = Array.from({ length: 21 }, (_, i) => ({ x: i, y: 0, bodyId: 'cradle' }));
    const segs = buildDashedSegments(points, identity, { dashPx: 8, gapPx: 6 });
    // Every drawn piece lies in [0, 8] or [14, 20]; nothing overlaps the gap (8, 14).
    expect(segs.length).toBeGreaterThan(0);
    for (const seg of segs) {
      const overlapsGap = seg.x1 > 8 + 1e-6 && seg.x0 < 14 - 1e-6;
      expect(overlapsGap).toBe(false);
    }
    expect(segs.some((seg) => seg.x0 >= 14 - 1e-6)).toBe(true);
  });

  it('breaks the line when bodyId changes', () => {
    const points: ThrustPathPoint[] = [
      { x: 0, y: 0, bodyId: 'cradle' },
      { x: 5, y: 0, bodyId: 'cradle' },
      { x: 100, y: 0, bodyId: 'sun' },
      { x: 105, y: 0, bodyId: 'sun' },
    ];
    const segs = buildDashedSegments(points, identity, { dashPx: 8, gapPx: 6 });
    expect(segs).toEqual([
      { x0: 0, y0: 0, x1: 5, y1: 0 },
      { x0: 100, y0: 0, x1: 105, y1: 0 },
    ]);
  });

  it('skips segments outside the viewport when view is given', () => {
    const points: ThrustPathPoint[] = [
      { x: -200, y: 50, bodyId: 'cradle' },
      { x: 50, y: 50, bodyId: 'cradle' },
    ];
    const segs = buildDashedSegments(points, identity, {
      dashPx: 8,
      gapPx: 6,
      view: { width: 100, height: 100 },
      marginPx: 10,
    });
    expect(segs.length).toBeGreaterThan(0);
    for (const seg of segs) {
      expect(Math.max(seg.x0, seg.x1)).toBeGreaterThanOrEqual(-10);
    }
  });
});

describe('buildLitRuns', () => {
  it('draws a solid run only where the engine runs, broken where it stops or the body changes', () => {
    const toScreen = (_bodyId: string, x: number, y: number) => ({ x, y });
    const points = [
      { x: 0, y: 0, bodyId: 'a' },
      { x: 1, y: 0, bodyId: 'a', lit: true },
      { x: 2, y: 0, bodyId: 'a', lit: true },
      { x: 3, y: 0, bodyId: 'a' },
      { x: 4, y: 0, bodyId: 'a', lit: true },
      { x: 5, y: 0, bodyId: 'b', lit: true },
    ];
    expect(buildLitRuns(points, toScreen)).toEqual([
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }],
      [{ x: 3, y: 0 }, { x: 4, y: 0 }],
    ]);
  });
});
