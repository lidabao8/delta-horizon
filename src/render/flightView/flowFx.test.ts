import { describe, expect, it } from 'vitest';
import type { Graphics } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';
import { drawAeroFx, drawReentryFx, flowShape, frontProfile } from './flowFx';
import { placeOutline } from './reentry';

interface DrawCall {
  pts: number[];
  color?: number;
  fill?: unknown;
  alpha: number;
}

function mockGraphics(): { g: Graphics; calls: DrawCall[] } {
  const calls: DrawCall[] = [];
  const g = {
    poly(pts: number[]) {
      return {
        fill(style: { color?: number; fill?: unknown; alpha: number }) {
          calls.push({ pts, color: style.color, fill: style.fill, alpha: style.alpha });
          return g;
        },
      };
    },
  } as unknown as Graphics;
  return { g, calls };
}

/** A 64-point rounded-box rocket outline in the drawing frame. */
function rocketOutline(): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < 64; i += 1) {
    const a = (i / 64) * Math.PI * 2;
    pts.push({ x: Math.cos(a) * 1.2, y: Math.sin(a) * 4.5 });
  }
  return pts;
}

/** A sharp rectangular box outline (flat leading face and flat sides) in the drawing frame. */
function boxOutline(halfW = 1.2, halfH = 4.5): Vec2[] {
  const corners: Vec2[] = [
    { x: -halfW, y: -halfH },
    { x: halfW, y: -halfH },
    { x: halfW, y: halfH },
    { x: -halfW, y: halfH },
  ];
  const pts: Vec2[] = [];
  const perEdge = 16;
  for (let e = 0; e < 4; e += 1) {
    const a = corners[e]!;
    const b = corners[(e + 1) % 4]!;
    for (let i = 0; i < perEdge; i += 1) {
      const t = i / perEdge;
      pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return pts;
}

describe('flowFx re-entry effects', () => {
  const baseOutline = rocketOutline();
  const flow: Vec2 = { x: 0, y: -1 };

  it('varies glow size, brightness and colour smoothly across time and along the hull without jitter', () => {
    const shape = flowShape(placeOutline(baseOutline, { x: 0, y: 0 }, Math.PI / 2, 0, 0), { x: 0, y: 0 }, flow, 9);
    const aGlow = mockGraphics();
    const aCore = mockGraphics();
    drawReentryFx(aGlow.g, aCore.g, shape, { strength: 0.85, timeS: 1.0, flicker: true, seed: 3 });

    const bGlow = mockGraphics();
    const bCore = mockGraphics();
    drawReentryFx(bGlow.g, bCore.g, shape, { strength: 0.85, timeS: 1.25, flicker: true, seed: 3 });

    // Over a quarter-second, size (envelope tail x) and brightness drift noticeably.
    const tailA = Math.max(...aGlow.calls[0]!.pts.filter((_, idx) => idx % 2 === 0));
    const tailB = Math.max(...bGlow.calls[0]!.pts.filter((_, idx) => idx % 2 === 0));
    expect(Math.abs(tailA - tailB)).toBeGreaterThan(0.3);
    expect(Math.abs(aGlow.calls[0]!.alpha - bGlow.calls[0]!.alpha)).toBeGreaterThan(0.01);

    // Over a single 60 fps frame, changes stay small (low jitter).
    const nextGlow = mockGraphics();
    drawReentryFx(nextGlow.g, mockGraphics().g, shape, { strength: 0.85, timeS: 1.0 + 1 / 60, flicker: true, seed: 3 });
    const tailNext = Math.max(...nextGlow.calls[0]!.pts.filter((_, idx) => idx % 2 === 0));
    expect(Math.abs(tailNext - tailA)).toBeLessThan(1.0);
    expect(Math.abs(nextGlow.calls[0]!.alpha - aGlow.calls[0]!.alpha)).toBeLessThan(0.04);

    // Along-hull rim strips vary in colour and brightness within a single frame.
    const rimColors = new Set(aCore.calls.filter((c) => c.color !== undefined).map((c) => c.color));
    const rimAlphas = new Set(aCore.calls.filter((c) => c.color !== undefined).map((c) => c.alpha.toFixed(3)));
    expect(rimColors.size).toBeGreaterThan(3);
    expect(rimAlphas.size).toBeGreaterThan(3);
  });

  it('keeps the hot leading edge ripple-free and uses fewer thin streak lines', () => {
    const shape = flowShape(placeOutline(baseOutline, { x: 0, y: 0 }, Math.PI / 2, 0, 0), { x: 0, y: 0 }, flow, 9);
    const steadyGlow = mockGraphics();
    const steadyCore = mockGraphics();
    drawReentryFx(steadyGlow.g, steadyCore.g, shape, { strength: 0.85, timeS: 1.0, flicker: false, seed: 3 });

    const activeGlow = mockGraphics();
    const activeCore = mockGraphics();
    drawReentryFx(activeGlow.g, activeCore.g, shape, { strength: 0.85, timeS: 1.0, flicker: true, seed: 3 });

    // Leading-face envelope points (first 24 vertices = 48 coordinates) are identical with or without flicker.
    expect(activeGlow.calls[0]!.pts.slice(0, 48)).toEqual(steadyGlow.calls[0]!.pts.slice(0, 48));

    // Rim strip polygons on core have identical geometry (no thickness ripples).
    const steadyRims = steadyCore.calls.filter((c) => c.color !== undefined).map((c) => c.pts);
    const activeRims = activeCore.calls.filter((c) => c.color !== undefined).map((c) => c.pts);
    expect(activeRims).toEqual(steadyRims);

    // Aero streaks emit only 2 clean flank rays.
    const aero = mockGraphics();
    drawAeroFx(aero.g, shape, { mach: 1.4, vapor: 0, shock: 0, streaks: 0.8, timeS: 1.0, flicker: true, seed: 2 });
    expect(aero.calls.length).toBe(2);
  });

  it('tracks vessel rotation smoothly without leading-face stutter', () => {
    const steps = 90;
    let prev = frontProfile(flowShape(placeOutline(baseOutline, { x: 0, y: 0 }, 0, 0, 0), { x: 0, y: 0 }, flow, 9), 24);
    let maxJump = 0;
    for (let i = 1; i <= steps; i += 1) {
      const angle = (i / steps) * (Math.PI / 2);
      const curr = frontProfile(flowShape(placeOutline(baseOutline, { x: 0, y: 0 }, angle, 0, 0), { x: 0, y: 0 }, flow, 9), 24);
      expect(curr.length).toBe(24);
      for (let j = 0; j < curr.length; j += 1) {
        const jump = Math.hypot(curr[j]!.x - prev[j]!.x, curr[j]!.y - prev[j]!.y);
        if (jump > maxJump) maxJump = jump;
      }
      prev = curr;
    }
    // 1-degree step on a 4.5 m half-length hull moves points a fraction of a metre (measured max ~0.42 m where the outline is steep); no vertex-pop jumps.
    expect(maxJump).toBeLessThan(0.5);
  });

  it('stays steady on flat and angular faces when wobbling across 0 deg AoA', () => {
    const box = boxOutline(1.2, 4.5);
    const angles = [-0.004, -0.002, 0, 0.002, 0.004];
    let prevFace = frontProfile(flowShape(placeOutline(box, { x: 0, y: 0 }, Math.PI / 2 + angles[0]!, 0, 0), { x: 0, y: 0 }, flow, 9), 24);
    let prevAero = mockGraphics();
    drawAeroFx(prevAero.g, flowShape(placeOutline(box, { x: 0, y: 0 }, Math.PI / 2 + angles[0]!, 0, 0), { x: 0, y: 0 }, flow, 9), {
      mach: 1.3,
      vapor: 0.8,
      shock: 0.8,
      streaks: 0.8,
      timeS: 0,
      flicker: false,
      seed: 1,
    });

    for (let i = 1; i < angles.length; i += 1) {
      const shape = flowShape(placeOutline(box, { x: 0, y: 0 }, Math.PI / 2 + angles[i]!, 0, 0), { x: 0, y: 0 }, flow, 9);
      const currFace = frontProfile(shape, 24);
      for (let j = 0; j < currFace.length; j += 1) {
        expect(Math.hypot(currFace[j]!.x - prevFace[j]!.x, currFace[j]!.y - prevFace[j]!.y)).toBeLessThan(0.1);
      }
      const currAero = mockGraphics();
      drawAeroFx(currAero.g, shape, { mach: 1.3, vapor: 0.8, shock: 0.8, streaks: 0.8, timeS: 0, flicker: false, seed: 1 });
      // Vapor shell anchor x0 (call 0, pts[0]) and shock tip y (call 1, pts[1]) do not snap across the flat face.
      expect(Math.abs(currAero.calls[0]!.pts[0]! - prevAero.calls[0]!.pts[0]!)).toBeLessThan(0.15);
      expect(Math.abs(currAero.calls[1]!.pts[1]! - prevAero.calls[1]!.pts[1]!)).toBeLessThan(0.15);
      prevFace = currFace;
      prevAero = currAero;
    }
  });

  it('sparks fly off 3–4x faster and fade out quickly', () => {
    const shape = flowShape(placeOutline(baseOutline, { x: 0, y: 0 }, Math.PI / 2, 0, 0), { x: 0, y: 0 }, flow, 9);
    const t0Core = mockGraphics();
    drawReentryFx(mockGraphics().g, t0Core.g, shape, { strength: 0.9, timeS: 0.0, flicker: false, seed: 1 });
    const t1Core = mockGraphics();
    drawReentryFx(mockGraphics().g, t1Core.g, shape, { strength: 0.9, timeS: 0.05, flicker: false, seed: 1 });

    const sparks0 = t0Core.calls.filter((c) => c.fill !== undefined);
    const sparks1 = t1Core.calls.filter((c) => c.fill !== undefined);
    expect(sparks0.length).toBeGreaterThan(0);

    // Measure downstream travel of sparks that did not wrap over dt = 0.05 s.
    const speeds: number[] = [];
    for (let i = 0; i < Math.min(sparks0.length, sparks1.length); i += 1) {
      const dx = sparks1[i]!.pts[0]! - sparks0[i]!.pts[0]!;
      if (dx > 0) speeds.push(dx / 0.05);
    }
    expect(speeds.length).toBeGreaterThan(0);
    // Envelope length at s = 0.9 is ~67.5 m; 3–4x old (~1.15/s) means > 150 m/s downstream speed.
    expect(Math.max(...speeds)).toBeGreaterThan(150);
  });
});
