/**
 * The builder's magnet (2026-12-05, the user: "parts don't snap correctly and are often offset; side and surface parts don't
 * snap"). When the grid spot under the pointer does not attach (a little above a part, a little into it, or against a neighbour),
 * the carried piece is pulled to the nearest place within reach where it would: on top of or under a part (centred on it, or on a
 * grid line across it), or flush against its side (on a grid line, centred on it, or level with its top or bottom). Pure geometry,
 * table metres, in the rocket's frame; whether a place attaches is the caller's test.
 */

export interface Box {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

export interface Move {
  readonly x: number;
  readonly y: number;
}

/** A face of the rocket to attach to; `extraM` is added to the distance of every place against it (a part things rarely hang from). */
export type Face = Box & { readonly extraM?: number };

/** Faces must share at least this much edge (m) to join, as the free builder's `MIN_SHARED_M`. */
const MIN_SHARED_M = 0.1;
const EPS = 1e-9;

const snap = (value: number, step: number): number => Math.round(value / step) * step;
const sharedOf = (a0: number, a1: number, b0: number, b1: number): number => Math.min(a1, b1) - Math.max(a0, b0);

/** Every move that sets `box` against one of `faces`, within `reach` of where it is, nearest first (no repeats). */
export function attachMoves(box: Box, faces: readonly Face[], grid: number, originY: number, reach: number): Move[] {
  const midX = (box.x0 + box.x1) / 2;
  const midY = (box.y0 + box.y1) / 2;
  const found: (Move & { cost: number })[] = [];
  let extra = 0;
  // Grid lines: the nearest and a few steps either way, past a part already sitting there.
  const steps = [0, -1, 1, -2, 2, -3, 3, -4, 4].map((k) => k * grid);
  const add = (x: number, y: number): void => {
    if (Math.hypot(x, y) > reach + EPS) return;
    if (found.some((move) => Math.abs(move.x - x) < 1e-6 && Math.abs(move.y - y) < 1e-6)) return;
    found.push({ x, y, cost: Math.hypot(x, y) + extra });
  };
  // Across a top or bottom face: centred on the part, or, when the centre is further off than a grid step (or a quarter of the
  // narrower width), the box's centre on a grid line: free placement on a wide part, as `snapPlace`.
  const acrossOptions = (face: Box): number[] => {
    const centred = (face.x0 + face.x1) / 2 - midX;
    const centreReach = Math.max(grid, Math.min(box.x1 - box.x0, face.x1 - face.x0) / 4);
    return Math.abs(centred) <= centreReach + EPS ? [centred] : [centred, ...steps.map((step) => snap(midX, grid) - midX + step)];
  };
  // Along a side face: an end on a grid line (from the root's base), centred on the part, or level with its top or bottom.
  const alongOptions = (face: Box): number[] => [
    ...steps.map((step) => originY + snap(box.y0 - originY, grid) - box.y0 + step),
    ...steps.map((step) => originY + snap(box.y1 - originY, grid) - box.y1 + step),
    (face.y0 + face.y1) / 2 - midY,
    face.y1 - box.y1,
    face.y0 - box.y0,
  ];
  for (const face of faces) {
    extra = face.extraM ?? 0;
    for (const dy of [face.y1 - box.y0, face.y0 - box.y1]) {
      for (const dx of acrossOptions(face)) {
        if (sharedOf(box.x0 + dx, box.x1 + dx, face.x0, face.x1) >= MIN_SHARED_M - EPS) add(dx, dy);
      }
    }
    for (const dx of [face.x1 - box.x0, face.x0 - box.x1]) {
      for (const dy of alongOptions(face)) {
        if (sharedOf(box.y0 + dy, box.y1 + dy, face.y0, face.y1) >= MIN_SHARED_M - EPS) add(dx, dy);
      }
    }
  }
  return found.sort((a, b) => a.cost - b.cost).map(({ x, y }) => ({ x, y }));
}

/** Moves that put a point (an instrument's centre) inside one of `hosts`, within `reach`, nearest first. */
export function insideMoves(point: Move, hosts: readonly Box[], halfW: number, halfH: number, reach: number): Move[] {
  const clampInto = (value: number, lo: number, hi: number): number => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, value)));
  const moves = hosts
    .map((host) => ({
      x: clampInto(point.x, host.x0 + halfW, host.x1 - halfW) - point.x,
      y: clampInto(point.y, host.y0 + halfH, host.y1 - halfH) - point.y,
    }))
    .filter((move) => Math.hypot(move.x, move.y) <= reach + EPS);
  return moves.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
}

/** Whether any of `mine`, moved by `move`, overlaps any of `faces` (the cheap test before a full attach check). */
export function overlapsAny(mine: readonly Box[], move: Move, faces: readonly Box[]): boolean {
  for (const rect of mine) {
    const x0 = rect.x0 + move.x;
    const x1 = rect.x1 + move.x;
    const y0 = rect.y0 + move.y;
    const y1 = rect.y1 + move.y;
    for (const face of faces) {
      if (sharedOf(x0, x1, face.x0, face.x1) > 1e-6 && sharedOf(y0, y1, face.y0, face.y1) > 1e-6) return true;
    }
  }
  return false;
}
