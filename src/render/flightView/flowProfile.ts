/**
 * Smooth flow curves (2026-12-17, sixth round), for the flow shader (`flowShader.ts`). Drawing only.
 *
 * The user saw the bright line near the hull zig-zag along its length, jump in steps as the craft turned, and run thicker in some
 * directions: it followed the 48 row fronts piece by piece (`flowRows.ts`), and its width was measured in a skewed unit. Now three
 * smooth curves across the flow carry the effects, each sampled at `PROFILE_N` points on a grid that is fixed to the vessel's
 * centre (so it does not slide as the craft turns):
 *
 * - the face: where the air meets the craft. The lowest of cones (`FACE_SLOPE`) set on every edge of the real silhouette, found
 *   exactly per edge, so it moves continuously with every turn; then every notch where two parts meet is filled and rounded.
 * - the shock: one bow wave standing off the face, opening at the Mach angle, rounded and smoothed the same way.
 * - the plasma sheath: the re-entry glow's edge, opening at the envelope's spread.
 *
 * The shader reads each curve as a smooth spline and measures true distance from it, so every line has the same width all round.
 */

export const PROFILE_N = 64;

/** How steeply the face curve may rise across the flow (m downstream per m across): about 76° from the flow. */
export const FACE_SLOPE = 4;

/** A curve sampled at PROFILE_N evenly spaced points from −half to +half across the flow. */
export interface FlowCurve {
  half: number;
  readonly v: Float64Array;
}

export function makeFlowCurve(): FlowCurve {
  return { half: 1, v: new Float64Array(PROFILE_N) };
}

const scratch = { xs: new Float64Array(0), ys: new Float64Array(0), hard: new Float64Array(PROFILE_N), terms: new Float64Array(PROFILE_N) };

/** The silhouette's radius about the centre (m): the farthest corner from it. It does not change as the craft turns. */
export function silhouetteRadius(quads: Float64Array, offsetX: number, offsetY: number): number {
  let r2 = 0;
  for (let i = 0; i + 1 < quads.length; i += 2) {
    const x = quads[i]! + offsetX;
    const y = quads[i + 1]! + offsetY;
    r2 = Math.max(r2, x * x + y * y);
  }
  return Math.sqrt(r2);
}

/** The grid position of sample i of a curve. */
export function curveY(curve: FlowCurve, i: number): number {
  return -curve.half + (2 * curve.half * i) / (PROFILE_N - 1);
}

/**
 * The face curve of `quads` (drawing frame, eight numbers a piece) turned into the flow frame like `flowRows`: each point p goes to
 * R(turnRad) · (p + offset). `radius` is `silhouetteRadius` (the grid reaches a little past it). Returns false when there is
 * nothing to draw.
 */
