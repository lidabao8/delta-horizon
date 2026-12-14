import { getBody, starOf } from '../bodies/system';
import type { Tuning } from '../data/tuningSchema';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { activeVessel, type WorldState } from './state';

/**
 * Milestone N: the deep warp levels (10⁷×, 10⁸×) come after the rails levels in the list and are offered only while the flown
 * vessel is in the space between the stars. Entering a star's sphere drops warp to the top rails level.
 */

/** The index of the top ordinary rails level. */
export const topRailsIndex = (tuning: Tuning): number => tuning.physicsWarpLevels.length + tuning.railsWarpLevels.length - 1;

/** The highest warp index offered now: a deep level only while the flown vessel is between the stars. */
export function topOfferedWarpIndex(world: WorldState, sim: SimContext): number {
  const tuning = sim.catalog.tuning;
  const flown = activeVessel(world);
  const inSpace = flown !== undefined && getBody(sim.bodies, flown.bodyId).isSpace;
  return inSpace ? topRailsIndex(tuning) + tuning.deepSpaceWarpLevels.length : topRailsIndex(tuning);
}

/**
 * A world at a deep level that is no longer offered (the flown vessel entered a star's system) drops to the top rails level, with
 * a `warpStopped` naming the star. Null when nothing needs to change.
 */
export function capDeepWarp(world: WorldState, sim: SimContext): { world: WorldState; events: SimEvent[] } | null {
  const top = topOfferedWarpIndex(world, sim);
  if (world.warpIndex <= top) return null;
  const tuning = sim.catalog.tuning;
  const index = topRailsIndex(tuning);
  const flown = activeVessel(world);
  const star = flown ? starOf(sim.bodies, flown.bodyId) : null;
  return {
    world: { ...world, warpIndex: index },
    events: flown
      ? [{ type: 'warpStopped', timeS: world.timeS, vesselId: flown.id, reason: 'starSystem', toFactor: tuning.railsWarpLevels[tuning.railsWarpLevels.length - 1]!, ...(star ? { bodyId: star.id } : {}) }]
      : [],
  };
}
