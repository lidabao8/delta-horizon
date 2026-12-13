import { describe, expect, it } from 'vitest';
import { earcut } from 'pixi.js';
import { fastTriangles, monotoneTriangles } from './monotoneFill';

function area2(points: readonly number[]): number {
  let s = 0;
  const n = points.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) s += points[2 * j]! * points[2 * i + 1]! - points[2 * i]! * points[2 * j + 1]!;
  return s;
}

/** Twice the area the triangles cover, each counted as a positive amount (overlaps would count twice). */
function coverage(points: readonly number[], tris: readonly number[]): { area: number } {
  let total = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t]!, tris[t + 1]!, tris[t + 2]!];
    const o = (points[2 * b]! - points[2 * a]!) * (points[2 * c + 1]! - points[2 * a + 1]!) - (points[2 * b + 1]! - points[2 * a + 1]!) * (points[2 * c]! - points[2 * a]!);
    total += Math.abs(o);
  }
  return { area: total };
}

/** A bumpy piece of a world: the surface arc, then back along a deeper arc (a typical layer seen close up). */
function piece(n: number, from: number, to: number, wedge: boolean): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= n; i += 1) {
    const a = from + ((to - from) * i) / n;
    const r = 1000 + 12 * Math.sin(a * 91) + 7 * Math.cos(a * 37);
    pts.push(r * Math.cos(a), -r * Math.sin(a));
  }
  if (wedge) pts.push(0, 0, 0, 0);
  else for (let i = n; i >= 0; i -= 1) {
    const a = from + ((to - from) * i) / n;
    pts.push(800 * Math.cos(a), -800 * Math.sin(a));
  }
  return pts;
}

describe('monotone fill (2026-12-13 speed pass)', () => {
  it('covers exactly the outline, the same area as earcut, for the shapes worlds are drawn with', () => {
    for (const [n, from, to, wedge] of [
      [200, 0.3, 1.1, false],
      [512, -0.4, 0.8, false],
      [64, 1, 1.2, true],
      [300, 2, 3.2, true],
    ] as const) {
      const pts = piece(n, from, to, wedge);
      const tris = fastTriangles(pts);
      // Cut the fast way, not handed to earcut.
      expect(tris).not.toEqual(earcut(pts, [], 2));
      const { area } = coverage(pts, tris);
      expect(area).toBeCloseTo(Math.abs(area2(pts)), 3);
      expect(area).toBeCloseTo(coverage(pts, earcut(pts, [], 2)).area, 3);
    }
  });

  it('turns down a shape that is not monotone in the direction asked', () => {
    // Two prongs pointing up: a level line through the prongs meets the shape twice, an upright line once.
    const u = [0, 0, 30, 0, 30, 30, 20, 15, 10, 30, 0, 30];
    expect(monotoneTriangles(u, 0, 1)).toBeNull();
    expect(monotoneTriangles(u, 1, 0)).not.toBeNull();
  });

  it('turns down an outline whose sides cross, leaving it to earcut', () => {
    // A bow tie: monotone along x chain by chain, but not a simple polygon.
    const bow: number[] = [];
    for (let i = 0; i <= 15; i += 1) bow.push(i * 10, i * 4);
    for (let i = 15; i >= 0; i -= 1) bow.push(i * 10, 60 - i * 4);
    expect(monotoneTriangles(bow, 1, 0)).toBeNull();
  });
});
