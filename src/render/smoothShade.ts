import { FillGradient, Matrix } from 'pixi.js';

/**
 * Smooth color ramps for the world drawings (2026-12-13, the user: no "many steps" where a smooth gradient belongs, such as
 * between a planet's dark and light sides). A ramp is a one-pixel-high gradient texture, made once, laid along a direction
 * per draw by its matrix, so one ramp serves every world, every frame and every zoom. Drawing only.
 *
 * Making the texture needs a canvas; where there is none (the unit tests) `makeRamp` gives null and callers keep their
 * stepped drawing.
 */

/** One color stop of a ramp: `offset` 0 to 1 along it, an RGB color and its opacity. */
export interface RampStop {
  readonly offset: number;
  readonly color: number;
  readonly alpha: number;
}

/** Texels along a ramp: enough that the linear filtering between them reads as one smooth slope. */
const RAMP_TEXELS = 256;

let canvasWorks: boolean | null = null;

/** A ramp texture for these stops, or null where no canvas can make one. Build it once and keep it. */
export function makeRamp(stops: readonly RampStop[]): FillGradient | null {
  if (canvasWorks === false) return null;
  try {
    const gradient = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: RAMP_TEXELS, y: 0 },
      textureSpace: 'global',
      textureSize: RAMP_TEXELS,
      colorStops: stops.map((s) => ({
        offset: Math.min(1, Math.max(0, s.offset)),
        color: { r: (s.color >> 16) & 255, g: (s.color >> 8) & 255, b: s.color & 255, a: Math.min(1, Math.max(0, s.alpha)) },
      })),
    });
    // Built now, so the matrix set per draw is never replaced by the default one on first use.
    gradient.buildGradient();
    if (!gradient.texture) throw new Error('no ramp texture');
    canvasWorks = true;
    return gradient;
  } catch {
    canvasWorks = false;
    return null;
  }
}

/**
 * The matrix that lays a ramp from `origin` (offset 0) a distance `length` along the unit direction (`ex`, `ey`), in the
 * drawing's units. Across the ramp nothing changes.
 */
export function rampMatrix(originX: number, originY: number, ex: number, ey: number, length: number): Matrix {
  const s = length / RAMP_TEXELS;
  return new Matrix(ex * s, ey * s, -ey * length, ex * length, originX, originY);
}

/** Where along a ramp laid by `rampMatrix` a drawing point falls (0 at the origin, 1 at the far end). For tests. */
export function rampOffset(m: Matrix, x: number, y: number): number {
  const inv = m.clone().invert();
  return (inv.a * x + inv.c * y + inv.tx) / RAMP_TEXELS;
}

/** A ramp laid along a direction for one fill: a new matrix each time, so fills drawn earlier keep theirs. */
export function laidRamp(ramp: FillGradient, m: Matrix): FillGradient {
  ramp.transform = m;
  return ramp;
}

/** Smoothstep from 0 to 1. */
export function smooth01(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/** Stops sampling `f` (0..1 → color and alpha) evenly, so the canvas's straight joins follow a curve closely. */
export function sampledStops(count: number, f: (t: number) => { color: number; alpha: number }): RampStop[] {
  const out: RampStop[] = [];
  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    out.push({ offset: t, ...f(t) });
  }
  return out;
}

/** For tests: forget whether a canvas works. */
export function resetRampsForTests(): void {
  canvasWorks = null;
}

/** Anything a ramp can be filled into (a PixiJS Graphics). */
export interface RampTarget {
  poly(points: number[]): { fill(style: FillGradient | { fill: FillGradient; alpha: number }): unknown };
}

/**
 * A ramp laid outward from a centre: from radius `r0` (offset 0) to `r1` (offset 1), between two angles in the drawing's
 * own axes (whole round by default), in thin wedges each with the ramp along its middle. Next to each other the wedges
 * agree exactly where they meet, so the glow reads as one smooth round shape. `alpha` scales the whole ramp.
 */
export function fillRadialRamp(
  g: RampTarget,
  ramp: FillGradient,
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  wedges: number,
  alpha = 1,
  fromRad = 0,
  toRad = 2 * Math.PI,
  alphaAt?: (across: number) => number,
): void {
  if (r1 <= r0 || wedges < 1 || alpha <= 0) return;
  const span = toRad - fromRad;
  for (let i = 0; i < wedges; i += 1) {
    const a0 = fromRad + (span * i) / wedges;
    const a1 = fromRad + (span * (i + 1)) / wedges;
    const mid = (a0 + a1) / 2;
    const ex = Math.cos(mid);
    const ey = Math.sin(mid);
    // At a wedge's sides the ramp is r·cos(half the wedge) out: start it there, so it begins at r0 along the sides.
    const half = Math.cos((a1 - a0) / 2);
    const points = [cx + r1 * Math.cos(a0), cy + r1 * Math.sin(a0), cx + r1 * Math.cos(a1), cy + r1 * Math.sin(a1)];
    if (r0 > 0) points.push(cx + r0 * Math.cos(a1), cy + r0 * Math.sin(a1), cx + r0 * Math.cos(a0), cy + r0 * Math.sin(a0));
    else points.push(cx, cy);
    const share = alpha * (alphaAt ? alphaAt((i + 0.5) / wedges) : 1);
    if (share <= 0.002) continue;
    const m = rampMatrix(cx + ex * r0 * half, cy + ey * r0 * half, ex, ey, (r1 - r0) * half);
    g.poly(points).fill(share >= 1 ? laidRamp(ramp, m) : { fill: laidRamp(ramp, m), alpha: share });
  }
}
