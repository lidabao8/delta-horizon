import type { Graphics } from 'pixi.js';
import { PALETTE, shade } from '../palette';

/**
 * The part-art kit (Milestone PA): the small surface details every part is built from, so the whole set shares one look.
 *
 * Rules (docs/archive/milestone-pa.md): a pure side view (a part keeps its side-view cross-section; features on its round surface sit at
 * their true angle, `x = r·sin θ`, so they bunch toward the edges); flat colours only (the part lighting shades them); no black
 * outlines. Every size is in metres. Details have a level (`tier`): 0 always, 1 when a metre is at least 8 px on screen, 2 when
 * it is at least 30 px. A detail whose tier is above the current one is left out, so a far-off rocket is not a smear of noise.
 *
 * Only the pen calls the turned pens in `vesselGraphic.ts` support are used: rect, roundRect, circle, ellipse, poly, fill, stroke.
 */

export type Pen = Graphics;
export type Tier = 0 | 1 | 2;

/** Pixels per metre at which tiers 1 and 2 appear. */
export const TIER_1_PX_PER_M = 8;
export const TIER_2_PX_PER_M = 30;

/** The detail tier for a scale in screen pixels per metre. */
export const tierFor = (pxPerM: number): Tier => (pxPerM >= TIER_2_PX_PER_M ? 2 : pxPerM >= TIER_1_PX_PER_M ? 1 : 0);

let current: Tier = 2;

/** The tier the drawing in progress uses. Drawing is synchronous, so `drawVessel` sets it for one drawing. */
export const detail = (): Tier => current;
/** Whether details of tier `n` are drawn now. */
export const lod = (n: Tier): boolean => current >= n;

/** Runs `draw` with `tier` as the current tier, then restores the previous one. */
export function withTier<T>(tier: Tier, draw: () => T): T {
  const before = current;
  current = tier;
  try {
    return draw();
  } finally {
    current = before;
  }
}

/** The x of a point on a round surface of radius `r` at angle `theta` (0 faces the viewer). */
export const sx = (cx: number, r: number, theta: number): number => cx + r * Math.sin(theta);

/** A band round a frustum from `y0` (half-width `r0`) to `y1` (half-width `r1`). */
export function band(g: Pen, cx: number, y0: number, y1: number, r0: number, r1: number, color: number | { color: number; alpha: number }): void {
  g.poly([cx - r0, y0, cx + r0, y0, cx + r1, y1, cx - r1, y1]).fill(color);
}

/** A thin horizontal line across a round body at `y` (a panel seam or weld), tier 1. */
export function seam(g: Pen, cx: number, y: number, r: number, color: number = PALETTE.hullSeam, thickM = 0.018): void {
  if (!lod(1)) return;
  g.rect(cx - r, y - thickM / 2, 2 * r, thickM).fill(color);
}

/**
 * Lines along a frustum at angles spread evenly round its front half (stringers, ribs, tube walls): `n` of them, each `widthM` wide
 * at the front and narrower toward the edges. `r0` at `y0`, `r1` at `y1`. Tier 1 by default.
 */
export function stringers(g: Pen, cx: number, y0: number, y1: number, r0: number, r1: number, n: number, color: number, widthM: number, tier: Tier = 1, phase = 0.5): void {
  if (!lod(tier) || n <= 0) return;
  for (let k = 0; k < n; k += 1) {
    const theta = -Math.PI / 2 + (Math.PI * (k + phase)) / n;
    const w = (widthM / 2) * Math.max(0.25, Math.cos(theta));
    const x0 = sx(cx, r0, theta);
    const x1 = sx(cx, r1, theta);
    g.poly([x0 - w, y0, x0 + w, y0, x1 + w, y1, x1 - w, y1]).fill(color);
  }
}

/** Round heads (rivets, bolts) round a body at `y`, about `spacingM` apart along its front. Tier 2 by default. */
export function rivets(g: Pen, cx: number, y: number, r: number, sizeM: number, color: number, spacingM = 0.16, tier: Tier = 2): void {
  if (!lod(tier) || r <= 0) return;
  const count = Math.max(3, Math.round((Math.PI * r) / spacingM));
  for (let k = 0; k < count; k += 1) {
    const theta = -Math.PI / 2 + (Math.PI * (k + 0.5)) / count;
    const c = Math.cos(theta);
    if (c < 0.12) continue;
    g.ellipse(sx(cx, r, theta), y, sizeM * c, sizeM).fill(color);
  }
}

