import { describe, expect, it } from 'vitest';
import { clipPointwise, clipSubject, clipToConvex } from './patternClip';

/** A small deterministic random source. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A bumpy ring piece like a world's crust in view: an outer and an inner arc, hundreds of points. */
function crustPiece(rand: () => number, n: number): number[] {
  const pts: number[] = [];
  const from = rand() * 6;
  const to = from + 0.2 + rand() * 3;
  for (let i = 0; i <= n; i += 1) {
    const a = from + ((to - from) * i) / n;
    const r = 500 + 30 * Math.sin(a * 37) + 5 * rand();
    pts.push(r * Math.cos(a), r * Math.sin(a));
  }
  for (let i = n; i >= 0; i -= 1) {
    const a = from + ((to - from) * i) / n;
    pts.push(300 * Math.cos(a), 300 * Math.sin(a));
  }
  return pts;
}

/** A random convex shape (a few corners on an ellipse), either way round. */
function convexShape(rand: () => number): number[] {
  const cx = (rand() - 0.5) * 900;
  const cy = (rand() - 0.5) * 900;
  const rx = 5 + rand() * 400;
  const ry = 5 + rand() * 400;
  const n = 3 + Math.floor(rand() * 8);
  const pts: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    pts.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
  }
  if (rand() < 0.5) {
    const back: number[] = [];
    for (let i = n - 1; i >= 0; i -= 1) back.push(pts[2 * i]!, pts[2 * i + 1]!);
    return back;
  }
  return pts;
}

describe('clipToConvex in runs (2026-12-13 speed pass)', () => {
  it('makes exactly the points the point-by-point cut makes', () => {
    const rand = rng(7);
    let nonEmpty = 0;
    for (let t = 0; t < 400; t += 1) {
      const subject = crustPiece(rand, 60 + Math.floor(rand() * 900));
      const shape = convexShape(rand);
      const want = clipPointwise(subject, shape);
      expect(clipToConvex(subject, shape)).toEqual(want);
      expect(clipToConvex(clipSubject(subject), shape)).toEqual(want);
      if (want.length > 0) nonEmpty += 1;
    }
    // The cases must actually cut something, not only miss.
    expect(nonEmpty).toBeGreaterThan(100);
  });

  it('keeps a prepared outline unchanged across many cuts', () => {
    const rand = rng(11);
    const subject = crustPiece(rand, 700);
    const copy = subject.slice();
    const prepared = clipSubject(subject);
    for (let t = 0; t < 50; t += 1) {
      const shape = convexShape(rand);
      expect(clipToConvex(prepared, shape)).toEqual(clipPointwise(subject, shape));
    }
    expect(subject).toEqual(copy);
  });
});
