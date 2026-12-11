/**
 * The builder's grid snap (2026-12-11, the user: "snap to a grid with increments of 0.25 rather than to other parts, and holding
 * shift snaps to every 0.125"). Pure: no part, no face of the rocket pulls a carried piece; only the grid does.
 *
 * The grid is fixed on the table: its lines pass through the table's origin, and the mirror axis is the vertical line x = 0.
 * The point that snaps is chosen per direction so parts meet flush (the user chose this "mixed rule"):
 * - across: a piece that crosses the axis snaps by its centre (engines and fairings stay exactly on the axis); a piece off to one
 *   side snaps by its edge nearest the axis (radial decouplers, legs and arrays sit flush on a tank's side);
 * - along: every piece snaps by its bottom edge (decouplers, engines and chutes stack flush).
 */

/** The builder's grid step (m), and the fine step with Shift held. */
export const GRID_M = 0.25;
export const FINE_GRID_M = 0.125;

/** A rectangle in table metres (the mirror axis at x = 0). */
export interface Box {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** Below this (m) a box counts as touching the axis rather than crossing it. */
const AXIS_EPS_M = 1e-6;

const snapTo = (value: number, step: number): number => Math.round(value / step) * step + 0;

/** Whether a box crosses the mirror axis (touching it from one side does not count). */
export const crossesAxis = (box: Box): boolean => box.x0 < -AXIS_EPS_M && box.x1 > AXIS_EPS_M;

/** The move (m) that puts a box on the grid by the mixed rule above. */
export function gridMove(box: Box, step: number): { readonly x: number; readonly y: number } {
  let x: number;
  if (crossesAxis(box)) {
    const mid = (box.x0 + box.x1) / 2;
    x = snapTo(mid, step) - mid;
  } else if (box.x0 >= -AXIS_EPS_M) x = snapTo(box.x0, step) - box.x0;
  else x = snapTo(box.x1, step) - box.x1;
  const y = snapTo(box.y0, step) - box.y0;
  return { x: x + 0, y: y + 0 };
}

/** A box moved by (dx, dy). */
export const movedBox = (box: Box, dx: number, dy: number): Box => ({ x0: box.x0 + dx, x1: box.x1 + dx, y0: box.y0 + dy, y1: box.y1 + dy });

/** A box mirrored about the axis. */
export const mirroredBox = (box: Box): Box => ({ x0: -box.x1, x1: -box.x0, y0: box.y0, y1: box.y1 });

/** The bounding box of several boxes. */
export const boundsOf = (boxes: readonly Box[]): Box => ({
  x0: Math.min(...boxes.map((box) => box.x0)),
  x1: Math.max(...boxes.map((box) => box.x1)),
  y0: Math.min(...boxes.map((box) => box.y0)),
  y1: Math.max(...boxes.map((box) => box.y1)),
});

/** Whether two boxes interpenetrate (sharing an edge does not count), with the launch check's tolerance. */
export const boxesOverlap = (a: Box, b: Box): boolean => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1e-6;
