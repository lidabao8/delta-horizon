import { getBody } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { landedPose } from '../flight/contact';
import type { StateVector } from '../orbit/kepler';
import { assemble, fullPropellant } from '../vessel/assemble';
import { massProps } from '../vessel/massProps';
import type { SimContext } from './context';
import type { Motion, VesselState, WorldState } from './state';

export interface Spawned {
  readonly world: WorldState;
  readonly vesselId: string;
}

function addVessel(
  world: WorldState,
  blueprint: Blueprint,
  bodyId: string,
  motion: Motion,
  angleRad: number,
  angularRateRadS: number,
  sim: SimContext,
): Spawned {
  const vessel: VesselState = {
    id: `vessel-${world.nextVesselNumber}`,
    name: blueprint.name,
    blueprint,
    propellant: fullPropellant(assemble(blueprint, sim.catalog)),
    bodyId,
    motion,
    angleRad,
    angularRateRadS,
    throttle: 0,
    steer: 0,
    engineIgnited: false,
  };
  return {
    world: {
      ...world,
      vessels: [...world.vessels, vessel],
      activeVesselId: vessel.id,
      nextVesselNumber: world.nextVesselNumber + 1,
    },
    vesselId: vessel.id,
  };
}

/** Puts a fully fuelled vessel on a body's launch site and makes it the active vessel. */
export function spawnOnPad(world: WorldState, blueprint: Blueprint, bodyId: string, sim: SimContext): Spawned {
  const body = getBody(sim.bodies, bodyId);
  if (!body.launchSite) throw new Error(`${body.name} has no launch site.`);
  const assembly = assemble(blueprint, sim.catalog);
  const comM = massProps(assembly, fullPropellant(assembly)).comM;
  const pose = landedPose(body, body.launchSite.longitudeRad, comM, world.timeS);
  return addVessel(
    world,
    blueprint,
    bodyId,
    { kind: 'landed', longitudeRad: body.launchSite.longitudeRad },
    pose.angleRad,
    pose.angularRateRadS,
    sim,
  );
}

/** Puts a fully fuelled vessel in flight at a given state and makes it the active vessel. */
export function spawnInFlight(
  world: WorldState,
  blueprint: Blueprint,
  bodyId: string,
  state: StateVector,
  angleRad: number,
  sim: SimContext,
): Spawned {
  getBody(sim.bodies, bodyId);
  return addVessel(world, blueprint, bodyId, { kind: 'physics', r: state.r, v: state.v }, angleRad, 0, sim);
}
