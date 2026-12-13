import { describe, expect, it } from 'vitest';
import type { Graphics } from 'pixi.js';
import { atmosphereStops, drawAtmosphereBands, drawNight, facetCount, nightRampMatrix, nightShade, NIGHT_ALPHA, type PlanetFrame } from './planetShape';
import { atmosphereRings } from './skyColour';
import { makeRamp, rampMatrix, rampOffset, sampledStops, smooth01 } from './smoothShade';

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
});
