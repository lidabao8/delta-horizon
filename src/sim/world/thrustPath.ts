import { FIXED_DT_S } from '../constants';
import { burnAdvanceFlown, burnSpanS, burnWarpBlocker, burnWarpMaxFactor } from './burnWarp';
import type { SimContext } from './context';
import { activeVessel, type WorldState } from './state';
import { warpFactor } from './warp';

/** One predicted point along the flown vessel's thrust path, in its body's non-rotating frame (m). */
export interface ThrustPathPoint {
  readonly x: number;
  readonly y: number;
  readonly bodyId: string;
  /** World time at the point (s), where known: a burn program's path gives it, so a click on the path can place a burn (2026-12-17). */
  readonly timeS?: number;
  /** Whether the engine runs on the way to this point (a burn program's path, 2026-12-17): the map draws these parts bright. */
  readonly lit?: boolean;
  /** The flight plan step flown on the way to this point, where it is one (2026-12-18: each step is drawn in its own color). */
  readonly step?: number;
}

/** Hard cap on simulated tick slices so low warp factors cannot stall a frame. */
const MAX_SLICES = 4000;
/** Stops floating-point rounding dust from adding a near-zero trailing slice. */
const TIME_EPS_S = 1e-9;

/**
 * Projects the flown vessel forward with `burnAdvanceFlown` in slices of one tick at the current warp,
 * up to `aheadS` (capped at `tuning.fusion.burnWarp.pathAheadS`) or until burn warp ends.
 * Returns positions relative to each point's parent body, starting with the vessel's current position.
 */
export function thrustPath(
  world: WorldState,
  sim: SimContext,
  aheadS = sim.catalog.tuning.fusion?.burnWarp.pathAheadS ?? 0,
  /** At most this many tick slices (the map passes fewer, to keep a frame short). */
  maxSlices = MAX_SLICES,
): ThrustPathPoint[] {
  const burnWarp = sim.catalog.tuning.fusion?.burnWarp;
  if (!burnWarp) return [];
  const limitS = Math.min(aheadS, burnWarp.pathAheadS);
  if (!(limitS > 0)) return [];

  const start = activeVessel(world);
  if (!start || start.motion.kind !== 'physics') return [];
  if (burnWarpBlocker(start, sim) !== null) return [];

  // At the physics levels the path is flown in slices of the first rails level (a slice of 1/60 s would reach only a minute
  // ahead); from the rails levels up it is sliced exactly as the warp flies.
  const tuning = sim.catalog.tuning;
  const factor = Math.min(Math.max(warpFactor(world, tuning), tuning.railsWarpLevels[0] ?? 1), burnWarpMaxFactor(start, sim));
  const tickSpanS = factor * FIXED_DT_S;
  const endS = world.timeS + limitS;

  let current: WorldState = { ...world, vessels: [start] };
  const points: ThrustPathPoint[] = [
    { x: start.motion.r.x, y: start.motion.r.y, bodyId: start.bodyId },
  ];

  const slices = Math.min(maxSlices, MAX_SLICES);
  for (let slice = 0; slice < slices && current.timeS + TIME_EPS_S < endS; slice += 1) {
    const vessel = activeVessel(current);
    if (!vessel || vessel.motion.kind !== 'physics') break;
    const spanS = burnSpanS(vessel, current.timeS, tickSpanS, sim, world.rules.infinitePropellant === true);
    if (!(spanS > 0)) break;
    const toS = Math.min(endS, current.timeS + spanS);
    const advanced = burnAdvanceFlown(current, toS, sim);
    const nextVessel = activeVessel(advanced.world);
    if (!nextVessel || nextVessel.motion.kind !== 'physics') break;
    if (advanced.world.timeS > current.timeS) {
      points.push({ x: nextVessel.motion.r.x, y: nextVessel.motion.r.y, bodyId: nextVessel.bodyId });
    }
    current = advanced.world;
    if (advanced.ended !== null) break;
  }

  return points.length > 1 ? points : [];
}
