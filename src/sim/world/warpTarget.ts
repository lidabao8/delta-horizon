import { getBody } from '../bodies/system';
import { elementsFromState, timeToApoapsis, timeToPeriapsis } from '../orbit/elements';
import { findNextEvent } from '../orbit/events';
import type { SimContext } from './context';
import type { WarpRefusedReason } from './events';
import { vesselKinematics } from './kinematics';
import { nodeInfo } from './maneuverInfo';
import { groundClearanceM } from './rails';
import type { VesselState, WarpTargetKind } from './state';

/**
 * Where a "warp to" would stop for the flown vessel (Milestone 4 step B3):
 * the time, or why there is no such point ahead. Apoapsis and periapsis come
 * from the orbit's elements, as the HUD's figures do; the next change of
 * sphere of influence from the shared event finder; the node from the same
 * burn stop rails warp uses. A clicked point arrives as a time.
 */
export type WarpTargetTime = { readonly timeS: number } | { readonly refused: WarpRefusedReason };

export function warpTargetTime(vessel: VesselState, kind: Exclude<WarpTargetKind, 'event'>, nowS: number, pointTimeS: number | null, sim: SimContext): WarpTargetTime {
  if (kind === 'point') return pointTimeS !== null && pointTimeS > nowS ? { timeS: pointTimeS } : { refused: 'notAhead' };
  if (kind === 'node') {
    const burn = nodeInfo(vessel, nowS, sim);
    // A first node planned beyond a change of sphere cannot be warped to yet: warp to the change first.
    if (!burn) return { refused: vessel.nodes.length > 0 ? 'nodeBeyondSphere' : 'noNode' };
    const stopAtS = nowS + (burn.startInS ?? burn.timeToNodeS) - sim.catalog.tuning.warpStopBeforeBurnS;
    // Warp stops this long before the burn should start; once that moment has come, it is time to burn.
    return stopAtS > nowS ? { timeS: stopAtS } : { refused: 'burnNow' };
  }
  if (vessel.motion.kind === 'landed') return { refused: 'landed' };

  const body = getBody(sim.bodies, vessel.bodyId);
  const { r, v } = vesselKinematics(vessel, nowS, sim);
  if (kind === 'soi') {
    const search = findNextEvent({ r, v }, body, nowS, sim.bodies, {
      clearanceM: groundClearanceM(vessel, sim),
      searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
    });
    const event = search.event;
    // The air or the ground first, or nothing found within the search: no change of sphere ahead.
    if (!event || (event.kind !== 'soiExit' && event.kind !== 'soiEntry')) return { refused: 'noSoiChange' };
    return { timeS: nowS + event.inS };
  }

  // Milestone N: a straight line between the stars has neither apsis.
  if (body.mu === 0) return { refused: kind === 'apoapsis' ? 'noApoapsis' : 'noPeriapsis' };
  const elements = elementsFromState({ r, v }, body.mu);
  if (kind === 'apoapsis') {
    // No apoapsis on an escape path, nor one at or beyond the edge of the sphere (the map shows none there).
    if (!Number.isFinite(elements.apoapsisRadiusM) || elements.apoapsisRadiusM >= body.soiRadiusM) return { refused: 'noApoapsis' };
    const inS = timeToApoapsis(elements);
    if (inS === null) return { refused: 'noApoapsis' };
    // At the apoapsis right now: the next one, an orbit on.
    return { timeS: nowS + (inS > 1e-6 ? inS : inS + elements.periodS) };
  }
  const inS = timeToPeriapsis(elements);
  if (inS === null) return { refused: 'noPeriapsis' };
  if (inS > 1e-6) return { timeS: nowS + inS };
  return Number.isFinite(elements.periodS) ? { timeS: nowS + inS + elements.periodS } : { refused: 'noPeriapsis' };
}

/** Kinds whose stop is their stored time; the node and change-of-sphere kinds stop at their own events in rails warp. */
export const stopsAtItsTime = (kind: WarpTargetKind): boolean => kind === 'point' || kind === 'apoapsis' || kind === 'periapsis' || kind === 'event';
