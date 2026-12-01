/**
 * Sampling a conic for the map (2026-12-01): a fixed number of points looked angular when zoomed in on a small or nearby
 * trajectory. The arc is cut into a base number of steps, and each step is split again and again while it is on screen and
 * still visibly curved or long, down to about two pixels; steps wholly off screen are not refined and break the line. Pure,
 * so it can be tested.
 */

export interface ConicPoint {
  readonly x: number;
  readonly y: number;
  readonly nu: number;
  /** True when the line is broken before this point (a moveTo): the stretch before it was off screen. */
  readonly gap: boolean;
}

export interface SampleOptions {
  /** Uniform steps before any refining. */
  readonly baseSteps?: number;
  /** How many times a step may be halved. */
  readonly maxDepth?: number;
  /** A step is fine once it is shorter than this on screen, or straighter than `flatPx`. */
  readonly chordPx?: number;
  readonly flatPx?: number;
  /** How far outside the screen still counts as on it. */
  readonly marginPx?: number;
  /** A hard cap on the points, to bound the cost of a pathological view. */
  readonly maxPoints?: number;
}

/** The points of the arc from `fromNu` to `toNu` (true anomalies), with `at` giving a screen point for a true anomaly. */
export function sampleConic(
  at: (nu: number) => { x: number; y: number },
  fromNu: number,
  toNu: number,
  view: { readonly width: number; readonly height: number },
  options: SampleOptions = {},
): ConicPoint[] {
  const baseSteps = options.baseSteps ?? 256;
  const maxDepth = options.maxDepth ?? 24;
  const chordPx = options.chordPx ?? 2.5;
  const flatPx = options.flatPx ?? 0.2;
  const margin = options.marginPx ?? 40;
  const maxPoints = options.maxPoints ?? 24000;
  const points: ConicPoint[] = [];
  const first = at(fromNu);
  points.push({ x: first.x, y: first.y, nu: fromNu, gap: false });

  /** Whether the triangle a, m, b, grown by half its size, may touch the screen. */
  const mayShow = (a: { x: number; y: number }, m: { x: number; y: number }, b: { x: number; y: number }): boolean => {
    const minX = Math.min(a.x, m.x, b.x);
    const maxX = Math.max(a.x, m.x, b.x);
    const minY = Math.min(a.y, m.y, b.y);
    const maxY = Math.max(a.y, m.y, b.y);
    const grow = Math.max(maxX - minX, maxY - minY) * 0.5 + margin;
    return maxX + grow >= 0 && minX - grow <= view.width && maxY + grow >= 0 && minY - grow <= view.height;
  };

  const refine = (nu0: number, p0: { x: number; y: number }, nu1: number, p1: { x: number; y: number }, depth: number): void => {
    const numid = (nu0 + nu1) / 2;
    const pm = at(numid);
    if (!mayShow(p0, pm, p1)) {
      points.push({ x: p1.x, y: p1.y, nu: nu1, gap: true });
      return;
    }
    const chord = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    // How far the middle of the arc lies off the straight chord.
    const bulge = chord > 0 ? Math.abs((p1.x - p0.x) * (p0.y - pm.y) - (p0.x - pm.x) * (p1.y - p0.y)) / chord : Math.hypot(pm.x - p0.x, pm.y - p0.y);
    const fine = chord < chordPx || (bulge < flatPx && chord < 12);
    if (depth >= maxDepth || fine || points.length >= maxPoints) {
      points.push({ x: p1.x, y: p1.y, nu: nu1, gap: false });
      return;
    }
    refine(nu0, p0, numid, pm, depth + 1);
    refine(numid, pm, nu1, p1, depth + 1);
  };

  let prevNu = fromNu;
  let prev = first;
  for (let i = 1; i <= baseSteps; i += 1) {
    const nu = fromNu + ((toNu - fromNu) * i) / baseSteps;
    const p = at(nu);
    refine(prevNu, prev, nu, p, 0);
    prevNu = nu;
    prev = p;
  }
  return points;
}

/**
 * Where a conic, followed forward from true anomaly `fromNu`, first comes down to `radiusM` (the ground), or null when it
 * never does. `p` is the semi-latus rectum and `e` the eccentricity: r = p / (1 + e cos ν), falling while sin ν < 0, so it
 * comes down through `radiusM` at ν = −acos((p / r − 1) / e), taken at or after `fromNu`.
 */
export function surfaceCrossingNu(p: number, e: number, radiusM: number, fromNu: number): number | null {
  if (e <= 0) return null;
  const cos = (p / radiusM - 1) / e;
  if (cos <= -1 || cos >= 1) return null;
  let nu = -Math.acos(cos);
  // An open conic comes down once, on its way in: behind the start, it never does again.
  if (e >= 1) return nu >= fromNu ? nu : null;
  while (nu < fromNu) nu += 2 * Math.PI;
  while (nu - 2 * Math.PI >= fromNu) nu -= 2 * Math.PI;
  return nu;
}
