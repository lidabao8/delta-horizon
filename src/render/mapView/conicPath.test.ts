import { describe, expect, it } from 'vitest';
import { sampleConic, surfaceCrossingNu } from './conicPath';

/** 2026-12-01: the map's paths are sampled finely where they are on screen, and end where they meet the ground. */

const view = { width: 800, height: 600 };

describe('sampling a conic', () => {
  it('a circle seen whole is smooth: no on-screen step longer than a few pixels', () => {
    const circle = (nu: number) => ({ x: 400 + 250 * Math.cos(nu), y: 300 - 250 * Math.sin(nu) });
    const points = sampleConic(circle, -Math.PI, Math.PI, view);
    let longest = 0;
    for (let i = 1; i < points.length; i += 1) longest = Math.max(longest, Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y));
    expect(longest).toBeLessThan(13);
    expect(points.every((point) => !point.gap)).toBe(true);
  });

  it('zoomed far in on a huge orbit, the visible part is still fine and the rest breaks off', () => {
    // A circle of 10 million pixels whose top passes through the middle of the screen.
    const r = 1e7;
    const huge = (nu: number) => ({ x: 400 + r * Math.cos(nu), y: 300 + r - r * Math.sin(nu) });
    const points = sampleConic(huge, -Math.PI, Math.PI, view);
    const onScreen = points.filter((point) => point.x >= 0 && point.x <= 800 && point.y >= 0 && point.y <= 600);
    expect(onScreen.length).toBeGreaterThan(50);
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const visible = [a, b].some((p) => p.x >= 0 && p.x <= 800 && p.y >= 0 && p.y <= 600);
      if (visible && !b.gap) expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(13);
    }
    expect(points.some((point) => point.gap)).toBe(true);
    expect(points.length).toBeLessThan(24_001);
  });
});

describe('where a path meets the ground', () => {
  it('a suborbital path comes down through the surface on its falling side', () => {
    // r = p / (1 + e cos nu) with p = 900, e = 0.5: r ranges 600 to 1800; the ground at 700.
    const nu = surfaceCrossingNu(900, 0.5, 700, 0)!;
    expect(900 / (1 + 0.5 * Math.cos(nu))).toBeCloseTo(700, 9);
    expect(Math.sin(nu)).toBeLessThan(0);
    expect(nu).toBeGreaterThanOrEqual(0);
  });
  it('an orbit that clears the ground never meets it', () => {
    expect(surfaceCrossingNu(900, 0.5, 500, 0)).toBeNull();
    expect(surfaceCrossingNu(900, 0, 800, 0)).toBeNull();
  });
});

describe('surfaceCrossingNu on a hyperbola (2026-12-01)', () => {
  it('finds the way down only ahead of the start, never a lap later on the other branch', () => {
    // p = 1500, e = 2, ground at 700: r = 700 where cos ν = (1500 / 700 − 1) / 2.
    const down = -Math.acos((1500 / 700 - 1) / 2);
    expect(surfaceCrossingNu(1500, 2, 700, down - 0.1)).toBeCloseTo(down, 12);
    expect(surfaceCrossingNu(1500, 2, 700, down + 0.1)).toBeNull();
  });
});
