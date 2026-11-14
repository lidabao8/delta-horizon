import { getBody } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { landedPose } from '../flight/contact';
import { STOWED } from '../flight/parachute';
import type { StateVector } from '../orbit/kepler';
import { assemble, fullPropellant } from '../vessel/assemble';
import { massProps, standingHeightM } from '../vessel/massProps';
import { activeEngine, autoStage } from '../vessel/staging';
import type { SimContext } from './context';
import { LEGS_OUT, type Motion, type VesselState, type WorldState } from './state';

export interface Spawned {
  readonly world: WorldState;
  readonly vesselId: string;
}

/**
 * Makes a new vessel. Its parts are given their stage numbers by `autoStage`,
 * whatever the design said: until the engineer's panel reads stored stages,
 * every vessel flies the automatic sequence the panel describes. With
 * `engineIgnited`, the engine at the bottom is already lit (its stage has
 * fired); with no engine there, nothing is.
 */
function addVessel(
  world: WorldState,
  design: Blueprint,
  bodyId: string,
  motion: Motion,
  angleRad: number,
  angularRateRadS: number,
  engineIgnited: boolean,
  sim: SimContext,
): Spawned {
  const blueprint = autoStage(design, sim.catalog);
  const engine = activeEngine(assemble(blueprint, sim.catalog));
  const engineStage = engine ? blueprint.parts.find((part) => part.id === engine.instanceId)?.stage : undefined;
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
    nextStage: engineIgnited && engineStage !== undefined ? engineStage + 1 : 0,
    legs: LEGS_OUT,
    launchedAtS: motion.kind === 'landed' ? null : world.timeS,
    isDebris: false,
    sasMode: 'hold',
    sasHoldAngleRad: angleRad,
    velocityReference:
      motion.kind === 'physics' &&
      Math.hypot(motion.r.x, motion.r.y) - getBody(sim.bodies, bodyId).radiusM >=
        sim.catalog.tuning.velocityReferenceSwitchAltitudeM
        ? 'orbit'
        : 'surface',
    parachute: STOWED,
    node: null,
    records: [],
    fundedShare: 1,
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
  const pose = landedPose(body, body.launchSite.longitudeRad, standingHeightM(assembly, massProps(assembly, fullPropellant(assembly)), LEGS_OUT.deployed), world.timeS);
  return addVessel(
    world,
    blueprint,
    bodyId,
    { kind: 'landed', longitudeRad: body.launchSite.longitudeRad },
    pose.angleRad,
    pose.angularRateRadS,
    false,
    sim,
  );
}

/**
 * Puts a fully fuelled vessel in flight at a given state and makes it the
 * active vessel. With `engineIgnited` its lowest engine is already lit, so
 * the throttle works straight away.
 */
export function spawnInFlight(
  world: WorldState,
  blueprint: Blueprint,
  bodyId: string,
  state: StateVector,
  angleRad: number,
  sim: SimContext,
  engineIgnited = false,
): Spawned {
  getBody(sim.bodies, bodyId);
  const motion: Motion = { kind: 'physics', r: state.r, v: state.v };
  return addVessel(world, blueprint, bodyId, motion, angleRad, 0, engineIgnited, sim);
}