export function faceCurve(quads: Float64Array, turnRad: number, offsetX: number, offsetY: number, radius: number, out: FlowCurve): boolean {
  const n = quads.length / 2;
  if (n < 4 || !(radius > 1e-6)) return false;
  if (scratch.xs.length < n) {
    scratch.xs = new Float64Array(n);
    scratch.ys = new Float64Array(n);
  }
  const { xs, ys, hard } = scratch;
  const c = Math.cos(turnRad);
  const s = Math.sin(turnRad);
  for (let i = 0; i < n; i += 1) {
    const px = quads[i * 2]! + offsetX;
    const py = quads[i * 2 + 1]! + offsetY;
    xs[i] = c * px - s * py;
    ys[i] = s * px + c * py;
  }
  out.half = 1.08 * radius;
  const k = FACE_SLOPE;
  // Cones with tips rounded over this width, so a sharp nose gives a round cap, not a point.
  const round = 0.04 * radius;
  hard.fill(Infinity);
  for (let q = 0; q + 3 < n; q += 4) {
    for (let e = 0; e < 4; e += 1) {
      const ia = q + e;
      const ib = q + ((e + 1) & 3);
      const ax = xs[ia]!;
      const ay = ys[ia]!;
      const dx = xs[ib]! - ax;
      const dy = ys[ib]! - ay;
      // Along the edge, x + k·hyp(y − y(t)) is convex in t: its least value is at the turning point (if any) or an end.
      const slope = Math.abs(dy) > 1e-9 ? dx / (k * dy) : Infinity;
      const turn = Math.abs(slope) < 1 ? (round * slope) / Math.sqrt(1 - slope * slope) : 0;
      for (let i = 0; i < PROFILE_N; i += 1) {
        const u0 = curveY(out, i) - ay;
        let best = Math.min(coneAt(ax, dx, u0, dy, 0, k, round), coneAt(ax, dx, u0, dy, 1, k, round));
        if (Math.abs(slope) < 1) {
          const t = Math.min(1, Math.max(0, (u0 - turn) / dy));
          best = Math.min(best, coneAt(ax, dx, u0, dy, t, k, round));
        }
        if (best < hard[i]!) hard[i] = best;
      }
    }
  }
  // Smooth it: a blurred copy fills and rounds every notch where two parts' cones meet (it lies upstream there), and a soft
  // minimum of the two keeps the plain curve on the faces and noses (where the blur would sink into the hull).
  const h = (2 * out.half) / (PROFILE_N - 1);
  const sigma = 0.08 * radius;
  const reach = Math.ceil((3 * sigma) / h);
  const kap = 0.01 * radius;
  for (let i = 0; i < PROFILE_N; i += 1) {
    let sum = 0;
    let weight = 0;
    for (let j = i - reach; j <= i + reach; j += 1) {
      // Past the grid's ends the curve goes on rising at the cone slope.
      const v = j < 0 ? hard[0]! - k * j * h : j >= PROFILE_N ? hard[PROFILE_N - 1]! + k * (j - PROFILE_N + 1) * h : hard[j]!;
      const w = Math.exp(-0.5 * (((i - j) * h) / sigma) ** 2);
      sum += w * v;
      weight += w;
    }
    const blurred = sum / weight;
    const plain = hard[i]!;
    const low = Math.min(plain, blurred);
    out.v[i] = low - kap * Math.log(Math.exp(-(plain - low) / kap) + Math.exp(-(blurred - low) / kap));
  }
  return true;
}

function coneAt(ax: number, dx: number, u0: number, dy: number, t: number, k: number, round: number): number {
  const u = u0 - t * dy;
  return ax + t * dx + k * (Math.sqrt(u * u + round * round) - round);
}

/**
 * A curve that opens from `source` (on a grid from −sourceHalf to +sourceHalf) at `slope` (m downstream per m across), standing
 * `ahead` m upstream of it, with its tip rounded over `round` m and its creases softened over about `soft` m. `out.half` must be
 * set first. Never lies downstream of the plain lowest cone by more than rounding.
 */
export function softCones(source: Float64Array, sourceHalf: number, out: FlowCurve, slope: number, round: number, soft: number, ahead: number): void {
  const terms = scratch.terms;
  const kap = Math.max(1e-6, soft);
  // When out is the source, read a copy.
  const src = source === out.v ? Float64Array.from(source) : source;
  for (let i = 0; i < PROFILE_N; i += 1) {
    const y = curveY(out, i);
    let low = Infinity;
    for (let j = 0; j < PROFILE_N; j += 1) {
      const d = y - (-sourceHalf + (2 * sourceHalf * j) / (PROFILE_N - 1));
      const v = src[j]! + slope * (Math.sqrt(d * d + round * round) - round);
      terms[j] = v;
      if (v < low) low = v;
    }
    let sum = 0;
    for (let j = 0; j < PROFILE_N; j += 1) sum += Math.exp(-(terms[j]! - low) / kap);
    out.v[i] = low - kap * Math.log(sum) - ahead;
  }
}

/** The lowest and highest values of a curve's samples. */
export function curveRange(curve: FlowCurve): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const v of curve.v) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, max };
}
