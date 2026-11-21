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

/** The bands that turn a flat silhouette into a lit round body. Fixed, ordered, and covering −1 to 1 with no gap or overlap. */
export const BANDS: readonly Band[] = [
  { from: -1, to: -0.6, color: WHITE, alpha: 0.1 },
  { from: -0.6, to: -0.2, color: WHITE, alpha: 0.2 },
  { from: -0.2, to: 0.2, color: WHITE, alpha: 0 },
  { from: 0.2, to: 0.6, color: BLACK, alpha: 0.1 },
  { from: 0.6, to: 1, color: BLACK, alpha: 0.26 },
];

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
export function shadeSolid(g: Pick<Graphics, 'poly' | 'fill'>, cx: number, y: number, h: number, rBottom: number, rTop: number = rBottom): void {
  for (const band of BANDS) {
    if (band.alpha <= 0) continue;
    g.poly(bandQuad(band, cx, y, h, rBottom, rTop)).fill({ color: band.color, alpha: band.alpha });
  }
}

/** The same, for a profile given as half-width at heights up the part (an ogive or a bell): one stack of slices. */
export function shadeProfile(g: Pick<Graphics, 'poly' | 'fill'>, cx: number, y: number, h: number, radiusAt: (t: number) => number, slices = 8): void {
  for (let i = 0; i < slices; i += 1) {
    const t0 = i / slices;
    const t1 = (i + 1) / slices;
    shadeSolid(g, cx, y + h * t0, h * (t1 - t0), radiusAt(t0), radiusAt(t1));
  }
}
