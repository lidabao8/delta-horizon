import type { Tuning } from '../data/tuningSchema';
import type { LegsState } from './state';

/**
 * Whether a vessel's legs are fully out at `timeS`. They swing out or in
 * over the tuned deploy time; while moving, and when stowed, they count as
 * stowed. Work it out once per step and use that answer throughout the step.
 */
export function legsOut(legs: LegsState, timeS: number, tuning: Tuning): boolean {
  if (!legs.deployed) return false;
  return legs.changedAtS === null || timeS - legs.changedAtS >= tuning.legs.deployTimeS;
}

/** Whether the legs are moving at `timeS`. */
export const legsMoving = (legs: LegsState, timeS: number, tuning: Tuning): boolean =>
  legs.changedAtS !== null && timeS - legs.changedAtS < tuning.legs.deployTimeS;

/**
 * The legs as they are left by a touchdown: settled where they count, so a
 * landed vessel's legs never change under it (out if fully out, otherwise
 * stowed, even if they were on their way out).
 */
export const settledLegs = (out: boolean): LegsState => ({ deployed: out, changedAtS: null });
