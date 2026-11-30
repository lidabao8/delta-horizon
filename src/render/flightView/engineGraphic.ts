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

/**
 * A decoupler's shroud around the engine above it: a skirt standing on the decoupler, as wide as the decoupler at its
 * foot and as wide as the part above the engine at its top, so it covers the whole engine and meets the tank above it.
 */
export function drawShroud(g: Pen, cx: number, bottomY: number, heightM: number, diameterM: number, topDiameterM = diameterM, opaque = false): void {
  const bottomHalf = diameterM / 2;
  const topHalf = topDiameterM / 2;
  const at = (t: number, k: number): number => cx + (bottomHalf + (topHalf - bottomHalf) * t) * k;
  // The shell: glass in the builder (the engine shows through, less faintly than before), opaque once launched.
  g.poly([cx - bottomHalf, bottomY, cx + bottomHalf, bottomY, cx + topHalf, bottomY + heightM, cx - topHalf, bottomY + heightM]).fill(opaque ? { color: 0x93a6ba } : { color: 0xa8c3de, alpha: 0.55 });
  drawRibs(g, at, bottomY, heightM, 6, PALETTE.shroud);
  g.rect(cx - topHalf, bottomY + heightM - 0.04, 2 * topHalf, 0.04).fill(PALETTE.decouplerStripe);
}

/**
 * Solid ribs on a round cage: spaced evenly by angle round the cylinder, so they bunch up toward its edges, one on each edge and
 * `n - 1` between; each is shaded across (bright in the middle, darker at its sides) so it reads as round. `at(t, k)` is the
 * x at height fraction t of the point k (−1 to 1) across the cage.
 */
export function drawRibs(g: Pen, at: (t: number, k: number) => number, bottomY: number, heightM: number, n: number, color: number): void {
  const halfAngle = (0.22 * Math.PI) / n;
  const shades = [0.74, 0.88, 1, 0.88, 0.74];
  for (let i = 0; i <= n; i += 1) {
    const centre = (i / n) * Math.PI - Math.PI / 2;
    shades.forEach((factor, strip) => {
      const lo = Math.max(-Math.PI / 2, centre - halfAngle + (strip * 2 * halfAngle) / shades.length);
      const hi = Math.min(Math.PI / 2, centre - halfAngle + ((strip + 1) * 2 * halfAngle) / shades.length);
      if (hi <= lo) return;
      const k0 = Math.sin(lo);
      const k1 = Math.sin(hi);
      g.poly([at(0, k0), bottomY, at(0, k1), bottomY, at(1, k1), bottomY + heightM, at(1, k0), bottomY + heightM]).fill(shade(color, factor));
    });
  }
}
