import { ExtensionType, extensions } from 'pixi.js';
import { earcut } from 'pixi.js';

/**
 * 2026-12-13 speed pass: a faster way to fill big outlines. Nearly every large shape the game fills (a world's layers seen
 * close up, bands of air, seas, biome strips, cloud decks, a gas giant's bands) is "monotone": a line swept across it in some
 * direction meets its inside in one piece at every moment. Such a shape can be cut into triangles in one pass along that line
 * (the textbook monotone-polygon method), which covers exactly the same pixels as Pixi's general cutting (earcut) at a small
 * part of its cost: earcut over shapes of hundreds of corners, many times a frame, was most of a frame near the ground.
 *
 * Shapes that are not monotone in any direction tried, small shapes and shapes with holes are cut by earcut as before.
 */

/** Below this many corners earcut is cheap enough and is kept. */
const MIN_POINTS = 24;

/** Orientation of (b - a) × (c - a): positive for a left turn in the drawing's axes. */
function orient(p: ArrayLike<number>, a: number, b: number, c: number): number {
  const ax = p[2 * a]!;
  const ay = p[2 * a + 1]!;
  return (p[2 * b]! - ax) * (p[2 * c + 1]! - ay) - (p[2 * b + 1]! - ay) * (p[2 * c]! - ax);
}

/**
 * Triangles (as index triples into `points`, x, y pairs) of a polygon that is monotone along (dx, dy), or null when it is not
 * monotone that way or is too degenerate to cut this way. Exported for tests.
 */
export function monotoneTriangles(points: ArrayLike<number>, dx: number, dy: number): number[] | null {
  const n = points.length >> 1;
  if (n < 3) return null;
  // Order along the direction, ties broken across it, so the order is strict for distinct points.
  const key = new Float64Array(n);
  const side = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const x = points[2 * i]!;
    const y = points[2 * i + 1]!;
    key[i] = x * dx + y * dy;
    side[i] = -x * dy + y * dx;
  }
  const above = (a: number, b: number): boolean => key[a]! > key[b]! || (key[a] === key[b] && side[a]! > side[b]!);
  // Monotone: going round, the order turns from falling to rising exactly once each way (one top, one bottom). Repeated points
  // (equal in both) make the order ambiguous: leave those shapes to earcut.
  let top = 0;
  let bottom = 0;
  let turns = 0;
  let prevFalling: boolean | null = null;
  for (let i = 0; i < n; i += 1) {
    const j = i + 1 === n ? 0 : i + 1;
    if (key[i] === key[j] && side[i] === side[j]) return null;
    if (above(i, top)) top = i;
    if (above(bottom, i)) bottom = i;
  }
  for (let s = 0; s < n; s += 1) {
    const i = (top + s) % n;
    const j = (i + 1) % n;
    const falling = above(i, j);
    if (prevFalling !== null && falling !== prevFalling) turns += 1;
    prevFalling = falling;
  }
  // Starting at the top, the order falls to the bottom then rises back: exactly one change of direction in between.
  if (turns !== 1) return null;
  // Chain A runs forward from the top to the bottom, chain B the other way; merge them top to bottom.
  const sorted = new Int32Array(n);
  const onA = new Uint8Array(n);
  let a = (top + 1) % n;
  let b = (top - 1 + n) % n;
  sorted[0] = top;
  let k = 1;
  while (a !== bottom || b !== bottom) {
    if (b === bottom || (a !== bottom && above(a, b))) {
      onA[a] = 1;
      sorted[k++] = a;
      a = (a + 1) % n;
    } else {
      sorted[k++] = b;
      b = (b - 1 + n) % n;
    }
  }
  sorted[k++] = bottom;
  if (k !== n) return null;
  // The polygon's turning sense: an ear has the same sign as the whole.
  // (Measured from the first corner, so a shape far from the origin keeps its precision.)
  let area = 0;
  const ox = points[0]!;
  const oy = points[1]!;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    area += (points[2 * j]! - ox) * (points[2 * i + 1]! - oy) - (points[2 * i]! - ox) * (points[2 * j + 1]! - oy);
  }
  if (area === 0) return null;
  const sense = area > 0 ? 1 : -1;

  const triangles: number[] = [];
  const stack: number[] = [sorted[0]!, sorted[1]!];
  for (let j = 2; j < n - 1; j += 1) {
    const u = sorted[j]!;
    const topOfStack = stack[stack.length - 1]!;
    // The top and bottom belong to both chains; anything else to its own.
    const uOnA = onA[u] === 1;
    const topOnA = topOfStack === sorted[0] ? !uOnA : onA[topOfStack] === 1;
    if (uOnA !== topOnA) {
      // Across the chains: every vertex waiting on the stack can see u.
      for (let s = 0; s < stack.length - 1; s += 1) triangles.push(u, stack[s]!, stack[s + 1]!);
      stack.length = 0;
      stack.push(sorted[j - 1]!, u);
    } else {
      let last = stack.pop()!;
      // Along one chain: cut off ears while the diagonal to the next stack vertex lies inside.
      while (stack.length > 0) {
        const next = stack[stack.length - 1]!;
        // In the polygon's own order of travel the three run next → last → u on chain A, u → last → next on chain B.
        const turn = uOnA ? orient(points, next, last, u) : orient(points, u, last, next);
        if (turn * sense <= 0) break;
        triangles.push(u, last, next);
        last = stack.pop()!;
      }
      stack.push(last, u);
    }
  }
  const end = sorted[n - 1]!;
  for (let s = 0; s < stack.length - 1; s += 1) triangles.push(end, stack[s]!, stack[s + 1]!);
  // A simple polygon of n corners cuts into exactly n − 2 triangles; anything else means it was not simple: earcut decides.
  if (triangles.length !== 3 * (n - 2)) return null;
  // And the triangles together must cover exactly the outline's own area, none overlapping: an outline whose sides cross (not
  // simple) fails this and is left to earcut, as before.
  let covered = 0;
  for (let t = 0; t < triangles.length; t += 3) covered += Math.abs(orient(points, triangles[t]!, triangles[t + 1]!, triangles[t + 2]!));
  if (Math.abs(covered - Math.abs(area)) > 1e-7 * covered) return null;
  return triangles;
}

