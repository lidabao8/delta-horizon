/**
 * Milestone R: the one place a physics step chooses between Newtonian and relativistic motion. A segment whose starting speed
 * (relative to the parent body) is below the threshold calls `integrateSegment` with exactly the arguments it always had, so every
 * flight below 1% of c is bit-for-bit what it was. With no `relativity` tuning every segment is Newtonian.
 */
import type { Tuning } from '../data/tuningSchema';
import { compactLagRate } from '../math/gravDilation';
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
  /**
   * Milestone T: the Schwarzschild radius (m) when the vessel is inside a `compact` body's sphere. There the motion is plain Newton
   * in the state velocity (read as proper velocity), and the clock's lag is gravity's slowing times the speed's (`docs/milestone-t.md`
   * 1.3 and 1.4), averaged from the segment's two ends.
   */
  compactSchwarzschildM: number | null = null,
): FlightSegmentOutcome {
  if (compactSchwarzschildM !== null && relativity) {
    const out = integrateSegment(y, params, dtS);
    const at = (vars: FlightVars): number => compactLagRate(Math.hypot(vars.rx, vars.ry), Math.hypot(vars.vx, vars.vy), compactSchwarzschildM);
    return { ...out, lagGainS: ((at(y) + at(out.vars)) / 2) * out.elapsedS };
  }
  if (!relativity || !isRelativisticSpeed(Math.hypot(y.vx, y.vy), relativity.thresholdFractionOfC)) return integrateSegment(y, params, dtS);
  return integrateRelativisticSegment(y, params, dtS, holdPools);
}
