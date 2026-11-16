import { getBody } from '../bodies/system';
import { findNextEvent } from '../orbit/events';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import { nodeInfo } from './maneuverInfo';
import { groundClearanceM } from './rails';
import type { VesselState } from './state';

/**
 * The upcoming events of a vessel (Milestone 7 step A8): its next change of
 * sphere, entry into air or impact, from the shared event finder, and the
 * start of its next burn, from the same figures rails warp stops for. Read
 * only: it searches afresh and never touches rails warp's cached answers.
 */

export type UpcomingKind = 'soiExit' | 'soiEntry' | 'atmosphereEntry' | 'impact' | 'burn';

export interface UpcomingEvent {
  readonly vesselId: string;
  readonly kind: UpcomingKind;
  /** World time of the event; for a burn, when it should start. */
  readonly atS: number;
  /** The body around which it happens; for a change of sphere, the body whose sphere is entered. */
  readonly bodyId: string;
}

/** A vessel's upcoming events, soonest first; none for debris or a landed vessel. */
export const vesselUpcoming = (vessel: VesselState, nowS: number, sim: SimContext): UpcomingEvent[] => vesselUpcomingSearch(vessel, nowS, sim).events;

/**
 * The same, with the time up to which the search looked (`untilS`): when the
 * finder found nothing within its search horizon, the list must be searched
 * again once that time has passed, as rails warp does. Infinity when the
 * search was not cut short.
 */
export function vesselUpcomingSearch(vessel: VesselState, nowS: number, sim: SimContext): { events: UpcomingEvent[]; untilS: number } {
  if (vessel.isDebris || vessel.motion.kind === 'landed') return { events: [], untilS: Infinity };
  const events: UpcomingEvent[] = [];
  let untilS = Infinity;
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r, v } = vesselKinematics(vessel, nowS, sim);
  const found = findNextEvent({ r, v }, body, nowS, sim.bodies, {
    clearanceM: groundClearanceM(vessel, sim),
    searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
  }).event;
  if (found?.kind === 'searchHorizon') untilS = nowS + found.inS;
  if (found && found.kind !== 'searchHorizon') {
    const bodyId = found.kind === 'soiExit' ? (body.parentId ?? body.id) : found.kind === 'soiEntry' ? found.childId! : body.id;
    events.push({ vesselId: vessel.id, kind: found.kind, atS: nowS + found.inS, bodyId });
  }
  const burn = nodeInfo(vessel, nowS, sim);
  if (burn) {
    const inS = burn.startInS ?? burn.timeToNodeS;
    if (inS > 0) events.push({ vesselId: vessel.id, kind: 'burn', atS: nowS + inS, bodyId: vessel.bodyId });
  }
  return { events: events.sort((a, b) => a.atS - b.atS), untilS };
}

/** Every vessel's upcoming events in one list, soonest first (ties in vessel order). */
export function upcomingEvents(vessels: readonly VesselState[], nowS: number, sim: SimContext): UpcomingEvent[] {
  return vessels.flatMap((vessel) => vesselUpcoming(vessel, nowS, sim)).sort((a, b) => a.atS - b.atS);
}
