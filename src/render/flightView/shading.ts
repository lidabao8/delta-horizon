import type { Graphics } from 'pixi.js';

/**
 * One light for the whole drawing, from the upper left (the drawing's −x side with the nose up). Parts are shaded as the
 * cylinders and cones they are: a few translucent vertical bands over the flat colour, brightest at 30% in from the lit
 * edge and darkest on the far edge. Pure numbers, so the look can be tested without a renderer.
 */
export interface Band {
  /** Edges across the part as fractions of its half-width, −1 (lit edge) to 1 (far edge). */
  readonly from: number;
  readonly to: number;
  readonly color: number;
  readonly alpha: number;
}

const WHITE = 0xffffff;
const BLACK = 0x000000;

/**
 * The bands that turn a flat silhouette into a lit round body (Milestone LF: twelve narrow bands following a lit
 * cylinder, so the shading reads as smooth as SFS's parts). Fixed, ordered, and covering −1 to 1 with no gap or overlap.
 */
export const BANDS: readonly Band[] = (() => {
  const count = 12;
  const bands: Band[] = [];
  for (let i = 0; i < count; i += 1) {
    const from = -1 + (2 * i) / count;
    const to = -1 + (2 * (i + 1)) / count;
    const x = (from + to) / 2;
    // Brightness of a cylinder lit from the upper left, relative to the flat colour (1 = unchanged).
    const nz = Math.sqrt(Math.max(0, 1 - x * x));
    const lit = 0.38 + 0.78 * Math.max(0, -0.55 * x + 0.83 * nz);
    const delta = lit - 1;
    bands.push(
      delta >= 0
        ? { from, to, color: WHITE, alpha: Math.min(0.32, delta * 1.1) }
        : { from, to, color: BLACK, alpha: Math.min(0.5, -delta * 0.95) },
    );
  }
  return bands;
})();

/** The dark line round every part (SFS's outlined look), in metres, and its colour. */
export const OUTLINE_M = 0.035;
export const OUTLINE_COLOR = 0x17191d;

/** A band as a quadrilateral over a solid whose half-width is `rBottom` at `y` and `rTop` at `y + h`, centred on `cx`. */
export function bandQuad(band: Band, cx: number, y: number, h: number, rBottom: number, rTop: number): number[] {
  return [
    cx + band.from * rBottom, y,
    cx + band.to * rBottom, y,
    cx + band.to * rTop, y + h,
    cx + band.from * rTop, y + h,
  ];
}

/** Lays the lighting over a solid of revolution already filled with its flat colour. */
export function shadeSolid(g: Pick<Graphics, 'poly' | 'fill' | 'stroke'>, cx: number, y: number, h: number, rBottom: number, rTop: number = rBottom, outline = true): void {
  for (const band of BANDS) {
    if (band.alpha <= 0) continue;
    g.poly(bandQuad(band, cx, y, h, rBottom, rTop)).fill({ color: band.color, alpha: band.alpha });
  }
  if (outline) g.poly([cx - rBottom, y, cx + rBottom, y, cx + rTop, y + h, cx - rTop, y + h]).stroke({ width: OUTLINE_M, color: OUTLINE_COLOR, alignment: 0.5 });
}

/** The same, for a profile given as half-width at heights up the part (an ogive or a bell): one stack of slices. */
export function shadeProfile(g: Pick<Graphics, 'poly' | 'fill' | 'stroke'>, cx: number, y: number, h: number, radiusAt: (t: number) => number, slices = 8): void {
  for (let i = 0; i < slices; i += 1) {
    const t0 = i / slices;
    const t1 = (i + 1) / slices;
    shadeSolid(g, cx, y + h * t0, h * (t1 - t0), radiusAt(t0), radiusAt(t1), false);
  }
  // One outline round the whole profile.
  const right: number[] = [];
  const left: number[] = [];
  for (let i = 0; i <= slices; i += 1) {
    const t = i / slices;
    right.push(cx + radiusAt(t), y + h * t);
    left.unshift(cx - radiusAt(t), y + h * t);
  }
  g.poly([...right, ...left]).stroke({ width: OUTLINE_M, color: OUTLINE_COLOR, alignment: 0.5 });
}
