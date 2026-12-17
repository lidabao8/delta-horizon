import { inAtmosphere } from '../bodies/atmosphere';
import { getBody } from '../bodies/system';
import { propagateKepler, type StateVector } from '../orbit/kepler';
import { massProps, standingHeightM } from '../vessel/massProps';
import { thrusting } from './advanceVessel';
import type { SimContext } from './context';
import type { VesselState } from './state';
import type { BurnProgram } from './burnProgram';
import { vesselAssembly } from '../vessel/merged';
import { vesselKinematics } from './kinematics';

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
  // Landed with its physics running (save format 26): it is pinned where it stands, at the landed fields its physics kept up to date.
  if (vessel.motion.kind === 'landed') return pinLanded(vessel);
  if (vessel.motion.kind !== 'physics') return vessel;
  const { fusion: _cold, ...rest } = vessel;
  return {
    ...(vessel.fusion === undefined ? vessel : rest),
    motion: { kind: 'rails', r0: vessel.motion.r, v0: vessel.motion.v, t0: timeS },
    angularRateRadS: 0,
    steer: 0,
  };
}

/**
 * Pins a landed vessel whose physics still runs (save format 26) to the ground where it stands: its landed fields (longitude, tilt,
 * height) were kept up to date from its physics, so it stands just where it was. Any other vessel is returned as it is.
 */
export function pinLanded(vessel: VesselState): VesselState {
  if (vessel.motion.kind !== 'landed' || vessel.motion.r === undefined) return vessel;
  const { r: _r, v: _v, ...pinned } = vessel.motion;
  return { ...vessel, motion: pinned };
}

/**
 * Lets a pinned landed vessel's physics run again (save format 26), from the pose it is pinned at, when it is near the flown vessel
 * and was flown there (launched) and no launch clamp holds it. Any other vessel is returned as it is.
 */
export function unpinLanded(vessel: VesselState, timeS: number, sim: SimContext): VesselState {
  if (vessel.motion.kind !== 'landed' || vessel.motion.r !== undefined || vessel.launchedAtS === null) return vessel;
  const assembly = vesselAssembly(vessel, sim.catalog);
  if (assembly.allParts.some((part) => part.def.launchClamp)) return vessel;
  const pose = vesselKinematics(vessel, timeS, sim);
  return { ...vessel, motion: { ...vessel.motion, r: pose.r, v: pose.v }, angleRad: pose.angleRad, angularRateRadS: pose.angularRateRadS };
}

/** Takes a vessel off rails by evaluating its orbit at the current time. */
export function toPhysics(vessel: VesselState, timeS: number, sim: SimContext): VesselState {
  if (vessel.motion.kind !== 'rails') return vessel;
  const state = railsStateAt(vessel, timeS, sim);
  return { ...vessel, motion: { kind: 'physics', r: state.r, v: state.v }, sasHoldAngleRad: vessel.angleRad };
}

/** Whether a burn program has its engines off for now, so the vessel may coast on rails: a node not begun, a coasting flip and burn,
 * a flight plan's begun coast or waiting brake, or a plan's program step that rests. */
function programRests(program: BurnProgram, vessel: VesselState): boolean {
  switch (program.kind) {
    case 'flipBurn':
      return program.coasting === true;
    case 'node':
      return (vessel.nodes[0]?.remaining ?? null) === null;
    case 'plan': {
      const step = program.steps[program.index];
      if (!step || program.stepStartS === undefined) return false;
      if (step.kind === 'coast') return true;
      if (step.kind === 'brake') return program.resting === true;
      return step.kind === 'program' && programRests(program.inner ?? step.program, vessel);
    }
    default:
      return false;
  }
}

/** Why a vessel cannot go on rails right now, or null if it can. Landed vessels always can. */
export function railsBlocker(vessel: VesselState, sim: SimContext, heatZone = true): 'thrusting' | 'atmosphere' | null {
  if (vessel.motion.kind !== 'physics') return null;
  if (thrusting(vessel, sim)) return 'thrusting';
  // A burn program that is burning (any but a node not yet begun) keeps the vessel in physics, as thrust does (2026-12-05).
  const program = vessel.burnProgram;
  // A flip and burn coasting (engines off) may go on rails too, and so may a flight plan's coast or waiting brake (2026-12-17).
  if (program && !programRests(program, vessel)) return 'thrusting';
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
