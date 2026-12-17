/**
 * The vessel's real silhouette as seen by the oncoming air (2026-12-17), for the flow shader (`flowShader.ts`). Drawing only.
 *
 * The silhouette pieces (`silhouetteQuads` in `reentry.ts`) are turned into the flow frame (x downstream, y across) and cut by
 * `FLOW_ROWS` evenly spaced lines across the flow. Each row keeps where the silhouette starts (its most upstream point: the face
 * the air hits) and where it ends. That small table is a one-row picture of the real shape: a side booster has its own rows and
 * its own front, a waist between two wide tanks leaves the lower tank's shoulders facing the air, and gaps stay gaps. The shader
 * sweeps the rows downstream, so the effects fit any shape with no convex-hull blob.
 */

export const FLOW_ROWS = 48;

/** An empty row: its front lies past its back. */
export const EMPTY_FRONT = 1e5;
export const EMPTY_BACK = -1e5;

export interface FlowRows {
  /** The rows' span across the flow (m): row 0 at `yMin`, the last at `yMax`. */
  yMin: number;
  yMax: number;
  /** Each row's front (most upstream x) and back (most downstream x), m; an empty row holds EMPTY_FRONT and EMPTY_BACK. */
  readonly front: Float32Array;
  readonly back: Float32Array;
  /** The most upstream and most downstream points of the whole silhouette. */
  frontMin: number;
  backMax: number;
}

export function makeFlowRows(): FlowRows {
  return { yMin: 0, yMax: 0, front: new Float32Array(FLOW_ROWS), back: new Float32Array(FLOW_ROWS), frontMin: 0, backMax: 0 };
}

const placed = { xs: new Float64Array(0), ys: new Float64Array(0) };

/**
 * Fills `out` with the rows of `quads` (drawing frame, eight numbers a piece) placed in the flow frame: each point p goes to
 * R(turnRad) · (p + offset). Returns `out`, or null when there is nothing to cut.
 */
export function flowRows(quads: Float64Array, turnRad: number, offsetX: number, offsetY: number, out: FlowRows): FlowRows | null {
  const n = quads.length / 2;
  if (n < 3) return null;
  if (placed.xs.length < n) {
    placed.xs = new Float64Array(n);
    placed.ys = new Float64Array(n);
  }
  const { xs, ys } = placed;
  const c = Math.cos(turnRad);
  const s = Math.sin(turnRad);
  let yMin = Infinity;
  let yMax = -Infinity;
  let xMin = Infinity;
  let xMax = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const px = quads[i * 2]! + offsetX;
    const py = quads[i * 2 + 1]! + offsetY;
    const x = c * px - s * py;
    const y = s * px + c * py;
    xs[i] = x;
    ys[i] = y;
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
    if (x < xMin) xMin = x;
    if (x > xMax) xMax = x;
  }
  const span = yMax - yMin;
  if (!(span > 1e-6)) return null;
  out.front.fill(EMPTY_FRONT);
  out.back.fill(EMPTY_BACK);
  const step = span / (FLOW_ROWS - 1);
  for (let q = 0; q + 3 < n; q += 4) {
    for (let e = 0; e < 4; e += 1) {
      const i = q + e;
      const j = q + ((e + 1) & 3);
      const ay = ys[i]!;
      const by = ys[j]!;
      const lo = Math.min(ay, by);
      const hi = Math.max(ay, by);
      const r0 = Math.max(0, Math.ceil((lo - yMin) / step - 1e-9));
      const r1 = Math.min(FLOW_ROWS - 1, Math.floor((hi - yMin) / step + 1e-9));
      if (r1 < r0) continue;
      const ax = xs[i]!;
      const bx = xs[j]!;
      const dy = by - ay;
      for (let r = r0; r <= r1; r += 1) {
        const y = yMin + r * step;
        const x = Math.abs(dy) < 1e-12 ? Math.min(ax, bx) : ax + ((bx - ax) * (y - ay)) / dy;
        const xBack = Math.abs(dy) < 1e-12 ? Math.max(ax, bx) : x;
        if (x < out.front[r]!) out.front[r] = x;
        if (xBack > out.back[r]!) out.back[r] = xBack;
      }
    }
  }
  out.yMin = yMin;
  out.yMax = yMax;
  out.frontMin = xMin;
  out.backMax = xMax;
  return out;
}
