import { getBody } from '../bodies/system';
import { surfaceRadiusM } from '../bodies/terrain';
import type { Tuning } from '../data/tuningSchema';
import { thrusting } from './advanceVessel';
import { burnWarpOnly } from './burnWarp';
import type { SimContext } from './context';
import { timeToImpact } from './flightPlanning';
import { vesselKinematics } from './kinematics';
import { groundClearanceM } from './rails';
import { activeVessel, type VesselState, type WorldState } from './state';

/**
 * Physics warp above 4× (Milestone 4 step B5): more fixed steps per tick,
 * never a larger step. Engines may not burn there, and warp drops to 4× near
 * the ground and under an open parachute. Every rule here is checked the same
 * way when a level is chosen, after commands, and after every step.
 */

/** Why the flown vessel may not warp faster than 4× now; null when it may. */
export type FastWarpBlocker = 'thrusting' | 'ground' | 'parachute';

/** The index of the fastest physics level at or below `factor`, found by factor in the list of levels. */
export function physicsIndexAtMost(tuning: Tuning, factor: number): number {
  let best = 0;
  tuning.physicsWarpLevels.forEach((level, index) => {
    if (level <= factor) best = index;
  });
  return best;
}

/** True when the warp level is a physics level faster than engines may run. */
export const isFastPhysicsWarp = (world: WorldState, tuning: Tuning): boolean =>
  world.warpIndex < tuning.physicsWarpLevels.length && tuning.physicsWarpLevels[world.warpIndex]! > tuning.fastWarp.enginesUpToFactor;

/** Whether the vessel's engines burn or its RCS fires: the one rule rails warp uses too ("thrusting"). */
export const enginesBurning = (vessel: VesselState, sim: SimContext): boolean => thrusting(vessel, sim);

/**
 * Why `vessel` may not warp faster than 4×: its engines burning; the ground
 * close (an impact within the tuned time, or its lowest point below the
 * tuned height while descending). An open parachute allows every physics level, ground or not.
 */
export function fastWarpBlocker(vessel: VesselState, timeS: number, sim: SimContext): FastWarpBlocker | null {
  if (vessel.isDebris) return null;
  // Engines marked for burn warp (Milestone F) may burn at every physics level; any other engine burning still blocks it.
  if (enginesBurning(vessel, sim) && !burnWarpOnly(vessel, sim)) return 'thrusting';
  if (vessel.motion.kind === 'landed') return null;
  // Under an open parachute every physics level is allowed, all the way down (the user's choice, 2026-11-30): the descent is slow and
  // the sim still takes every fixed step, so the touchdown is flown exactly as at 1×.
  if (vessel.parachute.status === 'deployed') return null;
  const tuning = sim.catalog.tuning.fastWarp;
  const impact = timeToImpact(vessel, timeS, sim);
  if (impact !== null && impact.inS < tuning.dropWithinImpactS) return 'ground';
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r, v } = vesselKinematics(vessel, timeS, sim);
  const radiusM = Math.hypot(r.x, r.y);
  const descending = r.x * v.x + r.y * v.y < 0;
  const lowestM = radiusM - surfaceRadiusM(body, r, timeS) - groundClearanceM(vessel, sim);
  return descending && lowestM < tuning.dropBelowM ? 'ground' : null;
}

/** The blocker for the flown vessel, or null with none flown. */
export const activeFastWarpBlocker = (world: WorldState, sim: SimContext): FastWarpBlocker | null => {
  const vessel = activeVessel(world);
  return vessel ? fastWarpBlocker(vessel, world.timeS, sim) : null;
};
