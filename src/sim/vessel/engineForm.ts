import type { PartDef } from '../data/partSchema';

/**
 * An engine's form and nozzle (Milestone PA), moved here from `render/parts/engines.ts` on 2026-12-17 so the sim can size an
 * exhaust plume exactly as it is drawn (the plume's width is the nozzle's exit width). Pure numbers, no drawing; the renderer
 * re-exports all of it unchanged.
 */

export type EngineKind = 'standard' | 'vacuum' | 'lander' | 'heavy' | 'nuclear' | 'ion' | 'resisto' | 'solid' | 'fusion' | 'torch' | 'catalyzed' | 'beamCore';

/** The form an engine is drawn in: by its part where the game has one, else by what it does (so a new engine gets the nearest form). */
export function engineKind(def: PartDef): EngineKind {
  const engine = def.engine;
  if (!engine) return 'standard';
  if (engine.solid) return 'solid';
  if (def.id === 'engine-h') return 'heavy';
  if (def.id === 'engine-n') return 'nuclear';
  if (def.id === 'engine-ion') return 'ion';
  if (def.id === 'engine-rj') return 'resisto';
  if (def.id === 'fusion-drive') return 'fusion';
  if (def.id === 'fusion-torch') return 'torch';
  // Milestone A: the two antimatter drives.
  if (def.id === 'catalyzed-fusion-drive') return 'catalyzed';
  if (def.id === 'beam-core-drive') return 'beamCore';
  if (engine.antimatter) return engine.antimatter.share >= 0.1 ? 'beamCore' : 'catalyzed';
  if (engine.fusion) return engine.thrustVacN >= 30000 ? 'torch' : 'fusion';
  if (engine.ispVacS / engine.ispSlS > 1.8) return 'vacuum';
  if (engine.thrustVacN <= 60000) return 'lander';
  return 'standard';
}

/** The nozzle's shape: where it meets the body (fraction of the height), its half-widths there and at the exit (fractions of d), its flare. */
export interface BellGeometry {
  readonly joint: number;
  readonly topHalf: number;
  readonly exitHalf: number;
  /** How the width grows from the joint to the exit: 1 a straight cone, above 1 a bell that flares late. */
  readonly flare: number;
}

export const BELLS: Readonly<Record<EngineKind, BellGeometry>> = {
  standard: { joint: 0.56, topHalf: 0.15, exitHalf: 0.45, flare: 1.45 },
  vacuum: { joint: 0.72, topHalf: 0.1, exitHalf: 0.49, flare: 2.6 },
  lander: { joint: 0.36, topHalf: 0.15, exitHalf: 0.32, flare: 1 },
  heavy: { joint: 0.6, topHalf: 0.17, exitHalf: 0.47, flare: 1.5 },
  nuclear: { joint: 0.34, topHalf: 0.11, exitHalf: 0.3, flare: 1.7 },
  ion: { joint: 0.14, topHalf: 0.48, exitHalf: 0.48, flare: 1 },
  resisto: { joint: 0.4, topHalf: 0.09, exitHalf: 0.25, flare: 1.3 },
  solid: { joint: 0.12, topHalf: 0.17, exitHalf: 0.3, flare: 1.2 },
  fusion: { joint: 0.44, topHalf: 0.14, exitHalf: 0.38, flare: 1.35 },
  torch: { joint: 0.52, topHalf: 0.19, exitHalf: 0.48, flare: 1.9 },
  catalyzed: { joint: 0.48, topHalf: 0.16, exitHalf: 0.42, flare: 1.6 },
  beamCore: { joint: 0.6, topHalf: 0.12, exitHalf: 0.49, flare: 3.2 },
};

/** The half-width of the nozzle `t` of the way from its exit (0) to its joint (1), in metres, for a part of diameter `d`. */
export function bellHalfWidth(kind: EngineKind, d: number, t: number): number {
  const bell = BELLS[kind];
  return d * (bell.topHalf + (bell.exitHalf - bell.topHalf) * (1 - t) ** (1 / bell.flare));
}

/** The width of an engine's nozzle exit (m): the width its plume starts at. */
export const nozzleExitWidthM = (def: PartDef, d: number): number => 2 * bellHalfWidth(engineKind(def), d, 0);