/**
 * The outline without corners that repeat the one before (a piece of a world closed at its centre names the centre twice), and
 * where each kept corner came from; null when none repeat.
 */
function withoutRepeats(points: ArrayLike<number>): { points: number[]; from: number[] } | null {
  const n = points.length >> 1;
  let repeats = false;
  for (let i = 0; i < n && !repeats; i += 1) {
    const j = i + 1 === n ? 0 : i + 1;
    repeats = points[2 * i] === points[2 * j] && points[2 * i + 1] === points[2 * j + 1];
  }
  if (!repeats) return null;
  const kept: number[] = [];
  const from: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const x = points[2 * i]!;
    const y = points[2 * i + 1]!;
    const m = from.length;
    if (m > 0 && kept[2 * m - 2] === x && kept[2 * m - 1] === y) continue;
    kept.push(x, y);
    from.push(i);
  }
  while (from.length > 1 && kept[0] === kept[kept.length - 2] && kept[1] === kept[kept.length - 1]) {
    kept.length -= 2;
    from.length -= 1;
  }
  return { points: kept, from };
}

/** Triangles for an outline: monotone along the most likely directions if it is, else earcut. Exported for tests. */
export function fastTriangles(points: ArrayLike<number>): number[] {
  const n = points.length >> 1;
  if (n >= MIN_POINTS) {
    const compact = withoutRepeats(points);
    const t = compact ? monotoneAny(compact.points) : monotoneAny(points);
    if (t) return compact ? t.map((i) => compact.from[i]!) : t;
  }
  return earcut(points as number[], [], 2);
}

/** Monotone triangles along the most likely directions, or null. */
function monotoneAny(points: ArrayLike<number>): number[] | null {
  const n = points.length >> 1;
  {
    // The chord from the first corner to the one halfway round: across a piece of a world (its arc then the way back) this
    // runs along the arc, the direction such shapes are monotone in. Then the screen's axes.
    // Also the chords that join an arc's two ends, the direction a piece under half a turn wide is monotone in: to the corner
    // just before halfway for a ring piece (its outer arc, then the inner arc back), and to the last corner but one for a
    // wedge (its arc, then the centre).
    const h = n >> 1;
    const tries: [number, number][] = [];
    for (const m of [h, h - 1, n - 2]) {
      let dx = points[2 * m]! - points[0]!;
      let dy = points[2 * m + 1]! - points[1]!;
      const len = Math.hypot(dx, dy);
      if (len > 0) {
        dx /= len;
        dy /= len;
        tries.push([dx, dy], [-dy, dx]);
      }
    }
    tries.push([1, 0], [0, 1]);
    for (const [x, y] of tries) {
      const t = monotoneTriangles(points, x, y);
      if (t) return t;
    }
  }
  return null;
}

let registered = false;

/** Makes every plain polygon fill (no holes) use `fastTriangles`. Safe to call more than once. */
export function registerMonotoneFill(): void {
  if (registered) return;
  registered = true;
  extensions.add({
    extension: { type: ExtensionType.ShapeBuilder, name: 'polygon' },
    build(shape: { points: number[] }, points: number[]): boolean {
      for (let i = 0; i < shape.points.length; i += 1) points[i] = shape.points[i]!;
      return true;
    },
    triangulate(points: number[], vertices: number[], stride: number, offset: number, indices: number[], indicesOffset: number): void {
      for (const t of fastTriangles(points)) indices[indicesOffset++] = t + offset;
      let index = offset * stride;
      for (let i = 0; i < points.length; i += 2) {
        vertices[index] = points[i]!;
        vertices[index + 1] = points[i + 1]!;
        index += stride;
      }
    },
  } as never);
}
