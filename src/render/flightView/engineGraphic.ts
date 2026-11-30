import type { Graphics } from 'pixi.js';
import type { PartDef } from '../../sim/data/partSchema';
import { PALETTE, shade } from '../palette';
import { shadeProfile, shadeSolid } from './shading';

/** The five engine silhouettes. Chosen from the part's numbers, not its id, so a new engine in the data gets the nearest form. */
export type EngineKind = 'standard' | 'gimbal' | 'vacuum' | 'lander' | 'solid';

/** Whether the engine's nozzle swings (a gimbal range, and not a solid motor): it is drawn apart from the hull in flight. */
export const swings = (def: PartDef): boolean => Boolean(def.engine?.gimbalDeg) && !def.engine?.solid;

export function engineKind(def: PartDef): EngineKind {
  const engine = def.engine;
  if (!engine) return 'standard';
  if (engine.solid) return 'solid';
  // The Gimbal Engine keeps its own look (actuator rods); every other engine's gimbal only swings its nozzle.
  if (engine.gimbalDeg && def.id === 'engine-g') return 'gimbal';
  if (engine.ispVacS / engine.ispSlS > 1.8) return 'vacuum';
  if (engine.thrustVacN <= 60000) return 'lander';
  return 'standard';
}

/** Where a form's moving nozzle pivots, as a fraction of the part's height above its base, and its length. Used by the gimbal swing. */
export interface BellGeometry {
  /** Fraction of the height where the bell meets the block. */
  readonly joint: number;
  /** Half-width of the bell at the joint and at the exit, as fractions of the part's diameter. */
  readonly topHalf: number;
  readonly exitHalf: number;
  /** How the width grows from the joint to the exit: 1 is a straight cone, above 1 a bell that flares late. */
  readonly flare: number;
}

export const BELLS: Readonly<Record<EngineKind, BellGeometry>> = {
  standard: { joint: 0.6, topHalf: 0.2, exitHalf: 0.42, flare: 1.3 },
  gimbal: { joint: 0.62, topHalf: 0.17, exitHalf: 0.4, flare: 1.4 },
  vacuum: { joint: 0.34, topHalf: 0.14, exitHalf: 0.5, flare: 2.2 },
  lander: { joint: 0.5, topHalf: 0.3, exitHalf: 0.4, flare: 1 },
  solid: { joint: 0.2, topHalf: 0.2, exitHalf: 0.3, flare: 1.2 },
};

/** The half-width of the bell `t` of the way from its exit (0) to its joint (1), in metres, for a part of diameter `d`. */
export function bellHalfWidth(kind: EngineKind, d: number, t: number): number {
  const bell = BELLS[kind];
  return d * (bell.topHalf + (bell.exitHalf - bell.topHalf) * (1 - t) ** (1 / bell.flare));
}

type Pen = Graphics;

/**
 * Draws one engine. Everything is in the part's own frame: `cx` the centre line, `y` the exit plane, `h` the height,
 * `d` the diameter. `swingRad` turns the bell about its joint (the gimbal). `bell` false leaves the bell out, for a
 * gimbal engine whose bell is drawn separately every frame.
 */
