import { bodyStateAt, getBody, type Body, type BodySystem } from '../bodies/system';
import { maxTerrainM } from '../bodies/terrain';
import { findRoot } from '../math/roots';
import { timeSincePeriapsis } from './anomaly';
import { elementsFromState, type OrbitElements } from './elements';
import { propagateKepler, type StateVector } from './kepler';
import { findNextEventInSpace } from './spaceEvents';

/**
 * Seconds until an orbit next crosses the circle of radius `radiusM` around
 * its body, going inward or outward. Null if it never does. Zero if it is
 * already past it: inside, for an inward crossing; outside and still moving
 * away, for an outward one.
 */
export function timeToRadius(
  state: StateVector,
  mu: number,
  radiusM: number,
  direction: 'inward' | 'outward',
): number | null {
  const distanceM = Math.hypot(state.r.x, state.r.y);
  const movingOut = state.r.x * state.v.x + state.r.y * state.v.y >= 0;
  if (direction === 'inward' && distanceM <= radiusM) return 0;
  if (direction === 'outward' && distanceM >= radiusM && movingOut) return 0;

  const el = elementsFromState(state, mu);
  if (direction === 'inward' && el.periapsisRadiusM > radiusM) return null;
  if (direction === 'outward' && el.apoapsisRadiusM < radiusM) return null;
  if (el.eccentricity < 1e-12) return null;

  // r(ν) = p / (1 + e cos ν) equals the radius at ±ν; inward crossings come before periapsis.
  const cos = Math.min(1, Math.max(-1, (el.semiLatusRectumM / radiusM - 1) / el.eccentricity));
  const crossingNu = (direction === 'inward' ? -1 : 1) * Math.acos(cos);
  const time = (nu: number): number => timeSincePeriapsis(el.semiLatusRectumM, el.eccentricity, mu, nu);
  let waitS = time(crossingNu) - time(el.trueAnomalyRad);
  if (waitS < 0) {
    if (!Number.isFinite(el.periodS)) return null;
    waitS += el.periodS;
  }
  return waitS;
}

export type OrbitEventKind =
  /** Reaching the top of the body's atmosphere, going down. */
  | 'atmosphereEntry'
  /** Reaching the surface of a body with no atmosphere. */
  | 'impact'
  /** Leaving the body's sphere of influence for its parent's. */
  | 'soiExit'
  /** Entering the sphere of influence of one of the body's children. */
  | 'soiEntry'
  /** The end of the stretch that has been searched for encounters. Nothing happens; the search resumes from here. */
  | 'searchHorizon';

export interface OrbitEvent {
  readonly kind: OrbitEventKind;
  /** Seconds from the state given. */
  readonly inS: number;
  /** For soiEntry, the body entered. */
  readonly childId?: string;
}

/** The nearest a vessel comes to a child body within the searched stretch. */
export interface ClosestApproach {
  readonly childId: string;
  readonly inS: number;
  /** Distance between centres. */
  readonly distanceM: number;
}

export interface EventSearch {
  readonly event: OrbitEvent | null;
  /** Set when a child body was searched for an encounter and none was found. */
  readonly closest: ClosestApproach | null;
}

export interface EventOptions {
  /** How far above the surface the vessel's centre is when its lowest point touches. */
  readonly clearanceM: number;
  /** The encounter search looks this many vessel orbits ahead. */
  readonly searchOrbits: number;
  /**
   * Whether the hot zone above a day side (a body with `surfaceHeat` and no air, Ember) ends a coast like an atmosphere does: warp
   * stops for the flown vessel there, since the heat is only worked out in physics. Default true; rails warp turns it off for
   * vessels nobody is flying, which are not removed at that boundary.
   */
  readonly heatZone?: boolean;
}

const speedAt = (mu: number, radiusM: number, semiMajorAxisM: number): number =>
  Math.sqrt(Math.max(0, mu * (2 / radiusM - 1 / semiMajorAxisM)));

/**
 * Looks for the moment a vessel enters a child body's sphere of influence
 * within the next `spanS` seconds. There is no formula for this, so it
 * samples the gap between the two: each step is no longer than the time the
 * gap could take to close at the fastest the two can approach, so an
 * encounter cannot be stepped over.
 */
