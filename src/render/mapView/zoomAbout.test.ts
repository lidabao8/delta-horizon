import { describe, expect, it } from 'vitest';
import { panForZoomAbout } from './zoomAbout';

/** The world point at a screen offset from the centre, as the map's toScreen inverts it. */
const worldAt = (centre: { x: number; y: number }, zoom: number, ox: number, oy: number) => ({ x: centre.x + ox / zoom, y: centre.y - oy / zoom });

describe('panForZoomAbout', () => {
  it('keeps the point under the mouse in place, zooming in and out', () => {
    const centre = { x: 1e6, y: -2e6 };
    for (const [before, after] of [
      [1e-5, 2.5e-5],
      [3e-4, 1e-4],
    ] as const) {
      const target = worldAt(centre, before, 230, -140);
      const shift = panForZoomAbout(230, -140, before, after);
      const moved = worldAt({ x: centre.x + shift.x, y: centre.y + shift.y }, after, 230, -140);
      expect(moved.x).toBeCloseTo(target.x, 3);
      expect(moved.y).toBeCloseTo(target.y, 3);
    }
  });

  it('does not move near the centre, or when the zoom did not change', () => {
    expect(panForZoomAbout(10, 20, 1e-5, 2e-5, 40)).toEqual({ x: 0, y: 0 });
    expect(panForZoomAbout(300, 20, 1e-5, 1e-5, 40)).toEqual({ x: 0, y: 0 });
  });
});
