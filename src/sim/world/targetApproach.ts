import { getBody } from '../bodies/system';
import { closestApproach } from '../orbit/approach';
import { elementsFromState } from '../orbit/elements';
import { findNextEvent } from '../orbit/events';
import { propagateKepler, type StateVector } from '../orbit/kepler';
import type { Patch } from '../orbit/patches';
import type { Vec2 } from '../math/vec2';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import { groundClearanceM } from './rails';
import { findVessel, type WorldState } from './state';
import { liveTarget } from './target';

/**
 * The closest approach between the flown vessel and its target vessel
 * (Milestone 7 step A4), along a stretch of the flown vessel's predicted
 * path: the path as it is, or the path a maneuver node's burn leaves. Both
 * coast on their orbits around one body; the search ends where either path
 * ends (a change of sphere, air or the ground) or after the encounter
 * search's number of orbits. Read-only.
 */
export type TargetApproach =
  | {
      readonly kind: 'approach';
      /** World time of the closest approach. */
      readonly atS: number;
      readonly distanceM: number;
      readonly relativeSpeedMS: number;
      /** The body both orbit, and where each is then, relative to it. */
      readonly bodyId: string;
      readonly vesselR: Vec2;
      readonly targetR: Vec2;
    }
  /** The stretch of path and the target are around different bodies: the search does not cross a change of sphere. */
  | { readonly kind: 'otherSphere' };

/**
 * The closest approach along `path` (one patch of the flown vessel's
 * predicted path) to the target vessel; null without a target vessel, or
 * when the target is landed.
 */
export function targetApproach(world: WorldState, sim: SimContext, path: Patch): TargetApproach | null {
  const target = liveTarget(world);
  if (!target || target.kind !== 'vessel') return null;
  const other = findVessel(world, target.id);
  if (!other || other.motion.kind === 'landed') return null;
  if (other.bodyId !== path.bodyId) return { kind: 'otherSphere' };

  const body = getBody(sim.bodies, path.bodyId);
  const nowS = world.timeS;
  const theirs = vesselKinematics(other, nowS, sim);
  const targetNow: StateVector = { r: theirs.r, v: theirs.v };
  // Where the target's own coast ends: past that it is no longer on this orbit.
  const search = findNextEvent(targetNow, body, nowS, sim.bodies, {
    clearanceM: groundClearanceM(other, sim),
    searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
  });
  const targetEndS = search.event && search.event.kind !== 'searchHorizon' ? nowS + search.event.inS : Infinity;

  const startS = Math.max(path.startS, nowS);
  const ownStart = startS === path.startS ? path.state : propagateKepler(path.state, body.mu, startS - path.startS);
  const targetStart = propagateKepler(targetNow, body.mu, startS - nowS);
  const periods = [elementsFromState(ownStart, body.mu).periodS, elementsFromState(targetStart, body.mu).periodS].filter((periodS) =>
    Number.isFinite(periodS),
  );
  const horizonS = periods.length > 0 ? sim.catalog.tuning.encounterSearchOrbits * periods[0]! : Infinity;
  const endS = Math.min(path.endS, targetEndS, startS + horizonS);
  if (!Number.isFinite(endS) || endS <= startS) return null;

  const found = closestApproach(ownStart, targetStart, body.mu, endS - startS);
  return {
    kind: 'approach',
    atS: startS + found.inS,
    distanceM: found.distanceM,
    relativeSpeedMS: found.relativeSpeedMS,
    bodyId: body.id,
    vesselR: found.a.r,
    targetR: found.b.r,
  };
}