export function drawEngine(g: Pen, def: PartDef, cx: number, y: number, h: number, d: number, swingRad = 0, bell = true): void {
  const kind = engineKind(def);
  const geometry = BELLS[kind];
  const jointY = y + h * geometry.joint;
  const upper = y + h;

  // The block above the bell.
  if (kind === 'solid') {
    // A casing: a full-width cylinder with a dome-less rear plate, over a short fixed nozzle.
    const casing = PALETTE.engineSolid;
    g.rect(cx - d / 2, jointY, d, upper - jointY).fill(casing);
    shadeSolid(g, cx, jointY, upper - jointY, d / 2);
    g.rect(cx - d / 2, jointY, d, h * 0.04).fill(PALETTE.engineBlock);
    g.rect(cx - d / 2, upper - h * 0.05, d, h * 0.05).fill(shade(casing, 0.7));
  } else {
    const blockWidth = kind === 'vacuum' ? 0.5 * d : kind === 'lander' ? 0.82 * d : kind === 'gimbal' ? 0.72 * d : 0.62 * d;
    g.rect(cx - blockWidth / 2, jointY, blockWidth, upper - jointY).fill(PALETTE.engineBlock);
    shadeSolid(g, cx, jointY, upper - jointY, blockWidth / 2);
    if (kind === 'standard') {
      // A turbopump bulge on the lit side.
      g.rect(cx - blockWidth / 2 - d * 0.07, jointY + (upper - jointY) * 0.25, d * 0.09, (upper - jointY) * 0.5).fill(shade(PALETTE.engineBlock, 1.25));
    }
    if (kind === 'lander') {
      // Fuel lines: two thin bands across the stubby block.
      g.rect(cx - blockWidth / 2, jointY + (upper - jointY) * 0.3, blockWidth, h * 0.03).fill(PALETTE.decouplerStripe);
    }
    if (kind === 'vacuum') {
      g.rect(cx - blockWidth / 2, jointY + (upper - jointY) * 0.8, blockWidth, h * 0.04).fill(PALETTE.engineBell);
    }
    if (kind === 'gimbal') {
      // Two actuator rods from the block to the bell's collar, and the swivel ring they hold.
      const rod = d * 0.04;
      g.rect(cx - d * 0.34, jointY - h * 0.02, rod, upper - jointY).fill(PALETTE.decouplerStripe);
      g.rect(cx + d * 0.34 - rod, jointY - h * 0.02, rod, upper - jointY).fill(PALETTE.decouplerStripe);
      g.circle(cx, jointY, d * 0.12).fill(PALETTE.engineBlock);
    }
  }
  if (bell) drawBell(g, kind, cx, y, h, d, swingRad);
}

/** The nozzle bell, turned by `swingRad` about its joint (positive is counter-clockwise on screen). */
export function drawBell(g: Pen, kind: EngineKind, cx: number, y: number, h: number, d: number, swingRad = 0): void {
  const geometry = BELLS[kind];
  const jointY = y + h * geometry.joint;
  const length = jointY - y;
  const steps = 8;
  const cos = Math.cos(swingRad);
  const sin = Math.sin(swingRad);
  const turn = (px: number, py: number): [number, number] => [cx + (px - cx) * cos - (py - jointY) * sin, jointY + (px - cx) * sin + (py - jointY) * cos];
  // Down the left side from the exit to the joint, then back up the right.
  const outline: number[] = [];
  for (let i = 0; i <= steps; i += 1) outline.push(...turn(cx - bellHalfWidth(kind, d, i / steps), y + length * (i / steps)));
  for (let i = steps; i >= 0; i -= 1) outline.push(...turn(cx + bellHalfWidth(kind, d, i / steps), y + length * (i / steps)));
  g.poly(outline).fill(PALETTE.engineBell);
  if (swingRad === 0) shadeProfile(g, cx, y, length, (t) => bellHalfWidth(kind, d, t), steps);
  // A lighter lip at the exit.
  const lip = length * 0.07;
  const exitHalf = bellHalfWidth(kind, d, 0);
  g.poly([...turn(cx - exitHalf, y), ...turn(cx + exitHalf, y), ...turn(cx + exitHalf, y + lip), ...turn(cx - exitHalf, y + lip)]).fill(shade(PALETTE.engineBell, 1.6));
}

/** The number of facets round a decoupler's shroud and ring (measured from the reference: panels of about 16.5° each). */
export const FACETS = 11;

/**
 * Draws `FACETS` flat facets round a cylinder (or a cone: `at(t, k)` is the x at height fraction t of the point k, −1 to 1,
 * across it), spaced evenly by angle so they are narrow at the edges, each shaded from dark on its left to bright on its right
 * in `steps` flat strips, as the reference's panels are. `colorAt(f)` is the colour at fraction f (0 to 1) across a facet.
 */
