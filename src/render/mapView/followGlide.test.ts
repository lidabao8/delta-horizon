import { describe, expect, it } from 'vitest';
import { stepFollowGlide, type FollowGlide } from './followGlide';

const run = (start: FollowGlide, dtS: number, steps: number): { path: number[]; end: FollowGlide | null } => {
  let glide: FollowGlide | null = start;
  const path: number[] = [];
  for (let i = 0; i < steps && glide; i += 1) {
    glide = stepFollowGlide(glide, dtS);
    path.push(glide ? Math.hypot(glide.offsetPx.x, glide.offsetPx.y) : 0);
  }
  return { path, end: glide };
};

describe('stepFollowGlide', () => {
  const start: FollowGlide = { offsetPx: { x: 600, y: -300 }, velocityPx: { x: 0, y: 0 } };

  it('settles onto what it follows within about a second, ending exactly on it', () => {
    const { end, path } = run(start, 1 / 60, 90);
    expect(end).toBeNull();
    expect(path[path.length - 1]).toBe(0);
  });

  it('starts gently from rest and never overshoots or turns back', () => {
    const { path } = run(start, 1 / 60, 90);
    const startPx = Math.hypot(600, 300);
    // The first frame moves only a little (no jump).
    expect(startPx - path[0]!).toBeLessThan(0.02 * startPx);
    for (let i = 1; i < path.length; i += 1) expect(path[i]!).toBeLessThanOrEqual(path[i - 1]! + 1e-9);
  });

  it('keeps its direction: the offset shrinks along the same line', () => {
    const next = stepFollowGlide(start, 0.1)!;
    expect(next.offsetPx.x / next.offsetPx.y).toBeCloseTo(600 / -300, 9);
  });

  it('a long frame does not overshoot', () => {
    const next = stepFollowGlide(start, 2);
    expect(next).toBeNull();
  });

  it('does not move on a zero-length frame', () => {
    const next = stepFollowGlide(start, 0)!;
    expect(next.offsetPx).toEqual(start.offsetPx);
  });
});
