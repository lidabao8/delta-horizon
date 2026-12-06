import { inAtmosphere } from '../bodies/atmosphere';
import { getBody } from '../bodies/system';
import { propagateKepler, type StateVector } from '../orbit/kepler';
import { massProps, standingHeightM } from '../vessel/massProps';
import { thrusting } from './advanceVessel';
import type { SimContext } from './context';
import type { VesselState } from './state';
import { vesselAssembly } from '../vessel/merged';

/** Where a vessel on rails is at world time `timeS`. */
export function railsStateAt(vessel: VesselState, timeS: number, sim: SimContext): StateVector {
  if (vessel.motion.kind !== 'rails') throw new Error(`${vessel.name} is not on rails.`);
  const body = getBody(sim.bodies, vessel.bodyId);
  return propagateKepler({ r: vessel.motion.r0, v: vessel.motion.v0 }, body.mu, timeS - vessel.motion.t0);
}

/**
 * Puts a flying vessel on rails. Its position and velocity are stored
 * exactly as they are, bit for bit, with the current time as the epoch. It
 * stops turning: on rails the attitude is frozen. A vessel on rails is not
 * thrusting, so its fusion engines go cold (2026-12-04: no idling); they must
 * light again, paying the ignition, when it next burns.
 */
export function toRails(vessel: VesselState, timeS: number): VesselState {
  if (vessel.motion.kind !== 'physics') return vessel;
  const { fusion: _cold, ...rest } = vessel;
  return {
    ...(vessel.fusion === undefined ? vessel : rest),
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
export function railsBlocker(vessel: VesselState, sim: SimContext, heatZone = true): 'thrusting' | 'atmosphere' | null {
  if (vessel.motion.kind !== 'physics') return null;
  if (thrusting(vessel, sim)) return 'thrusting';
  // A burn program that is burning (any but a node not yet begun) keeps the vessel in physics, as thrust does (2026-12-05).
  const program = vessel.burnProgram;
  // A flip and burn coasting (engines off) may go on rails too.
  if (program && !(program.kind === 'flipBurn' && program.coasting) && (program.kind !== 'node' || (vessel.nodes[0]?.remaining ?? null) !== null)) return 'thrusting';
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r } = vessel.motion;
  const altitudeM = Math.hypot(r.x, r.y) - body.radiusM;
  // The hot zone over a day side (Ember) blocks the flown vessel's rails warp like an atmosphere does: its heat is worked out in physics.
  if (heatZone && body.surfaceHeat && altitudeM < body.surfaceHeat.reachM) return 'atmosphere';
  return inAtmosphere(body, altitudeM) ? 'atmosphere' : null;
}

/**
 * How far above the surface a vessel's centre of mass is when its lowest
 * point touches the ground. For predictions, legs count where they are
 * heading: out if they are deployed or deploying.
 */
export const groundClearanceM = (vessel: VesselState, sim: SimContext): number => {
  const assembly = vesselAssembly(vessel, sim.catalog);
  return standingHeightM(assembly, massProps(assembly, vessel.propellant), vessel.legs.deployed);
};
