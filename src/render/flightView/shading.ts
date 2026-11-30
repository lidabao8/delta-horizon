import type { Graphics } from 'pixi.js';

/**
 * Part outlines (Milestone LF). Parts are drawn flat, with no light or shade painted in: the part-lighting filter
 * (`render/partLighting.ts`) lights them from the real direction of the sun. What stays here is SFS's dark line round
 * each solid, which is a drawn style, not lighting.
 */

/** The dark line round every part (SFS's outlined look), in metres, and its colour. */
export const OUTLINE_M = 0.035;
export const OUTLINE_COLOR = 0x17191d;

/** The outline of a solid of revolution whose half-width is `rBottom` at `y` and `rTop` at `y + h`, centred on `cx`. */
export function outlineQuad(cx: number, y: number, h: number, rBottom: number, rTop: number = rBottom): number[] {
  return [cx - rBottom, y, cx + rBottom, y, cx + rTop, y + h, cx - rTop, y + h];
}

/** Outlines a solid of revolution already filled with its flat colour. (Named for its old role; it no longer shades.) */
export function shadeSolid(g: Pick<Graphics, 'poly' | 'stroke'>, cx: number, y: number, h: number, rBottom: number, rTop: number = rBottom, outline = true): void {
  // No black outline any more (2026-11-30): the lit shading's side falloff and end shadows give the parts their edges.
  void g; void cx; void y; void h; void rBottom; void rTop; void outline;
}

/** The outline of a profile given as half-width at heights up the part (an ogive or a bell). */
export function shadeProfile(g: Pick<Graphics, 'poly' | 'stroke'>, cx: number, y: number, h: number, radiusAt: (t: number) => number, slices = 8): void {
  const right: number[] = [];
  const left: number[] = [];
  for (let i = 0; i <= slices; i += 1) {
    const t = i / slices;
    right.push(cx + radiusAt(t), y + h * t);
    left.unshift(cx - radiusAt(t), y + h * t);
  }
  void g; void right; void left;
}