/** A joint ring at an attach face: a darker band `thickM` tall with a light edge and a row of bolts. Tier 0 body, details above. */
export function flange(g: Pen, cx: number, y: number, r: number, thickM: number, color: number = PALETTE.metalMid, atTop = false): void {
  g.rect(cx - r, y, 2 * r, thickM).fill(color);
  if (lod(1)) g.rect(cx - r, atTop ? y + thickM * 0.72 : y, 2 * r, thickM * 0.28).fill(shade(color, 1.25));
  rivets(g, cx, y + thickM * (atTop ? 0.4 : 0.6), r, Math.min(thickM * 0.18, 0.025), shade(color, 0.62));
}

/** A rounded hatch outline with a hinge bar and a centred handle, centred at (`x`, `y`). Tier 1. */
export function hatch(g: Pen, x: number, y: number, w: number, h: number, frame: number, body: number): void {
  if (!lod(1)) return;
  const edge = Math.min(w, h) * 0.12;
  g.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w, h) * 0.3).fill(frame);
  g.roundRect(x - w / 2 + edge, y - h / 2 + edge, w - 2 * edge, h - 2 * edge, Math.min(w, h) * 0.22).fill(body);
  if (!lod(2)) return;
  g.rect(x - w / 2 + edge * 1.6, y + h / 2 - edge * 2.2, w - edge * 3.2, edge * 0.7).fill(frame);
  g.roundRect(x - w * 0.16, y - h * 0.12, w * 0.32, h * 0.1, h * 0.04).fill(shade(frame, 0.7));
}

/** A round window: a rim, dark glass, a lighter lower half and a glint. */
export function porthole(g: Pen, x: number, y: number, r: number, rim: number = PALETTE.metalMid): void {
  g.circle(x, y, r).fill(rim);
  g.circle(x, y, r * 0.8).fill(PALETTE.glass);
  if (!lod(1)) return;
  g.ellipse(x, y - r * 0.18, r * 0.62, r * 0.5).fill(PALETTE.glassMid);
  g.ellipse(x - r * 0.3, y + r * 0.28, r * 0.2, r * 0.13).fill({ color: PALETTE.glassGlint, alpha: 0.7 });
}

/** Short vertical slots in a row (a vent or grille), in a box centred at (`x`, `y`). Tier 2. */
export function grille(g: Pen, x: number, y: number, w: number, h: number, n: number, color: number): void {
  if (!lod(2)) return;
  const step = w / n;
  for (let k = 0; k < n; k += 1) g.rect(x - w / 2 + step * (k + 0.25), y - h / 2, step * 0.5, h).fill(color);
}

/** A vertical pipe with a lit stripe down it. Tier 1 unless told otherwise. */
export function pipe(g: Pen, x: number, y0: number, y1: number, r: number, color: number = PALETTE.metalBlack, tier: Tier = 1): void {
  if (!lod(tier)) return;
  g.rect(x - r, Math.min(y0, y1), 2 * r, Math.abs(y1 - y0)).fill(color);
  if (lod(2)) g.rect(x - r * 0.45, Math.min(y0, y1), r * 0.45, Math.abs(y1 - y0)).fill(shade(color, 1.45));
}

/** A pipe along any straight run from (x0, y0) to (x1, y1). Tier 1. */
export function pipeRun(g: Pen, x0: number, y0: number, x1: number, y1: number, r: number, color: number = PALETTE.metalBlack, tier: Tier = 1): void {
  if (!lod(tier)) return;
  const length = Math.hypot(x1 - x0, y1 - y0) || 1;
  const nx = (-(y1 - y0) / length) * r;
  const ny = ((x1 - x0) / length) * r;
  g.poly([x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny]).fill(color);
}

/** Yellow and black diagonal stripes in a box (a hazard band). Tier 1; below it the box is plain amber. */
export function hazard(g: Pen, x: number, y: number, w: number, h: number, stripeM = Math.max(h * 0.6, 0.04)): void {
  g.rect(x, y, w, h).fill(PALETTE.accentAmber);
  if (!lod(1)) return;
  for (let s = x - h; s < x + w; s += stripeM * 2) {
    // A stripe leaning right, clipped to the box.
    const a0 = Math.min(x + w, Math.max(x, s));
    const a1 = Math.min(x + w, s + stripeM);
    const b0 = Math.min(x + w, Math.max(x, s + h));
    const b1 = Math.min(x + w, s + h + stripeM);
    if (a1 <= a0 && b1 <= b0) continue;
    g.poly([a0, y, Math.max(a0, a1), y, Math.max(b0, b1), y + h, b0, y + h]).fill(PALETTE.hazardBlack);
  }
}

