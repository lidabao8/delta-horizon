import { vlen, vlenSq, vcross } from '../math/vec2';
import type { StateVector } from '../orbit/kepler';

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