export function drawFacets(g: Pen, at: (t: number, k: number) => number, y: number, h: number, colorAt: (f: number) => number, steps = 6): void {
  for (let i = 0; i < FACETS; i += 1) {
    for (let strip = 0; strip < steps; strip += 1) {
      const a0 = ((i + strip / steps) / FACETS) * Math.PI - Math.PI / 2;
      const a1 = ((i + (strip + 1) / steps) / FACETS) * Math.PI - Math.PI / 2;
      const k0 = Math.sin(a0);
      const k1 = Math.sin(a1);
      g.poly([at(0, k0), y, at(0, k1), y, at(1, k1), y + h, at(1, k0), y + h]).fill(colorAt((strip + 0.5) / steps));
    }
  }
}

/** The pale blue-grey glass of the shroud's panels: a panel runs from 60% of this on its left to all of it on its right. */
const GLASS = 0xcfe0f0;
/** The height of the shroud, as a fraction of its width: the panel cage (the top band is on top of it). */
export const SHROUD_CAGE_RATIO = 0.6;
export const SHROUD_BAND_RATIO = 0.085;

/**
 * A decoupler's shroud, drawn to the reference (SFS): a pale top band with a small mount box and triangle at its middle, two thin
 * struts, and below it a cage of eleven flat blue-grey panels, each dark on its left and bright on its right, spaced by angle round
 * the cylinder. In the builder it stands behind the engine (the engine shows in front of the panels); launched, it is opaque over it.
 * `heightM` is the cage's height plus the band's; the shroud is as wide as the decoupler at its foot and as `topDiameterM` at its top.
 */
export function drawShroud(g: Pen, cx: number, bottomY: number, heightM: number, diameterM: number, topDiameterM = diameterM): void {
  const bottomHalf = diameterM / 2;
  const topHalf = topDiameterM / 2;
  const bandM = Math.min(heightM * 0.25, SHROUD_BAND_RATIO * diameterM);
  const cageH = heightM - bandM;
  const at = (t: number, k: number): number => cx + (bottomHalf + (topHalf - bottomHalf) * t) * k;
  const atCage = (t: number, k: number): number => at(t * (cageH / heightM), k);
  drawFacets(g, atCage, bottomY, cageH, (f) => shade(GLASS, 0.6 + 0.4 * f));
  // The band across the top: light, shaded in three bevel steps.
  const topY = bottomY + cageH;
  const topX = (k: number): number => cx + topHalf * k;
  const steps: [number, number][] = [[0.34, 0xd5d5d5], [0.3, 0xe8e8e8], [0.36, 0xdcdcdc]];
  let y = topY + bandM;
  for (const [fraction, color] of steps) {
    y -= bandM * fraction;
    g.rect(topX(-1), y, topX(1) - topX(-1), bandM * fraction).fill(color);
  }
  // The mount box and its triangle, hanging from the band's middle, and two thin struts to the sides.
  const boxW = 0.18 * diameterM;
  const boxH = 0.17 * diameterM;
  const boxTop = topY + bandM + 0.01 * diameterM;
  g.rect(cx - boxW / 2, boxTop - boxH, boxW, boxH).fill(0xe6e6e6);
  g.rect(cx - boxW / 2, boxTop - boxH * 0.14, boxW, boxH * 0.14).fill(0xf6f6f6);
  g.rect(cx - boxW / 2, boxTop - boxH, boxW, boxH * 0.14).fill(0xbdbdbd);
  g.poly([cx - 0.045 * diameterM, boxTop - boxH * 0.78, cx + 0.045 * diameterM, boxTop - boxH * 0.78, cx, boxTop - boxH * 0.22]).fill(PALETTE.shroud);
  const strut = 0.014 * diameterM;
  for (const side of [-1, 1]) {
    const x0 = cx + side * boxW * 0.5;
    const x1 = cx + side * 0.3 * diameterM;
    const yFrom = boxTop - boxH * 0.3;
    const yTo = boxTop - boxH - 0.06 * diameterM;
    g.poly([x0, yFrom, x0, yFrom - strut * 1.5, x1, yTo - strut * 1.5, x1, yTo]).fill(0xd2d2d2);
  }
}