/** Gold foil crinkle: lighter and darker patches over a foil area. Deterministic from `seed`. Tier 2. */
export function crinkle(g: Pen, x: number, y: number, w: number, h: number, seed = 1, light: number = PALETTE.foilGoldLight, dark: number = PALETTE.foilGoldDark): void {
  if (!lod(2)) return;
  let s = seed * 9301 + 49297;
  const rnd = (): number => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const n = Math.max(4, Math.round((w * h) / 0.012));
  for (let k = 0; k < Math.min(n, 40); k += 1) {
    const px = x + rnd() * w;
    const py = y + rnd() * h;
    const pw = w * (0.08 + rnd() * 0.14);
    const ph = h * (0.1 + rnd() * 0.2);
    const x0 = Math.max(x, px - pw / 2);
    const x1 = Math.min(x + w, px + pw / 2);
    const y0 = Math.max(y, py - ph / 2);
    const y1 = Math.min(y + h, py + ph / 2);
    if (x1 <= x0 || y1 <= y0) continue;
    g.poly([x0, y0 + (y1 - y0) * 0.2, x1, y0, x1, y1 - (y1 - y0) * 0.15, x0, y1]).fill({ color: k % 2 === 0 ? light : dark, alpha: 0.55 });
  }
}

/** A small status light. Tier 2. */
export function led(g: Pen, x: number, y: number, r: number, color: number = PALETTE.accentGreen): void {
  if (!lod(2)) return;
  g.circle(x, y, r * 1.5).fill(PALETTE.metalBlack);
  g.circle(x, y, r).fill(color);
}

/** A small box with a darker lid (avionics, a junction box), centred on `x`, standing on `y`. Tier 1. */
export function box(g: Pen, x: number, y: number, w: number, h: number, color: number, tier: Tier = 1): void {
  if (!lod(tier)) return;
  g.rect(x - w / 2, y, w, h).fill(color);
  g.rect(x - w / 2, y + h * 0.78, w, h * 0.22).fill(shade(color, 0.75));
}

/**
 * A pen that draws circles, ellipses and rounded rectangles as polygons with enough sides (Milestone PA). PixiJS picks a circle's
 * segment count from its radius in local units, and parts are drawn in metres, so a 5 cm rivet or porthole would come out as a diamond.
 * Everything else goes straight to `g`.
 */
export function smoothPen(g: Graphics): Pen {
  const ring = (x: number, y: number, rx: number, ry: number): number[] => {
    const n = 20;
    const pts: number[] = [];
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2;
      pts.push(x + Math.cos(a) * rx, y + Math.sin(a) * ry);
    }
    return pts;
  };
  const pen = {
    rect: (x: number, y: number, w: number, h: number) => (g.rect(x, y, w, h), pen),
    poly: (points: number[]) => (g.poly(points), pen),
    moveTo: (x: number, y: number) => (g.moveTo(x, y), pen),
    lineTo: (x: number, y: number) => (g.lineTo(x, y), pen),
    fill: (style: Parameters<Graphics['fill']>[0]) => (g.fill(style), pen),
    stroke: (style: Parameters<Graphics['stroke']>[0]) => (g.stroke(style), pen),
    circle: (x: number, y: number, r: number) => (g.poly(ring(x, y, r, r)), pen),
    ellipse: (x: number, y: number, rx: number, ry: number) => (g.poly(ring(x, y, rx, ry)), pen),
    roundRect: (x: number, y: number, w: number, h: number, radius: number) => {
      const r = Math.max(0, Math.min(radius, w / 2, h / 2));
      if (r <= 0) return (g.rect(x, y, w, h), pen);
      const pts: number[] = [];
      const corner = (cx: number, cy: number, start: number): void => {
        for (let i = 0; i <= 4; i += 1) {
          const a = start + (i / 4) * (Math.PI / 2);
          pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        }
      };
      corner(x + w - r, y + r, -Math.PI / 2);
      corner(x + w - r, y + h - r, 0);
      corner(x + r, y + h - r, Math.PI / 2);
      corner(x + r, y + r, Math.PI);
      return (g.poly(pts), pen);
    },
  };
  return pen as unknown as Pen;
}
