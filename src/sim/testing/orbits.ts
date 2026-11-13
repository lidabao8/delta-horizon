import { vlen, vlenSq, vcross } from '../math/vec2';
import type { Body } from '../bodies/system';
import { findNextEvent } from '../orbit/events';
import type { StateVector } from '../orbit/kepler';
import type { SimContext } from '../world/context';

/** Test support: quantities a two-body orbit must conserve. */

export const specificEnergy = (state: StateVector, mu: number): number =>
  vlenSq(state.v) / 2 - mu / vlen(state.r);

export const angularMomentum = (state: StateVector): number => vcross(state.r, state.v);

/** |a − b| relative to the size of b. */
export const relativeError = (a: number, b: number): number => Math.abs(a - b) / Math.abs(b);

/** The largest difference in position (m) and velocity (m/s) between two states. */
export function stateDifference(a: StateVector, b: StateVector): { positionM: number; velocityMS: number } {
  return {
    positionM: Math.hypot(a.r.x - b.r.x, a.r.y - b.r.y),
    velocityMS: Math.hypot(a.v.x - b.v.x, a.v.y - b.v.y),
  };
}

/**
 * A transfer ellipse from a 720 km circular orbit of the root body out to a
 * child's distance, clockwise, timed so the vessel reaches apoapsis
 * `leadRad` ahead of where the child will be. Zero lead gives an encounter.
 */
export function transferState(
  rootMu: number,
  childOrbitRadiusM: number,
  childPeriodS: number,
  leadRad: number,
): StateVector {
  const r1 = 720_000;
  const a = (r1 + childOrbitRadiusM) / 2;
  const speed = Math.sqrt(rootMu * (2 / r1 - 1 / a));
  const half = Math.PI * Math.sqrt(a ** 3 / rootMu);
  // The child starts on +x and moves clockwise; aim for where it will be after the half orbit.
  const childAngle = -(2 * Math.PI * half) / childPeriodS + leadRad;
  const departure = childAngle + Math.PI;
  return {
    r: { x: r1 * Math.cos(departure), y: r1 * Math.sin(departure) },
    v: { x: speed * Math.sin(departure), y: -speed * Math.cos(departure) },
  };
}

/** World time (from zero) at which a coast from `state` next meets an event, for checking warp against. */
export function nextOrbitEventTime(state: StateVector, body: Body, sim: SimContext): number {
  const search = findNextEvent(state, body, 0, sim.bodies, {
    clearanceM: 0,
    searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
  });
  if (!search.event) throw new Error('no event on this orbit');
  return search.event.inS;
}
