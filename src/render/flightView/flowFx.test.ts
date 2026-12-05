import { describe, expect, it } from 'vitest';
import type { Graphics } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';
import { drawReentryFx, flowShape, frontProfile } from './flowFx';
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

describe('flowFx re-entry effects', () => {
  const baseOutline = rocketOutline();
  const flow: Vec2 = { x: 0, y: -1 };

  it('varies glow size, brightness and colour across frames and along the hull', () => {
    const shape = flowShape(placeOutline(baseOutline, { x: 0, y: 0 }, Math.PI / 2, 0, 0), { x: 0, y: 0 }, flow, 9);
    const aGlow = mockGraphics();
    const aCore = mockGraphics();
    drawReentryFx(aGlow.g, aCore.g, shape, { strength: 0.85, timeS: 1.0, flicker: true, seed: 3 });

    const bGlow = mockGraphics();
    const bCore = mockGraphics();
    drawReentryFx(bGlow.g, bCore.g, shape, { strength: 0.85, timeS: 1.07, flicker: true, seed: 3 });

    // Frame-to-frame size (envelope tail x) and brightness vary.
    const tailA = Math.max(...aGlow.calls[0]!.pts.filter((_, idx) => idx % 2 === 0));
    const tailB = Math.max(...bGlow.calls[0]!.pts.filter((_, idx) => idx % 2 === 0));
    expect(Math.abs(tailA - tailB)).toBeGreaterThan(0.3);
    expect(Math.abs(aGlow.calls[0]!.alpha - bGlow.calls[0]!.alpha)).toBeGreaterThan(0.01);

    // Along-hull rim strips vary in colour and brightness within a single frame.
    const rimColors = new Set(aCore.calls.filter((c) => c.color !== undefined).map((c) => c.color));
    const rimAlphas = new Set(aCore.calls.filter((c) => c.color !== undefined).map((c) => c.alpha.toFixed(3)));
    expect(rimColors.size).toBeGreaterThan(3);
    expect(rimAlphas.size).toBeGreaterThan(3);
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
