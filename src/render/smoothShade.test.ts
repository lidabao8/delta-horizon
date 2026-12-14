import { describe, expect, it } from 'vitest';
import type { Graphics } from 'pixi.js';
import { atmosphereStops, drawAtmosphereBands, drawNight, facetCount, nightRampMatrix, nightShade, NIGHT_ALPHA, type PlanetFrame } from './planetShape';
import { atmosphereRings } from './skyColour';
import { fillRadialRamp, makeRamp, rampMatrix, rampOffset, sampledStops, smooth01 } from './smoothShade';
import type { FillGradient, Matrix } from 'pixi.js';
import { cloudShadeOverlay, cloudTint } from './cloudField';
import { mixColor } from './flightView/ground';
import { duskGlowStop, haloStop } from './flightView/flightView';

const R = 600_000;
const k = 300 / R;
const frame: PlanetFrame = { cx: 400, cy: 300, k, flip: true, rotationRad: 0.3, radiusM: R, n: facetCount(R, k, 4096) };

function recorder(): { g: Graphics; fills: unknown[] } {
  const fills: unknown[] = [];
  const g = {
    poly() {
      return {
        fill(style: unknown) {
          fills.push(style);
          return this;
        },
      };
    },
  } as unknown as Graphics;
  return { g, fills };
}

describe('smooth shading (2026-12-13)', () => {
  it('lays a ramp from its origin along a direction', () => {
    const m = rampMatrix(10, 20, 0.6, 0.8, 50);
    expect(rampOffset(m, 10, 20)).toBeCloseTo(0, 9);
    expect(rampOffset(m, 10 + 30, 20 + 40)).toBeCloseTo(1, 9);
    // Across the ramp nothing changes.
    expect(rampOffset(m, 10 + 15 - 8, 20 + 20 + 6)).toBeCloseTo(0.5, 9);
  });

  it('lays the night ramp so each point is as dark as nightShade of its place', () => {
    for (const flip of [true, false]) {
      const f = { ...frame, flip };
      const sunRad = 0.9;
      const m = nightRampMatrix(f, sunRad);
      for (const angle of [0.5, 1.2, 2.0, 2.4, 3.3, 4.4]) {
        const x = f.cx + R * k * Math.cos(angle);
        const y = f.cy + (flip ? -1 : 1) * R * k * Math.sin(angle);
        const t = Math.min(1, Math.max(0, rampOffset(m, x, y)));
        expect(smooth01(t)).toBeCloseTo(nightShade(Math.cos(angle - sunRad)), 9);
      }
    }
    const stops = sampledStops(24, (t) => ({ color: 0, alpha: NIGHT_ALPHA * smooth01(t) }));
    expect(stops[0]!.alpha).toBe(0);
    expect(stops[stops.length - 1]!.alpha).toBeCloseTo(NIGHT_ALPHA, 9);
  });

  it('joins the atmosphere bands into one smooth ramp, densest at the surface and clear at the top', () => {
    const rings = atmosphereRings(70_000, 5_600, 0x7ab6e6, 0x1f4f9c);
    const stops = atmosphereStops(rings);
    expect(stops[0]!.offset).toBe(0);
    expect(stops[stops.length - 1]!.offset).toBe(1);
    expect(stops[stops.length - 1]!.alpha).toBe(0);
    for (let i = 1; i < stops.length; i += 1) {
      expect(stops[i]!.offset).toBeGreaterThan(stops[i - 1]!.offset);
      expect(stops[i]!.alpha).toBeLessThanOrEqual(stops[i - 1]!.alpha + 1e-12);
    }
    // At the surface every band is over it: the stepped drawing's darkest step.
    const all = rings.reduce((a, r) => r.alpha + a * (1 - r.alpha), 0);
    expect(stops[0]!.alpha).toBeCloseTo(all, 9);
  });

  it('keeps the stepped drawing where no ramp can be made (no canvas)', () => {
    expect(makeRamp([{ offset: 0, color: 0, alpha: 0 }])).toBeNull();
    const night = recorder();
    drawNight(night.g, frame, 1);
    expect(night.fills.length).toBeGreaterThan(10);
    const air = recorder();
    drawAtmosphereBands(air.g, frame, atmosphereRings(70_000, 5_600, 0x7ab6e6, 0x1f4f9c));
    expect(air.fills.length).toBe(6);
  });

  it('lays the clouds\' dusk and night as one overlay that matches the old per-slice tint', () => {
    const base = 0xf4f1ea;
    for (let i = 0; i <= 40; i += 1) {
      const angle = (Math.PI * i) / 40;
      const { color, alpha } = cloudShadeOverlay(Math.cos(angle));
      const overlaid = mixColor(base, color, alpha);
      const tinted = cloudTint(base, angle, 0);
      for (const shift of [16, 8, 0]) expect(Math.abs(((overlaid >> shift) & 255) - ((tinted >> shift) & 255))).toBeLessThanOrEqual(2);
    }
  });

  it('lays a round ramp so it starts on the inner edge and ends on the outer edge of every wedge', () => {
    const fake = { transform: null as Matrix | null } as unknown as FillGradient;
    const laid: { points: number[]; m: Matrix }[] = [];
    const g = {
      poly(points: number[]) {
        return {
          fill(style: FillGradient | { fill: FillGradient }) {
            const ramp = 'fill' in style && (style as { fill: FillGradient }).fill ? (style as { fill: FillGradient }).fill : (style as FillGradient);
            laid.push({ points, m: (ramp as unknown as { transform: Matrix }).transform });
          },
        };
      },
    };
    fillRadialRamp(g, fake, 10, -5, 100, 140, 12, 0.5, 0.2, 2.1);
    expect(laid.length).toBe(12);
    for (const { points, m } of laid) {
      // Outer corners first, then inner corners.
      expect(rampOffset(m, points[0]!, points[1]!)).toBeCloseTo(1, 6);
      expect(rampOffset(m, points[2]!, points[3]!)).toBeCloseTo(1, 6);
      expect(rampOffset(m, points[4]!, points[5]!)).toBeCloseTo(0, 6);
      expect(rampOffset(m, points[6]!, points[7]!)).toBeCloseTo(0, 6);
    }
  });

  it('changes the dusk glow and light halo smoothly, with no jumps between stops', () => {
    for (const stop of [duskGlowStop, haloStop]) {
      let last = stop(0);
      for (let i = 1; i <= 200; i += 1) {
        const next = stop(i / 200);
        for (const shift of [16, 8, 0]) expect(Math.abs(((next.color >> shift) & 255) - ((last.color >> shift) & 255))).toBeLessThanOrEqual(4);
        expect(next.alpha).toBeLessThanOrEqual(last.alpha + 1e-12);
        last = next;
      }
      expect(last.alpha).toBeCloseTo(0, 9);
    }
  });
});
