import { getBody } from '../bodies/system';
import type { Vec2 } from '../math/vec2';
import { propagateKepler } from '../orbit/kepler';
import { hasLegs, massProps } from '../vessel/massProps';
import { legsOut } from './legs';
import { restingPose } from './standing';
import type { SimContext } from './context';
import type { VesselState } from './state';
import { vesselAssembly } from '../vessel/merged';

/** Where a vessel is and how it is moving, whatever mode it is in. */
export interface Kinematics {
  /** Centre of mass relative to the parent body's centre, non-rotating axes. */
  readonly r: Vec2;
  readonly v: Vec2;
  readonly angleRad: number;
  readonly angularRateRadS: number;
}

/** A vessel's position, velocity and attitude at world time `timeS`. */
export function vesselKinematics(vessel: VesselState, timeS: number, sim: SimContext): Kinematics {
  if (vessel.motion.kind === 'physics') {
    return {
      r: vessel.motion.r,
      v: vessel.motion.v,
      angleRad: vessel.angleRad,
      angularRateRadS: vessel.angularRateRadS,
    };
  }
  // Landed with its physics still running (save format 26): where its physics has it, like any flying vessel.
  if (vessel.motion.kind === 'landed' && vessel.motion.r !== undefined && vessel.motion.v !== undefined) {
    return { r: vessel.motion.r, v: vessel.motion.v, angleRad: vessel.angleRad, angularRateRadS: vessel.angularRateRadS };
  }
  const body = getBody(sim.bodies, vessel.bodyId);
  if (vessel.motion.kind === 'rails') {
    const state = propagateKepler({ r: vessel.motion.r0, v: vessel.motion.v0 }, body.mu, timeS - vessel.motion.t0);
    return { r: state.r, v: state.v, angleRad: vessel.angleRad, angularRateRadS: 0 };
  }
  const assembly = vesselAssembly(vessel, sim.catalog);
  const legsAreOut = hasLegs(assembly) && legsOut(vessel.legs, timeS, sim.catalog.tuning);
  return restingPose(body, assembly, massProps(assembly, vessel.propellant), legsAreOut, vessel.motion.longitudeRad, timeS, sim.catalog.tuning, vessel.motion.tiltRad, vessel.motion.heightM);
}
