import { getBody } from '../bodies/system';
import { landedPose } from '../flight/contact';
import type { Vec2 } from '../math/vec2';
import { propagateKepler } from '../orbit/kepler';
import { hasLegs, massProps, contactShape, standingHeightM } from '../vessel/massProps';
import { legsOut } from './legs';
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
  const body = getBody(sim.bodies, vessel.bodyId);
  if (vessel.motion.kind === 'rails') {
    const state = propagateKepler({ r: vessel.motion.r0, v: vessel.motion.v0 }, body.mu, timeS - vessel.motion.t0);
    return { r: state.r, v: state.v, angleRad: vessel.angleRad, angularRateRadS: 0 };
  }
  const assembly = vesselAssembly(vessel, sim.catalog);
  const legsAreOut = hasLegs(assembly) && legsOut(vessel.legs, timeS, sim.catalog.tuning);
  return landedPose(body, vessel.motion.longitudeRad, standingHeightM(assembly, massProps(assembly, vessel.propellant), legsAreOut), timeS, contactShape(assembly, massProps(assembly, vessel.propellant), legsAreOut), vessel.motion.tiltRad);
}
