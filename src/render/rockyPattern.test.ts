import { describe, expect, it } from 'vitest';
import { ROCKY_SPIN_SHARE } from './planetSpin';
import { clipToConvex, signedArea2 } from './patternClip';
import { drawRockyPattern, rockyPatches } from './rockyPattern';
import { facetCount, layerDepths, type PlanetFrame, type PlanetLook } from './planetShape';

interface Fill {
  readonly points: number[];
  readonly style: number | { color: number; alpha: number };
}

function recorder(): { g: { poly(points: number[]): { fill(style: Fill['style']): unknown } }; calls: Fill[] } {
  const calls: Fill[] = [];
  return {
    calls,
    g: {
      poly(points: number[]) {
        return {
          fill(style: Fill['style']) {
            calls.push({ points: [...points], style });
            return this;
          },
        };
      },
    },
  };
}

const CRADLE: PlanetLook = { planetId: 'cradle', groundColor: 0x567f3f, soilColor: 0x5a4632, surface: 'grass', seaColor: 0x2a5f93, padLongitudeRad: 0 };
const LUMEN: PlanetLook = { planetId: 'lumen', groundColor: 0xa9a7a0, soilColor: 0x6f6d68, surface: 'regolith' };

describe('patternClip', () => {
  it('cuts a polygon to a convex shape, either way round', () => {
    const square = [0, 0, 10, 0, 10, 10, 0, 10];
    const triangle = [5, -5, 15, 5, 5, 15];
    for (const clip of [triangle, [5, 15, 15, 5, 5, -5]]) {
      const out = clipToConvex(square, clip);
      // Inside the triangle, the square keeps only its right half (x from 5 to 10): area 50.
      expect(Math.abs(signedArea2(out)) / 2).toBeCloseTo(50, 6);
    }
    expect(clipToConvex(square, [20, 20, 30, 20, 25, 30])).toEqual([]);
  });
});

describe('rockyPattern', () => {
  it('gives each world its own fixed set of soft shapes (worn corners, bent streaks), with round shapes only for craters', () => {
    const convex = (pts: readonly number[]) => {
      const n = pts.length / 2;
      let sign = 0;
      for (let j = 0; j < n; j += 1) {
        const [ax, ay, bx, by, cx, cy] = [pts[2 * j]!, pts[2 * j + 1]!, pts[2 * ((j + 1) % n)]!, pts[2 * ((j + 1) % n) + 1]!, pts[2 * ((j + 2) % n)]!, pts[2 * ((j + 2) % n) + 1]!];
        const c = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
        if (Math.abs(c) < 1e-12) continue;
        if (sign === 0) sign = Math.sign(c);
        else if (Math.sign(c) !== sign) return false;
      }
      return true;
    };
    for (const look of [CRADLE, LUMEN, { planetId: 'ember', groundColor: 0x6b3a2a, soilColor: 0x3a2018, surface: 'scorched' as const }, { planetId: 'rust', groundColor: 0xb0603a, soilColor: 0x6a3a22, surface: 'sand' as const }]) {
      const a = rockyPatches(look);
      expect(rockyPatches(look)).toBe(a);
      expect(a.length).toBeGreaterThan(10);
      for (const p of a) {
        if (p.kind === 'poly') {
          // Every corner worn off: no shape is left as a bare triangle or four-sided slab.
          expect(p.pts.length / 2).toBeGreaterThanOrEqual(8);
          expect(convex(p.pts)).toBe(true);
        } else if (p.kind === 'ribbon') {
          expect(p.outline.length / 2).toBeGreaterThan(12);
          for (const part of p.parts) expect(convex(part)).toBe(true);
        }
      }
      expect(a.some((p) => p.kind === 'ribbon')).toBe(true);
    }
    expect(rockyPatches(LUMEN).some((p) => p.kind === 'crater')).toBe(true);
    expect(rockyPatches(CRADLE).some((p) => p.kind === 'crater')).toBe(false);
  });

  it('turns the face shapes by the extra spin (slowed for rocky worlds) while the cut still follows the terrain', () => {
    const R = 640_000;
    const k = 300 / R;
    const base: PlanetFrame = { cx: 400, cy: 300, k, flip: true, rotationRad: 0.7, radiusM: R, n: facetCount(R, k, 4096) };
    const top = layerDepths(R, k).dirtM;
    const a = recorder();
    drawRockyPattern(a.g, { ...base, faceSpinRad: 0.4 / ROCKY_SPIN_SHARE }, CRADLE, top, k, null);
    const b = recorder();
    drawRockyPattern(b.g, { ...base, rotationRad: 1.1 }, CRADLE, top, k, null);
    // A rocky face turns at a share of the spin: that share of the spin draws the same face as the world turned 0.4
    // further, so every shape well inside the crust matches.
    const inner = (c: Fill) => c.points.every((v, i) => (i % 2 ? true : Math.hypot(v - 400, c.points[i + 1]! - 300) < 0.7 * R * k));
    const deep = a.calls.filter(inner);
    expect(deep.length).toBeGreaterThan(3);
    for (const c of deep) {
      expect(b.calls.some((d) => d.points.length === c.points.length && d.points.every((v, i) => Math.abs(v - c.points[i]!) < 1e-6))).toBe(true);
    }
  });

  it('draws the shapes whole inside the crust, below the ground and dirt', () => {
    const R = 640_000;
    const k = 300 / R;
    const frame: PlanetFrame = { cx: 400, cy: 300, k, flip: true, rotationRad: 0.7, radiusM: R, n: facetCount(R, k, 4096) };
    const top = layerDepths(R, k).dirtM;
    const { g, calls } = recorder();
    drawRockyPattern(g, frame, CRADLE, top, k, null);
    expect(calls.length).toBeGreaterThan(10);
    const limit = (R - top) * k * 1.0001;
    for (const call of calls) {
      for (let i = 0; i < call.points.length; i += 2) expect(Math.hypot(call.points[i]! - frame.cx, call.points[i + 1]! - frame.cy)).toBeLessThanOrEqual(limit);
    }
  });

  it('keeps showing the same shapes close up, cut to the view near the ground', () => {
    const R = 180_000;
    const look = LUMEN;
    const patches = rockyPatches(look);
    // Aim the camera at the rim right where one shape reaches it.
    let aim = 0;
    for (const p of patches) {
      if (p.kind !== 'poly') continue;
      for (let i = 0; i < p.pts.length; i += 2) {
        if (Math.hypot(p.pts[i]!, p.pts[i + 1]!) > 0.8) aim = Math.atan2(p.pts[i + 1]!, p.pts[i]!);
      }
    }
    // 60 km across, at 0.01 px/m (600 px), centred just inside the rim.
    const zoom = 0.01;
    const focus = R * 0.9;
    const half = 30_000;
    const frame: PlanetFrame = { cx: -focus * Math.cos(aim), cy: -focus * Math.sin(aim), k: 1, flip: false, rotationRad: 0, radiusM: R, n: facetCount(R, zoom) };
    const fill = Math.asin(Math.min(1, (half * 1.02) / focus));
    const arc = { fromRad: aim - fill, toRad: aim + fill, deepRadiusM: 0, box: { x0: -half, y0: -half, x1: half, y1: half } };
    const { g, calls } = recorder();
    drawRockyPattern(g, frame, look, layerDepths(R, zoom).dirtM, zoom, arc);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      for (let i = 0; i < call.points.length; i += 2) expect(Math.max(Math.abs(call.points[i]!), Math.abs(call.points[i + 1]!))).toBeLessThanOrEqual(half + 1e-6);
    }
  });
});
