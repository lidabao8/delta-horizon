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

/** The part of `subject` (any simple polygon) inside the convex polygon `clip`, either way round. Empty if none. */
export function clipToConvex(subject: readonly number[], clip: readonly number[]): number[] {
  const m = clip.length / 2;
  if (m < 3 || subject.length < 6) return [];
  const sign = signedArea2(clip) >= 0 ? 1 : -1;
  let out: number[] = subject.slice();
  for (let e = 0; e < m && out.length >= 6; e += 1) {
    const ax = clip[2 * e]!;
    const ay = clip[2 * e + 1]!;
    const bx = clip[2 * ((e + 1) % m)]!;
    const by = clip[2 * ((e + 1) % m) + 1]!;
    const side = (x: number, y: number) => sign * ((bx - ax) * (y - ay) - (by - ay) * (x - ax));
    const input = out;
    out = [];
    const n = input.length / 2;
    for (let i = 0; i < n; i += 1) {
      const px = input[2 * i]!;
      const py = input[2 * i + 1]!;
      const qx = input[2 * ((i + 1) % n)]!;
      const qy = input[2 * ((i + 1) % n) + 1]!;
      const sp = side(px, py);
      const sq = side(qx, qy);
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
  subject: readonly number[],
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
