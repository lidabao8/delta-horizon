/**
 * Milestone R: the one place a physics step chooses between Newtonian and relativistic motion. A segment whose starting speed
 * (relative to the parent body) is below the threshold calls `integrateSegment` with exactly the arguments it always had, so every
 * flight below 1% of c is bit-for-bit what it was. With no `relativity` tuning every segment is Newtonian.
 */
import type { Tuning } from '../data/tuningSchema';
import type { FlightParams, FlightVars } from './forces';
import { integrateSegment, type SegmentOutcome } from './integrator';
import { integrateRelativisticSegment, isRelativisticSpeed } from './relativisticStep';

export interface FlightSegmentOutcome extends SegmentOutcome {
  /** How far the ship's clock fell behind home time over the segment (s): absent for a Newtonian segment (nothing is counted). */
  readonly lagGainS?: number;
}

export function integrateFlightSegment(
  y: FlightVars,
  params: FlightParams,
  dtS: number,
  relativity: Tuning['relativity'],
  /** Infinite propellant: a relativistic segment keeps the mass as it is (a Newtonian one is today's, unchanged). */
  holdPools = false,
): FlightSegmentOutcome {
  if (!relativity || !isRelativisticSpeed(Math.hypot(y.vx, y.vy), relativity.thresholdFractionOfC)) return integrateSegment(y, params, dtS);
  return integrateRelativisticSegment(y, params, dtS, holdPools);
}