function searchEncounter(
  state: StateVector,
  el: OrbitElements,
  mu: number,
  child: Body,
  startS: number,
  spanS: number,
): { entryInS: number | null; closest: ClosestApproach } {
  const childEl = elementsFromState(child.orbit!.epochState, child.orbit!.parentMu);
  const fastestMS =
    speedAt(mu, el.periapsisRadiusM, el.semiMajorAxisM) +
    speedAt(mu, childEl.periapsisRadiusM, childEl.semiMajorAxisM);
  const smallestStepS = child.soiRadiusM / 4 / fastestMS;

  /** Distance between the vessel and the edge of the child's sphere of influence. Negative inside it. */
  const gap = (inS: number): number => {
    const vessel = propagateKepler(state, mu, inS).r;
    const body = bodyStateAt(child, startS + inS).r;
    return Math.hypot(vessel.x - body.x, vessel.y - body.y) - child.soiRadiusM;
  };

  let t = 0;
  let d = gap(0);
  // Starting inside (having just left, say) does not count: it must come in from outside.
  let outside = d > 0;
  let best = { inS: 0, gapM: d, beforeS: 0, afterS: 0 };

  while (t < spanS) {
    const stepS = Math.min(spanS - t, Math.max(smallestStepS, (0.8 * Math.abs(d)) / fastestMS));
    const nextS = t + stepS;
    const nextD = gap(nextS);
    if (outside && nextD <= 0) {
      const entryInS = findRoot(gap, t, nextS, { tolerance: 1e-6 });
      return { entryInS, closest: { childId: child.id, inS: entryInS, distanceM: child.soiRadiusM } };
    }
    if (nextD > 0) outside = true;
    if (nextD < best.gapM) best = { inS: nextS, gapM: nextD, beforeS: t, afterS: Math.min(spanS, nextS + stepS) };
    else if (best.inS === t) best = { ...best, afterS: nextS };
    t = nextS;
    d = nextD;
  }

  // Tighten the closest approach by narrowing in on the lowest point between its neighbours.
  let lo = best.beforeS;
  let hi = best.afterS;
  for (let i = 0; i < 40 && hi - lo > 1e-3; i += 1) {
    const a = lo + (hi - lo) / 3;
    const b = hi - (hi - lo) / 3;
    if (gap(a) < gap(b)) hi = b;
    else lo = a;
  }
  const atS = (lo + hi) / 2;
  return {
    entryInS: null,
    closest: { childId: child.id, inS: atS, distanceM: gap(atS) + child.soiRadiusM },
  };
}

/**
 * The next event on a coast around `body`, starting from `state` at world
 * time `timeS`. Rails warp and the map's trajectory prediction both use
 * this, so the map shows exactly what warp will do.
 */
export function findNextEvent(
  state: StateVector,
  body: Body,
  timeS: number,
  system: BodySystem,
  options: EventOptions,
): EventSearch {
  // Milestone N: with no gravity there is no conic, only a straight line to a star's sphere (or nothing).
  if (body.mu === 0) return { event: findNextEventInSpace(state, body, timeS, system), closest: null };
  const candidates: OrbitEvent[] = [];

  if (body.atmosphere) {
    const inS = timeToRadius(state, body.mu, body.radiusM + body.atmosphere.topAltitudeM, 'inward');
    if (inS !== null) candidates.push({ kind: 'atmosphereEntry', inS });
  } else {
    // Milestone LF: with terrain, "could touch" starts at the top of the highest hills; physics finds the actual touch.
    const inS = timeToRadius(state, body.mu, body.radiusM + maxTerrainM(body) + options.clearanceM, 'inward');
    if (inS !== null) candidates.push({ kind: 'impact', inS });
    if (body.surfaceHeat && options.heatZone !== false) {
      const zoneS = timeToRadius(state, body.mu, body.radiusM + body.surfaceHeat.reachM, 'inward');
      if (zoneS !== null) candidates.push({ kind: 'atmosphereEntry', inS: zoneS });
    }
  }
  if (Number.isFinite(body.soiRadiusM)) {
    const inS = timeToRadius(state, body.mu, body.soiRadiusM, 'outward');
    if (inS !== null) candidates.push({ kind: 'soiExit', inS });
  }
  const soonest = (): OrbitEvent | null =>
    candidates.reduce<OrbitEvent | null>((first, event) => (!first || event.inS < first.inS ? event : first), null);

  // Encounters with the body's children.
  const el = elementsFromState(state, body.mu);
  let closest: ClosestApproach | null = null;
  let searched = false;
  const limit = soonest();
  for (const childId of body.childIds) {
    const child = getBody(system, childId);
    if (!child.orbit) continue;
    const childEl = elementsFromState(child.orbit.epochState, child.orbit.parentMu);
    // Skip the search if the orbit never reaches the distances the child sweeps.
    const reachesIn = el.periapsisRadiusM <= childEl.apoapsisRadiusM + child.soiRadiusM;
    const reachesOut = el.apoapsisRadiusM >= childEl.periapsisRadiusM - child.soiRadiusM;
    if (!reachesIn || !reachesOut) continue;

    const windowS = Number.isFinite(el.periodS)
      ? options.searchOrbits * el.periodS
      : options.searchOrbits * child.orbit.periodS;
    const spanS = Math.min(windowS, limit?.inS ?? Infinity);
    const result = searchEncounter(state, el, body.mu, child, timeS, spanS);
    if (result.entryInS !== null) {
      candidates.push({ kind: 'soiEntry', inS: result.entryInS, childId });
    } else {
      searched = true;
      if (!closest || result.closest.distanceM < closest.distanceM) closest = result.closest;
      // Beyond the window nothing is known, so the window's end is an event too.
      if (spanS === windowS) candidates.push({ kind: 'searchHorizon', inS: windowS });
    }
  }

  const event = soonest();
  return { event, closest: searched && event?.kind !== 'soiEntry' ? closest : null };
}
