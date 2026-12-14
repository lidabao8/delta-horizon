/**
 * Clipping for the shapes painted on a world's face (rocky patches, gas giant bands and storms). Every shape is convex, so
 * one Sutherland–Hodgman pass cuts any outline (even a faceted, hilly one) down to the part inside the shape. That lets the
 * same shapes be drawn at every zoom: whole from far off, or only the piece in view close up, with no shape cut off or
 * swapped for another as the view zooms. Drawing only.
 */

/** A drawing surface: PixiJS Graphics, or a recorder in tests. */
export interface FillTarget {
  poly(points: number[]): { fill(style: number | { color: number; alpha: number }): unknown };
}

/** An axis-aligned box in the drawing's units, to keep a close-up's polygons near the view. */
export interface ClipBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** Twice the signed area of a flat [x0, y0, x1, y1, ...] polygon. */
export function signedArea2(points: readonly number[]): number {
  let s = 0;
  const n = points.length / 2;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    s += points[2 * i]! * points[2 * j + 1]! - points[2 * j]! * points[2 * i + 1]!;
  }
  return s;
}

/**
 * An outline ready to be cut many times (a giant's cloud body under all its bands and ripples): its points in runs of a few,
 * each run with its bounding box, so a cut can pass over a whole run wholly inside or outside a shape's edge at once.
 */
export interface ClipSubject {
  readonly points: readonly number[];
  readonly runs: readonly Run[];
}

interface Run {
  /** Flat [x0, y0, x1, y1, ...]; never empty. */
  pts: number[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Whether this pass made the run (so it may still grow); runs passed over whole are shared, never changed. */
  own: boolean;
}

const RUN_POINTS = 16;
/** Below this many points a plain point-by-point cut is quicker than making runs. */
const RUNS_FROM_POINTS = 64;

function makeRuns(points: readonly number[]): Run[] {
  const runs: Run[] = [];
  for (let i = 0; i + 1 < points.length; i += 2 * RUN_POINTS) {
    const pts = points.slice(i, Math.min(points.length, i + 2 * RUN_POINTS));
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let j = 0; j + 1 < pts.length; j += 2) {
      const x = pts[j]!;
      const y = pts[j + 1]!;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    runs.push({ pts, x0, y0, x1, y1, own: false });
  }
  return runs;
}

/** An outline prepared once for many cuts (`clipToConvex`, `fillClipped`): the same results, much less work. */
export function clipSubject(points: readonly number[]): ClipSubject {
  return { points, runs: makeRuns(points) };
}

/**
 * The part of `subject` (any simple polygon) inside the convex polygon `clip`, either way round. Empty if none.
 * One Sutherland–Hodgman pass per edge of `clip`. (2026-12-13 speed pass: a big outline is cut in runs of points, and a run
 * whose box lies wholly on one side of an edge is passed over at once: kept whole or dropped, only its last point's link to
 * the next run looked at. The points made are exactly those the point-by-point cut makes, in the same order.)
 */
export function clipToConvex(subject: readonly number[] | ClipSubject, clip: readonly number[]): number[] {
  const m = clip.length / 2;
  const points = isPrepared(subject) ? subject.points : subject;
  if (m < 3 || points.length < 6) return [];
  if (!isPrepared(subject) && points.length < 2 * RUNS_FROM_POINTS) return clipPointwise(points, clip);
  const sign = signedArea2(clip) >= 0 ? 1 : -1;
  let runs: readonly Run[] = isPrepared(subject) ? subject.runs : makeRuns(points);
  let count = points.length;
  for (let e = 0; e < m && count >= 6; e += 1) {
    const ax = clip[2 * e]!;
    const ay = clip[2 * e + 1]!;
    const e1 = (e + 1) % m;
    // side(x, y) = sign * (ex * (y - ay) - ey * (x - ax)), as in the point-by-point cut.
    const ex = clip[2 * e1]! - ax;
    const ey = clip[2 * e1 + 1]! - ay;
    const side = (x: number, y: number) => sign * (ex * (y - ay) - ey * (x - ax));
    const out: Run[] = [];
    let outCount = 0;
    const put = (x: number, y: number) => {
      let last = out[out.length - 1];
      if (!last || !last.own || last.pts.length >= 2 * RUN_POINTS) {
        last = { pts: [], x0: x, y0: y, x1: x, y1: y, own: true };
        out.push(last);
      }
      last.pts.push(x, y);
      if (x < last.x0) last.x0 = x;
      if (x > last.x1) last.x1 = x;
      if (y < last.y0) last.y0 = y;
      if (y > last.y1) last.y1 = y;
      outCount += 2;
    };
    // How far rounding could move a side value here: runs this close to the edge are cut point by point.
    const scaleE = Math.abs(ex) + Math.abs(ey);
    const k = runs.length;
    for (let r = 0; r < k; r += 1) {
      const run = runs[r]!;
      const next = runs[r + 1 === k ? 0 : r + 1]!;
      const pts = run.pts;
      const n = pts.length;
      // The side value's least and greatest over the run's box, at two of its corners.
      const minX = -sign * ey >= 0 ? run.x0 : run.x1;
      const maxX = -sign * ey >= 0 ? run.x1 : run.x0;
      const minY = sign * ex >= 0 ? run.y0 : run.y1;
      const maxY = sign * ex >= 0 ? run.y1 : run.y0;
      const lo = side(minX, minY);
      const hi = side(maxX, maxY);
      const tol = 1e-9 * scaleE * (Math.abs(run.x0) + Math.abs(run.x1) + Math.abs(run.y0) + Math.abs(run.y1) + Math.abs(ax) + Math.abs(ay) + 1);
      if (lo > tol || hi < -tol) {
        const inside = lo > tol;
        if (inside) {
          if (n > 0) {
            out.push(run.own ? { ...run, pts: run.pts, own: false } : run);
            outCount += n;
          }
        }
        // Only the link from the run's last point to the next run's first can cross the edge.
        const px = pts[n - 2]!;
        const py = pts[n - 1]!;
        const qx = next.pts[0]!;
        const qy = next.pts[1]!;
        const sp = side(px, py);
        const sq = side(qx, qy);
        if ((sp >= 0) !== (sq >= 0)) {
          const t = sp / (sp - sq);
          put(px + (qx - px) * t, py + (qy - py) * t);
        }
        continue;
      }
      for (let i = 0; i < n; i += 2) {
        const px = pts[i]!;
        const py = pts[i + 1]!;
        const qx = i + 2 < n ? pts[i + 2]! : next.pts[0]!;
        const qy = i + 2 < n ? pts[i + 3]! : next.pts[1]!;
        const sp = side(px, py);
        const sq = side(qx, qy);
        if (sp >= 0) put(px, py);
        if ((sp >= 0) !== (sq >= 0)) {
          const t = sp / (sp - sq);
          put(px + (qx - px) * t, py + (qy - py) * t);
        }
      }
    }
    runs = out;
    count = outCount;
  }
  if (count < 6) return [];
  const result: number[] = new Array(count);
  let w = 0;
  for (const run of runs) for (let i = 0; i < run.pts.length; i += 1) result[w++] = run.pts[i]!;
  return result;
}

function isPrepared(subject: readonly number[] | ClipSubject): subject is ClipSubject {
  return !Array.isArray(subject);
}

/** The point-by-point cut, for small outlines (and the reference the run cut is tested against). */
export function clipPointwise(subject: readonly number[], clip: readonly number[]): number[] {
  const m = clip.length / 2;
  const sign = signedArea2(clip) >= 0 ? 1 : -1;
  let out: number[] = subject.slice();
  for (let e = 0; e < m && out.length >= 6; e += 1) {
    const ax = clip[2 * e]!;
    const ay = clip[2 * e + 1]!;
    const e1 = (e + 1) % m;
    const ex = clip[2 * e1]! - ax;
    const ey = clip[2 * e1 + 1]! - ay;
    const input = out;
    out = [];
    const n = input.length / 2;
    for (let i = 0; i < n; i += 1) {
      const j = i + 1 === n ? 0 : i + 1;
      const px = input[2 * i]!;
      const py = input[2 * i + 1]!;
      const qx = input[2 * j]!;
      const qy = input[2 * j + 1]!;
      const sp = sign * (ex * (py - ay) - ey * (px - ax));
      const sq = sign * (ex * (qy - ay) - ey * (qx - ax));
      if (sp >= 0) out.push(px, py);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push(px + (qx - px) * t, py + (qy - py) * t);
      }
    }
  }
  return out.length >= 6 ? out : [];
}

