import { inAtmosphere } from '../bodies/atmosphere';
import { getBody } from '../bodies/system';
import { propagateKepler, type StateVector } from '../orbit/kepler';
import { assemble } from '../vessel/assemble';
import { massProps, standingHeightM } from '../vessel/massProps';
import { engineStatus } from './advanceVessel';
import type { SimContext } from './context';
import type { VesselState } from './state';

/** Where a vessel on rails is at world time `timeS`. */
export function railsStateAt(vessel: VesselState, timeS: number, sim: SimContext): StateVector {
  if (vessel.motion.kind !== 'rails') throw new Error(`${vessel.name} is not on rails.`);
  const body = getBody(sim.bodies, vessel.bodyId);
  return propagateKepler({ r: vessel.motion.r0, v: vessel.motion.v0 }, body.mu, timeS - vessel.motion.t0);
}

/**
 * Puts a flying vessel on rails. Its position and velocity are stored
 * exactly as they are, bit for bit, with the current time as the epoch. It
 * stops turning: on rails the attitude is frozen.
 */
export function toRails(vessel: VesselState, timeS: number): VesselState {
  if (vessel.motion.kind !== 'physics') return vessel;
  return {
    ...vessel,
    motion: { kind: 'rails', r0: vessel.motion.r, v0: vessel.motion.v, t0: timeS },
    angularRateRadS: 0,
    steer: 0,
  };
}

/** Takes a vessel off rails by evaluating its orbit at the current time. */
export function toPhysics(vessel: VesselState, timeS: number, sim: SimContext): VesselState {
  if (vessel.motion.kind !== 'rails') return vessel;
  const state = railsStateAt(vessel, timeS, sim);
  return { ...vessel, motion: { kind: 'physics', r: state.r, v: state.v }, sasHoldAngleRad: vessel.angleRad };
}

/** Why a vessel cannot go on rails right now, or null if it can. Landed vessels always can. */
export function railsBlocker(vessel: VesselState, sim: SimContext): 'thrusting' | 'atmosphere' | null {
  if (vessel.motion.kind !== 'physics') return null;
  if (engineStatus(vessel, assemble(vessel.blueprint, sim.catalog)).burning) return 'thrusting';
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r } = vessel.motion;
  return inAtmosphere(body, Math.hypot(r.x, r.y) - body.radiusM) ? 'atmosphere' : null;
}

/**
 * How far above the surface a vessel's centre of mass is when its lowest
 * point touches the ground. For predictions, legs count where they are
 * heading: out if they are deployed or deploying.
 */
export const groundClearanceM = (vessel: VesselState, sim: SimContext): number => {
  const assembly = assemble(vessel.blueprint, sim.catalog);
  return standingHeightM(assembly, massProps(assembly, vessel.propellant), vessel.legs.deployed);
};
