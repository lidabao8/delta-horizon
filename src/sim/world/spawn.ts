import { getBody } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { landedPose } from '../flight/contact';
import { STOWED } from '../flight/parachute';
import type { StateVector } from '../orbit/kepler';
import { assemble, fullPropellant, type Assembly } from '../vessel/assemble';
import { contactShape, massProps, standingHeightM } from '../vessel/massProps';
import { activeEngine, withStages } from '../vessel/staging';
import type { SimContext } from './context';
import { LEGS_OUT, NO_TRANSLATE, type LegsState, type Motion, type VesselState, type WorldState } from './state';

export interface Spawned {
  readonly world: WorldState;
  readonly vesselId: string;
}

export interface SpawnOptions {
  /**
   * Whether fusion tanks start full on launch.
   * When omitted, Sandbox fills them and Science/Career leave them empty.
   */
  readonly fusionTanksStartFull?: boolean;
}

/** Minimal part shape needed to strip fusion fuel from a propellant map. */
export interface FuelTankPart {
  readonly instanceId: string;
  readonly fuel?: unknown;
  readonly def: { readonly tank?: unknown };
}

/**
 * Resolves whether a newly spawned vessel's fusion tanks start full.
 * An explicit option overrides the mode default (full in Sandbox, empty in Science and Career).
 */
export function shouldFillFusionTanks(world: { readonly career?: unknown; readonly rules?: { readonly fusionTanksFull?: boolean } }, option?: boolean): boolean {
  return option ?? world.rules?.fusionTanksFull ?? !world.career;
}

/**
 * Returns a vessel's starting propellant map: all chemical tanks full, and fusion tanks and Penning traps (Milestone A)
 * either full (`fillFusion = true`) or empty (`fillFusion = false`).
 */
export function startingPropellant(
  full: Readonly<Record<string, number>>,
  parts: Iterable<FuelTankPart>,
  fillFusion: boolean,
): Record<string, number> {
  const propellant: Record<string, number> = { ...full };
  if (!fillFusion) {
    for (const part of parts) {
      // Milestone A: Penning traps follow the same rule as fusion tanks (full in Sandbox, empty in Science and Career).
      if ((part.fuel !== undefined && part.def.tank) || (part.def.tank as { readonly trap?: unknown } | undefined)?.trap !== undefined) propellant[part.instanceId] = 0;
    }
  }
  return propellant;
}

/**
 * Makes a new vessel. It keeps the design's own stage numbers if the player
 * set them, and otherwise gets the automatic sequence (`withStages`): the
 * same staging the engineer's panel shows. With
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
  legs: LegsState = LEGS_OUT,
  options?: SpawnOptions,
): Spawned {
  const blueprint = withStages(design, sim.catalog);
  const assembly = assemble(blueprint, sim.catalog);
  const engine = activeEngine(assembly);
  const engineStage = engine ? blueprint.parts.find((part) => part.id === engine.instanceId)?.stage : undefined;
  const fillFusion = shouldFillFusionTanks(world, options?.fusionTanksStartFull);
  const vessel: VesselState = {
    id: `vessel-${world.nextVesselNumber}`,
    name: blueprint.name,
    blueprint,
    // Fusion tanks launch full when the option is on (Sandbox default) and empty otherwise (Science/Career default).
    propellant: fillFusion ? fullPropellant(assembly) : withoutFusionFuel(assembly),
    bodyId,
    motion,
    angleRad,
    angularRateRadS,
    throttle: 0,
    steer: 0,
    translate: NO_TRANSLATE,
    nextStage: engineIgnited && engineStage !== undefined ? engineStage + 1 : 0,
    legs,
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
    nodes: [],
    records: [],
    science: [],
    fundedShare: 1,
    docked: [],
    controlPartId: null,
    disabledEngines: [],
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

/**
 * A rocket leaves the pad with its landing legs retracted unless a leg is set to "deployed at launch" in the builder.
 * A vessel with no legs keeps the old default (the flag means nothing to it).
 */
export function legsAtLaunch(blueprint: Blueprint, sim: SimContext): LegsState {
  const legs = blueprint.parts.filter((part) => sim.catalog.parts[part.partId]?.leg);
  if (legs.length === 0 || legs.some((part) => part.params?.deployedAtLaunch)) return LEGS_OUT;
  return { deployed: false, changedAtS: null };
}

/** Puts a fully fuelled vessel on a body's launch site and makes it the active vessel. */
export function spawnOnPad(world: WorldState, blueprint: Blueprint, bodyId: string, sim: SimContext, options?: SpawnOptions): Spawned {
  const body = getBody(sim.bodies, bodyId);
  if (!body.launchSite) throw new Error(`${body.name} has no launch site.`);
  return spawnLanded(world, blueprint, bodyId, body.launchSite.longitudeRad, sim, legsAtLaunch(blueprint, sim), options);
}

/** Puts a fully fuelled vessel standing on a body's surface at a longitude (any body with ground) and makes it the active vessel. */
export function spawnLanded(world: WorldState, blueprint: Blueprint, bodyId: string, longitudeRad: number, sim: SimContext, legs: LegsState = LEGS_OUT, options?: SpawnOptions): Spawned {
  const body = getBody(sim.bodies, bodyId);
  if (body.isStar) throw new Error(`${body.name} has no surface to stand on.`);
  const assembly = assemble(blueprint, sim.catalog);
  const propellant = shouldFillFusionTanks(world, options?.fusionTanksStartFull) ? fullPropellant(assembly) : withoutFusionFuel(assembly);
  const pose = landedPose(body, longitudeRad, standingHeightM(assembly, massProps(assembly, propellant), legs.deployed), world.timeS, contactShape(assembly, massProps(assembly, propellant), legs.deployed));
  return addVessel(
    world,
    blueprint,
    bodyId,
    { kind: 'landed', longitudeRad },
    pose.angleRad,
    pose.angularRateRadS,
    false,
    sim,
    legs,
    options,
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
  options?: SpawnOptions,
): Spawned {
  getBody(sim.bodies, bodyId);
  const motion: Motion = { kind: 'physics', r: state.r, v: state.v };
  return addVessel(world, blueprint, bodyId, motion, angleRad, 0, engineIgnited, sim, LEGS_OUT, options);
}

/** Every chemical tank full and every fusion tank empty (Milestone F). */
export function withoutFusionFuel(assembly: Assembly): Record<string, number> {
  return startingPropellant(fullPropellant(assembly), assembly.allParts, false);
}
