import { airFlow, altitudeOf, inAtmosphere } from '../bodies/atmosphere';
import { getBody, type Body } from '../bodies/system';
import { vlen } from '../math/vec2';
import type { SimContext } from './context';
import type { InflateRefusedReason } from './events';
import { vesselKinematics } from './kinematics';
import type { VesselState } from './state';

/** Default maximum dynamic pressure (Pa) allowed when inflating a fusion tank (Milestone F). */
export const INFLATABLE_MAX_DYNAMIC_PRESSURE_PA = 50;

export interface InflateRefusal {
  readonly reason: InflateRefusedReason;
  readonly dynamicPressurePa: number;
}

/**
 * Checks whether an inflatable tank can inflate at `altitudeM` and `airspeedMS` around `body`.
 * Refuses above `maxDynamicPressurePa` or anywhere inside an atmosphere; returns `null` in vacuum.
 */
export function checkInflateEnvironment(
  body: Body,
  altitudeM: number,
  airspeedMS: number,
  maxDynamicPressurePa: number = INFLATABLE_MAX_DYNAMIC_PRESSURE_PA,
): InflateRefusal | null {
  const { dynamicPressurePa } = airFlow(body, altitudeM, airspeedMS);
  if (dynamicPressurePa > maxDynamicPressurePa) {
    return { reason: 'dynamicPressure', dynamicPressurePa };
  }
  if (inAtmosphere(body, altitudeM)) {
    return { reason: 'atmosphere', dynamicPressurePa };
  }
  return null;
}

/** Returns the refusal reason if `vessel` cannot inflate a tank right now, or `null` when allowed. */
export function inflateBlocker(vessel: VesselState, timeS: number, sim: SimContext): InflateRefusal | null {
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r, v } = vesselKinematics(vessel, timeS, sim);
  const airspeedMS = vessel.motion.kind === 'landed' ? 0 : vlen(v);
  return checkInflateEnvironment(body, altitudeOf(body, r), airspeedMS);
}
