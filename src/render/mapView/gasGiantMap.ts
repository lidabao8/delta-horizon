/** Minimal PixiJS Graphics surface used by the map's ring renderer, kept narrow for unit tests. */
export interface MapGraphics {
  circle(x: number, y: number, radius: number): MapGraphics;
  poly(points: number[]): MapGraphics;
  fill(style: number | { color: number; alpha?: number }): MapGraphics;
  stroke(style: { width: number; color: number; alpha?: number }): MapGraphics;
}

/** One concentric band of a planetary ring system, measured in multiples of the planet's radius. */
export interface MapRingBand {
  readonly innerRatio: number;
  readonly outerRatio: number;
  readonly color: number;
  readonly alpha: number;
}

/** Concentric rings drawn in the 2D orbital plane around a body (Titanus). */
export interface MapRings {
  readonly innerRatio: number;
  readonly outerRatio: number;
  readonly bands: readonly MapRingBand[];
}

/** Titanus's ring system: faint inner C-ring, bright B-ring, Cassini-style gap, outer A-ring and F-ringlet, all clear of the 600 km atmosphere (1.143 R). */
export const TITANUS_RINGS: MapRings = {
  innerRatio: 1.28,
  outerRatio: 2.32,
  bands: [
    { innerRatio: 1.28, outerRatio: 1.48, color: 0x9c8964, alpha: 0.18 },
    { innerRatio: 1.48, outerRatio: 1.72, color: 0xe6d6a6, alpha: 0.46 },
    { innerRatio: 1.72, outerRatio: 1.88, color: 0xf6ecd0, alpha: 0.54 },
    { innerRatio: 1.97, outerRatio: 2.24, color: 0xd9c58f, alpha: 0.36 },
    { innerRatio: 2.28, outerRatio: 2.32, color: 0xe6d6a6, alpha: 0.22 },
  ],
};

const TWO_PI = 2 * Math.PI;
const SMALL_RING_PX = 8;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Linearly blends two 24-bit RGB colors. */
export function mixColor(a: number, b: number, t: number): number {
  const f = clamp(t, 0, 1);
  const r = Math.round(((a >> 16) & 0xff) * (1 - f) + ((b >> 16) & 0xff) * f);
  const g = Math.round(((a >> 8) & 0xff) * (1 - f) + ((b >> 8) & 0xff) * f);
  const bl = Math.round((a & 0xff) * (1 - f) + (b & 0xff) * f);
  return (r << 16) | (g << 8) | bl;
}

/** Scales a 24-bit RGB color's brightness by `factor`. */
export function darkenColor(color: number, factor: number): number {
  return mixColor(0x000000, color, factor);
}

/** Half-angle (radians) of a planet's cylindrical shadow cast onto a concentric ring at `radiusRatio` × R. */
export function ringShadowHalfAngle(radiusRatio: number): number {
  return radiusRatio <= 1 ? Math.PI / 2 : Math.asin(1 / radiusRatio);
}

/**
 * Builds a closed annular sector polygon in screen coordinates (y-down) from world angles (y-up).
 * The outer edge runs `outerStartRad -> outerEndRad` and the inner edge returns `innerEndRad -> innerStartRad`.
 */
export function ringArcPolygon(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  outerStartRad: number,
  outerEndRad: number,
  innerStartRad: number,
  innerEndRad: number,
  steps: number,
): number[] {
  const n = Math.max(2, steps);
  const points: number[] = [];
  for (let i = 0; i <= n; i += 1) {
    const a = outerStartRad + (outerEndRad - outerStartRad) * (i / n);
    points.push(cx + rOut * Math.cos(a), cy - rOut * Math.sin(a));
  }
  for (let i = 0; i <= n; i += 1) {
    const a = innerEndRad + (innerStartRad - innerEndRad) * (i / n);
    points.push(cx + rIn * Math.cos(a), cy - rIn * Math.sin(a));
  }
  return points;
}

/** Draws concentric planetary rings in the 2D orbital plane, with the planet's shadow cast away from the star. */
export function drawPlanetRings(
  g: MapGraphics,
  cx: number,
  cy: number,
  radiusPx: number,
  rings: MapRings,
  sunRad: number | null,
): void {
  if (radiusPx <= 0 || rings.bands.length === 0) return;
  if (radiusPx < SMALL_RING_PX) {
    const rIn = rings.innerRatio * radiusPx;
    const rOut = rings.outerRatio * radiusPx;
    const representative = rings.bands[Math.floor(rings.bands.length / 2)]!;
    g.circle(cx, cy, (rIn + rOut) / 2).stroke({
      width: Math.max(1.2, rOut - rIn),
      color: representative.color,
      alpha: 0.42,
    });
    return;
  }

  // One grid of corners for every band (a power of two, so corners stay put as the map zooms): neighbouring bands share
  // their edge circles exactly, so no thin seam flickers between them (2026-12-13, the user: no z-fighting on Titanus).
  const grid = ringGridSteps(rings.outerRatio * radiusPx);
  for (const band of rings.bands) {
    const rIn = band.innerRatio * radiusPx;
    const rOut = band.outerRatio * radiusPx;
    if (rOut <= rIn) continue;
    if (sunRad === null) {
      g.poly(ringGridPolygon(cx, cy, rIn, rOut, 0, TWO_PI, 0, TWO_PI, grid)).fill({ color: band.color, alpha: band.alpha });
      continue;
    }
    const shadowRad = sunRad + Math.PI;
    const dIn = ringShadowHalfAngle(band.innerRatio);
    const dOut = ringShadowHalfAngle(band.outerRatio);
    const litPoly = ringGridPolygon(cx, cy, rIn, rOut, shadowRad + dOut, shadowRad + TWO_PI - dOut, shadowRad + dIn, shadowRad + TWO_PI - dIn, grid);
    g.poly(litPoly).fill({ color: band.color, alpha: band.alpha });
    const shadowPoly = ringGridPolygon(cx, cy, rIn, rOut, shadowRad - dOut, shadowRad + dOut, shadowRad - dIn, shadowRad + dIn, grid);
    g.poly(shadowPoly).fill({ color: darkenColor(band.color, 0.22), alpha: band.alpha * 0.72 });
  }
}

/** Corners round the rings for their size on screen: a power of two from 64 to 512. */
export function ringGridSteps(outerPx: number): number {
  const ideal = Math.max(1, outerPx * 0.35);
  return Math.min(512, Math.max(64, 2 ** Math.round(Math.log2(ideal))));
}

/** Points along a circle from `fromRad` to `toRad` (from < to, world angles, y up): the ends and the grid's corners between. */
function pushGridArc(out: number[], cx: number, cy: number, r: number, fromRad: number, toRad: number, grid: number, reverse: boolean): void {
  const step = TWO_PI / grid;
  const angles = [fromRad];
  for (let i = Math.floor(fromRad / step) + 1; i * step < toRad - 1e-9; i += 1) angles.push(i * step);
  angles.push(toRad);
  if (reverse) angles.reverse();
  for (const a of angles) out.push(cx + r * Math.cos(a), cy - r * Math.sin(a));
}

/** An annular sector like `ringArcPolygon`, its corners on a grid shared by every band. */
export function ringGridPolygon(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  outerStartRad: number,
  outerEndRad: number,
  innerStartRad: number,
  innerEndRad: number,
  grid: number,
): number[] {
  const points: number[] = [];
  pushGridArc(points, cx, cy, rOut, outerStartRad, outerEndRad, grid, false);
  pushGridArc(points, cx, cy, rIn, innerStartRad, innerEndRad, grid, true);
  return points;
}
