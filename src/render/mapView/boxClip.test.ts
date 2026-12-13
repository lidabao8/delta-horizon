import { describe, expect, it } from 'vitest';
import type { Graphics } from 'pixi.js';
import { boxClipFills } from './boxClip';
import { clipPointwise, signedArea2 } from '../patternClip';

interface Call {
  op: string;
  args: unknown[];
}

/** A stand-in Graphics that records what it is asked to draw. */
function recorder(): { g: Graphics; calls: Call[] } {
  const calls: Call[] = [];
  const g = {
    poly(points: number[], close?: boolean) {
      calls.push({ op: 'poly', args: [points.slice(), close] });
      return g;
    },
    fill(style: unknown) {
      calls.push({ op: 'fill', args: [style] });
      return g;
    },
    stroke(style: unknown) {
      calls.push({ op: 'stroke', args: [style] });
      return g;
    },
    circle(x: number, y: number, r: number) {
      calls.push({ op: 'circle', args: [x, y, r] });
      return g;
    },
  };
  return { g: g as unknown as Graphics, calls };
}

/** The screen (1600 by 1000), inside the box below. */
const screenPoly = [0, 0, 1600, 0, 1600, 1000, 0, 1000];
const BOX = { x0: -200, y0: -500, x1: 1800, y1: 1500 };

/** A huge bumpy disc seen from close in (centre near the screen), as a world drawn whole when zoomed in on its centre. */
function hugeDisc(cx: number, cy: number, r: number, n: number, bump: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    const rr = r + bump * Math.sin(a * 13);
    pts.push(cx + rr * Math.cos(a), cy - rr * Math.sin(a));
  }
  return pts;
}

/** A huge ring piece (outer arc out, inner arc back). */
function hugeRing(cx: number, cy: number, rIn: number, rOut: number, n: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= n; i += 1) {
    const a = 0.2 + (i / n) * 5.5;
    pts.push(cx + rOut * Math.cos(a), cy - rOut * Math.sin(a));
  }
  for (let i = n; i >= 0; i -= 1) {
    const a = 0.2 + (i / n) * 5.5;
    pts.push(cx + rIn * Math.cos(a), cy - rIn * Math.sin(a));
  }
  return pts;
}

/** Twice the area of a filled outline that lands on the screen. */
function onScreen(points: number[]): number {
  return Math.abs(signedArea2(clipPointwise(points, screenPoly)));
}

describe('boxClipFills (2026-12-13 speed pass)', () => {
  it('fills the same area of the screen from far smaller outlines', () => {
    const shapes = [
      hugeDisc(800, 500, 1.5e6, 4096, 3000),
      hugeDisc(800, 1.5e6 + 300, 1.5e6, 4096, 500),
      hugeRing(800, 500, 1.2e5, 1.9e5, 1024),
      hugeRing(-1e5, 500, 9.95e4, 1.2e5, 512),
    ];
    for (const shape of shapes) {
      const { g, calls } = recorder();
      boxClipFills(g, BOX).poly(shape).fill({ color: 0x336699, alpha: 0.5 });
      const drawn = calls.filter((c) => c.op === 'poly').map((c) => c.args[0] as number[]);
      const want = onScreen(shape);
      const got = drawn.reduce((s, p) => s + onScreen(p), 0);
      expect(got).toBeCloseTo(want, 3);
      for (const p of drawn) expect(p.length).toBeLessThanOrEqual(shape.length + 16);
      expect(calls.filter((c) => c.op === 'fill')).toHaveLength(drawn.length);
    }
  });

  it('skips a fill wholly off the box, and keeps one wholly inside as it is', () => {
    const { g, calls } = recorder();
    const pg = boxClipFills(g, BOX);
    pg.poly(hugeDisc(1e6, 1e6, 100, 64, 0)).fill(0xff0000);
    const inside = hugeDisc(800, 500, 100, 64, 0);
    pg.poly(inside).fill(0x00ff00);
    expect(calls).toEqual([
      { op: 'poly', args: [inside, undefined] },
      { op: 'fill', args: [0x00ff00] },
    ]);
  });

  it('passes gradient fills and strokes through uncut', () => {
    const { g, calls } = recorder();
    const pg = boxClipFills(g, BOX);
    const shape = hugeDisc(800, 500, 1.5e6, 256, 0);
    const gradient = new (class FillGradientLike {})();
    pg.poly(shape).fill(gradient as never);
    pg.poly(shape).stroke({ width: 1, color: 0 });
    pg.circle(1, 2, 3).fill(0x123456);
    expect(calls.map((c) => c.op)).toEqual(['poly', 'fill', 'poly', 'stroke', 'circle', 'fill']);
    expect(calls[0]!.args[0]).toEqual(shape);
    expect(calls[2]!.args[0]).toEqual(shape);
  });
});
