import type { PartDef } from '../data/partSchema';

/**
 * A stack decoupler tucked up under an engine (2026-12-11, the user: "make decouplers work like in SFS, where the bottom part you
 * place also works as the shroud and can overlap with the very bottom of the part"; answer: by up to its own height). A decoupler
 * whose top reaches up into the bottom of the engine standing on it, by no more than the decoupler's own height, is joined to it
 * and does not count as overlapping it: the engine's bell sits inside the decoupler.
 *
 * Rectangles are in a frame whose `y` runs up both parts' axes (both stand the right way up).
 */

/** Rounding allowed on the faces (m), as the overlap checks allow. */
const TOLERANCE_M = 1e-6;
/** They must share at least this much width (m), as a join does. */
const MIN_SHARED_M = 0.1;

export interface TuckRect {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

export interface TuckPart {
  readonly def: PartDef;
  /** It stands the right way up: its axis along +y (not turned, not upside down). */
  readonly upright: boolean;
  readonly rect: TuckRect;
}

/** Whether `lower` is a stack decoupler tucked up into the bottom of the engine `upper`. */
function tuckedInto(lower: TuckPart, upper: TuckPart): boolean {
  if (!lower.def.decoupler || !upper.def.engine || !lower.upright || !upper.upright) return false;
  const a = lower.rect;
  const b = upper.rect;
  const shared = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  if (shared < MIN_SHARED_M) return false;
  // Its top inside the engine's bottom, its bottom no higher than the engine's bottom (at most its own height of overlap).
  return a.y1 > b.y0 + TOLERANCE_M && a.y1 <= b.y1 + TOLERANCE_M && a.y0 <= b.y0 + TOLERANCE_M;
}

/** Whether two parts are a decoupler tucked under an engine, either way round. */
export const isTuck = (a: TuckPart, b: TuckPart): boolean => tuckedInto(a, b) || tuckedInto(b, a);
