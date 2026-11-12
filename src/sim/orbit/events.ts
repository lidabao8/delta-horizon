import type { Body } from '../bodies/system';
import { timeSincePeriapsis } from './anomaly';
import { elementsFromState } from './elements';
import type { StateVector } from './kepler';

/**
 * Seconds until an orbit next crosses the circle of radius `radiusM` around
 * its body, going inward or outward. Null if it never does. Zero if it is
 * already on the far side (already inside for an inward crossing, already
 * outside for an outward one).
 */
export function timeToRadius(
  state: StateVector,
  mu: number,
  radiusM: number,
  direction: 'inward' | 'outward',
): number | null {
  const distanceM = Math.hypot(state.r.x, state.r.y);
  if (direction === 'inward' ? distanceM <= radiusM : distanceM >= radiusM) return 0;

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

export type OrbitEventKind = 'atmosphereEntry' | 'impact';

export interface OrbitEvent {
  readonly kind: OrbitEventKind;
  /** Seconds from the state given. */
  readonly inS: number;
}

/**
 * The next thing that ends a coast around `body`: entering its atmosphere,
 * or, where there is none, reaching the surface. `clearanceM` is how far
 * above the surface the vessel's centre is when its lowest point touches.
 * (Leaving the sphere of influence is added in step 11.)
 */
export function nextOrbitEvent(state: StateVector, body: Body, clearanceM = 0): OrbitEvent | null {
  if (body.atmosphere) {
    const inS = timeToRadius(state, body.mu, body.radiusM + body.atmosphere.topAltitudeM, 'inward');
    return inS === null ? null : { kind: 'atmosphereEntry', inS };
  }
  const inS = timeToRadius(state, body.mu, body.radiusM + clearanceM, 'inward');
  return inS === null ? null : { kind: 'impact', inS };
}