/** A box as a polygon. */
export function boxPolygon(box: ClipBox): number[] {
  return [box.x0, box.y0, box.x1, box.y0, box.x1, box.y1, box.x0, box.y1];
}

/** Fills `subject` cut to the convex `shape` (and to `box`, if given). Draws nothing when nothing is left. */
export function fillClipped(
  g: FillTarget,
  subject: readonly number[] | ClipSubject,
  shape: readonly number[],
  style: number | { color: number; alpha: number },
  box?: ClipBox,
): void {
  if (box) {
    // A shape wholly outside the box shows nothing: skip the cut.
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i + 1 < shape.length; i += 2) {
      x0 = Math.min(x0, shape[i]!);
      x1 = Math.max(x1, shape[i]!);
      y0 = Math.min(y0, shape[i + 1]!);
      y1 = Math.max(y1, shape[i + 1]!);
    }
    if (x1 < box.x0 || x0 > box.x1 || y1 < box.y0 || y0 > box.y1) return;
  }
  let pts = clipToConvex(subject, shape);
  if (box && pts.length >= 6) pts = clipToConvex(pts, boxPolygon(box));
  if (pts.length >= 6) g.poly(pts).fill(style);
}

/** A small deterministic hash of an integer to [0, 1). */
export function hash01(k: number): number {
  let x = Math.imul(k | 0, 0x27d4eb2d) ^ 0x165667b1;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** A seed from a world's id. */
export function seedFromId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}
