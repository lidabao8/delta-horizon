import { airAt } from '../bodies/atmosphere';
import { longitudeAt, rotatingFrameVelocity } from '../bodies/rotation';
import { getBody, type Body } from '../bodies/system';
import { limitedTorqueNm, sasRestAngle } from '../flight/attitude';
import { assessTouchdown, landedPose, liftsOff, lowestCornerAltitude } from '../flight/contact';
import type { DragAreas, FlightParams, FlightVars } from '../flight/forces';
import { integrateStep } from '../flight/integrator';
import { parachuteDragAreaM2, parachuteWait, safeParachuteSpeedMS, type ParachuteState, type ParachuteWait } from '../flight/parachute';
import { attitudeControl, type SasMode, type VelocityReference } from '../flight/sas';
import type { Tuning } from '../data/tuningSchema';
import type { Vec2 } from '../math/vec2';
import { assemble, type Assembly, type PropellantState, type StackPart } from '../vessel/assemble';
import { dragProfile } from '../vessel/drag';
import { fullMassFlowKgS, thrustAt } from '../vessel/engine';
import { NODE_DONE_BELOW_MS } from '../orbit/maneuver';
import { contactShape, massProps, standingHeightM, type MassProps } from '../vessel/massProps';
import { activeEngine, feedingTanks } from '../vessel/staging';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { nodeInfo, nodeVector } from './maneuverInfo';
import type { VesselState } from './state';

/** Thrust within this long of the suggested start time begins the node's burn. */
const NODE_BURN_WINDOW_S = 60;

export interface VesselAdvance {
  /** The vessel after the step, or null if it was destroyed. */
  readonly vessel: VesselState | null;
  readonly events: readonly SimEvent[];
}

/** What a vessel's engine is doing right now, worked out from its parts and state. */
export interface EngineStatus {
  /** The engine at the bottom of the stack, or null if the lowest part is not an engine. */
  readonly engine: StackPart | null;
  readonly tanks: readonly StackPart[];
  /** Propellant the engine can draw on (kg). */
  readonly feedPropellantKg: number;
  /** Throttle times thrust limit while burning, otherwise 0. */
  readonly output: number;
  readonly burning: boolean;
}

/**
 * Whether an engine has been lit: its stage has fired. Debris never burns,
 * even with propellant left.
 */
export const engineLit = (vessel: VesselState, engine: StackPart): boolean => {
  if (vessel.isDebris) return false;
  const stage = vessel.blueprint.parts.find((part) => part.id === engine.instanceId)?.stage;
  return stage !== undefined && stage < vessel.nextStage;
};

export function engineStatus(vessel: VesselState, assembly: Assembly): EngineStatus {
  const engine = activeEngine(assembly);
  const tanks = engine ? feedingTanks(assembly) : [];
  const feedPropellantKg = tanks.reduce((sum, tank) => sum + (vessel.propellant[tank.instanceId] ?? 0), 0);
  const burning = engine !== null && engineLit(vessel, engine) && vessel.throttle > 0 && feedPropellantKg > 0;
  return {
    engine,
    tanks,
    feedPropellantKg,
    output: burning ? vessel.throttle * engine.thrustLimit : 0,
    burning,
  };
}

/** Reaction-wheel torque a vessel has available (N·m). Debris has none. */
export const availableTorqueNm = (assembly: Assembly): number =>
  assembly.allParts.reduce((sum, part) => sum + (part.def.command?.torqueNm ?? 0), 0);

/** The torque steering and SAS can use: the raw torque, limited to the tuned range of angular acceleration. */
export const controlTorqueNm = (assembly: Assembly, inertiaKgM2: number, tuning: Tuning): number =>
  limitedTorqueNm(availableTorqueNm(assembly), inertiaKgM2, tuning.turnAcceleration.minRadS2, tuning.turnAcceleration.maxRadS2);

/** The velocity a vessel's prograde marker follows, in the reference it is using. */
export function referenceVelocity(body: Body, r: Vec2, v: Vec2, reference: VelocityReference): Vec2 {
  if (reference === 'orbit') return v;
  const ground = rotatingFrameVelocity(body, r);
  return { x: v.x - ground.x, y: v.y - ground.y };
}

/** A vessel's drag areas right now: its shape from each direction, plus its parachute as far as it has opened. */
export function vesselDragAreas(
  assembly: Assembly,
  sideDragCoefficient: number,
  parachute: ParachuteState,
  timeS: number,
  parachuteOpeningTimeS: number,
): DragAreas {
  const profile = dragProfile(assembly);
  return {
    noseFirstM2: profile.noseFirstM2,
    tailFirstM2: profile.tailFirstM2,
    sideM2: sideDragCoefficient * profile.sideAreaM2,
    fixedM2: parachuteDragAreaM2(assembly, parachute, timeS, parachuteOpeningTimeS),
  };
}

/** The direction of the vessel's planned burn, or null without a node. */
function burnDirection(vessel: VesselState, timeS: number, sim: SimContext): number | null {
  if (!vessel.node || vessel.sasMode !== 'maneuver') return null;
  const dv = nodeVector(vessel, vessel.node, timeS, sim);
  return Math.hypot(dv.x, dv.y) > 0 ? Math.atan2(dv.y, dv.x) : null;
}

/** Every feeding tank drains by the same fraction. */
function drainTanks(propellant: PropellantState, status: EngineStatus, remainingKg: number): PropellantState {
  if (status.feedPropellantKg <= 0) return propellant;
  const fraction = Math.max(remainingKg, 0) / status.feedPropellantKg;
  const drained: Record<string, number> = { ...propellant };
  for (const tank of status.tanks) drained[tank.instanceId] = (propellant[tank.instanceId] ?? 0) * fraction;
  return drained;
}

/** Advances one vessel by `dtS`, starting at world time `timeS`. */
export function advanceVessel(vessel: VesselState, timeS: number, dtS: number, sim: SimContext): VesselAdvance {
  const assembly = assemble(vessel.blueprint, sim.catalog);
  const status = engineStatus(vessel, assembly);
  // A vessel on rails needs no stepping: its position is a function of time.
  if (vessel.motion.kind === 'rails') return { vessel, events: [] };
  return vessel.motion.kind === 'landed'
    ? advanceLanded(vessel, vessel.motion.longitudeRad, assembly, status, timeS, dtS, sim)
    : advanceFlying(vessel, vessel.motion.r, vessel.motion.v, assembly, status, timeS, dtS, sim, true);
}

function advanceFlying(
  vessel: VesselState,
  r0: Vec2,
  v0: Vec2,
  assembly: Assembly,
  status: EngineStatus,
  timeS: number,
  dtS: number,
  sim: SimContext,
  checkContact: boolean,
): VesselAdvance {
  const body = getBody(sim.bodies, vessel.bodyId);
  const tuning = sim.catalog.tuning;
  const props = massProps(assembly, vessel.propellant);
  const events: SimEvent[] = [];

  let parachute: ParachuteState = vessel.parachute;
  let sasMode: SasMode = vessel.sasMode;
  let startReference: VelocityReference = vessel.velocityReference;
  const startAltitudeM = Math.hypot(r0.x, r0.y) - body.radiusM;

  // An armed parachute opens by itself once low, descending and slow enough.
  // SAS then hangs the vessel tail-down under it, so it lands upright.
  if (parachute.status === 'armed' && armedParachuteWait(vessel, r0, v0, assembly, props, sim) === null) {
    parachute = { status: 'deployed', deployedAtS: timeS };
    sasMode = 'retrograde';
    startReference = 'surface';
    events.push({ type: 'parachuteDeployed', timeS, vesselId: vessel.id });
  }

  // A parachute moving through air faster than it can bear is torn away.
  if (parachute.status === 'deployed' && airAt(body, startAltitudeM).densityKgM3 > 0) {
    const air = referenceVelocity(body, r0, v0, 'surface');
    const airspeedMS = Math.hypot(air.x, air.y);
    const safeSpeedMS = safeParachuteSpeedMS(assembly);
    if (airspeedMS > safeSpeedMS) {
      parachute = { status: 'destroyed' };
      events.push({ type: 'parachuteDestroyed', timeS, vesselId: vessel.id, airspeedMS, safeSpeedMS });
    }
  }

  const torqueNm = controlTorqueNm(assembly, props.inertiaKgM2, tuning);
  const params: FlightParams = {
    body,
    fixedMassKg: props.massKg - status.feedPropellantKg,
    inertiaKgM2: props.inertiaKgM2,
    drag: vesselDragAreas(assembly, tuning.sideDragCoefficient, parachute, timeS, tuning.parachuteOpeningTimeS),
    engine: status.burning ? status.engine!.def.engine! : null,
    engineOutput: status.output,
    control: attitudeControl(vessel.steer, torqueNm, tuning.sasNaturalFrequencyRadS, {
      mode: sasMode,
      holdAngleRad: vessel.sasHoldAngleRad,
      velocity: referenceVelocity(body, r0, v0, startReference),
      angleRad: vessel.angleRad,
      burnDirectionRad: burnDirection(vessel, timeS, sim),
    }),
  };
  const vars: FlightVars = {
    rx: r0.x,
    ry: r0.y,
    vx: v0.x,
    vy: v0.y,
    angleRad: vessel.angleRad,
    angularRateRadS: vessel.angularRateRadS,
    feedPropellantKg: status.feedPropellantKg,
  };

  const outcome = integrateStep(vars, params, dtS);
  const next = outcome.vars;
  if (status.burning && outcome.burnoutAfterS !== null) {
    events.push({
      type: 'engineBurnout',
      timeS: timeS + outcome.burnoutAfterS,
      vesselId: vessel.id,
      engineId: status.engine!.instanceId,
    });
  }

  const r = { x: next.rx, y: next.ry };
  const v = { x: next.vx, y: next.vy };
  const propellant = status.burning
    ? drainTanks(vessel.propellant, status, next.feedPropellantKg)
    : vessel.propellant;
  const endTimeS = timeS + dtS;

  if (checkContact && lowestCornerAltitude(body, r, next.angleRad, contactShape(assembly, props)) <= 0) {
    const limits = tuning.touchdown;
    const touchdown = assessTouchdown(body, r, v, next.angleRad, {
      maxVerticalSpeedMS: assembly.core.at(-1)!.def.crashToleranceMS,
      maxHorizontalSpeedMS: limits.maxHorizontalSpeedMS,
      maxTiltRad: limits.maxTiltRad,
    });
    const longitudeRad = longitudeAt(body, r, endTimeS);

    if (!touchdown.safe) {
      const cause =
        touchdown.tiltRad > limits.maxTiltRad
          ? 'tilt'
          : touchdown.horizontalSpeedMS > limits.maxHorizontalSpeedMS
            ? 'horizontal speed'
            : 'vertical speed';
      events.push({
        type: 'destroyed',
        timeS: endTimeS,
        vesselId: vessel.id,
        vesselName: vessel.name,
        isDebris: vessel.isDebris,
        bodyId: body.id,
        longitudeRad,
        cause,
        descentSpeedMS: touchdown.descentSpeedMS,
        horizontalSpeedMS: touchdown.horizontalSpeedMS,
        tiltRad: touchdown.tiltRad,
      });
      return { vessel: null, events };
    }

    // Safe: it settles upright on the spot and turns with the ground.
    const pose = landedPose(body, longitudeRad, standingHeightM(assembly, massProps(assembly, propellant)), endTimeS);
    events.push({
      type: 'landed',
      timeS: endTimeS,
      vesselId: vessel.id,
      bodyId: body.id,
      descentSpeedMS: touchdown.descentSpeedMS,
      horizontalSpeedMS: touchdown.horizontalSpeedMS,
    });
    return {
      vessel: {
        ...vessel,
        motion: { kind: 'landed', longitudeRad },
        angleRad: pose.angleRad,
        angularRateRadS: pose.angularRateRadS,
        sasHoldAngleRad: pose.angleRad,
        // Standing on the ground, SAS holds the vessel upright rather than following a velocity it no
        // longer has, so a later lift-off does not tip it over (as after a parachute landing).
        sasMode: sasMode === 'off' ? 'off' : 'hold',
        velocityReference: startReference,
        propellant,
        parachute,
        node: null,
      },
      events,
    };
  }

  // Passing the switch altitude changes which velocity prograde follows.
  const switchAltitudeM = tuning.velocityReferenceSwitchAltitudeM;
  const endAltitudeM = Math.hypot(r.x, r.y) - body.radiusM;
  let velocityReference = startReference;
  if (startAltitudeM < switchAltitudeM && endAltitudeM >= switchAltitudeM) velocityReference = 'orbit';
  if (startAltitudeM >= switchAltitudeM && endAltitudeM < switchAltitudeM) velocityReference = 'surface';

  // A burn in progress eats into the maneuver node.
  let node = vessel.node;
  if (node && status.burning) {
    if (!node.remaining) {
      // From a minute before the suggested start, any thrust counts as the burn, and its direction is fixed.
      const info = nodeInfo(vessel, timeS, sim);
      if (info && (info.startInS ?? info.timeToNodeS) <= NODE_BURN_WINDOW_S) node = { ...node, remaining: info.deltaV };
    }
    if (node.remaining) {
      const thrustN = thrustAt(status.engine!.def.engine!, airAt(body, startAltitudeM).pressurePa, status.output);
      const burnedS = outcome.burnoutAfterS ?? dtS;
      const gainMS = (thrustN / props.massKg) * burnedS;
      const remaining = {
        x: node.remaining.x - Math.cos(vessel.angleRad) * gainMS,
        y: node.remaining.y - Math.sin(vessel.angleRad) * gainMS,
      };
      if (Math.hypot(remaining.x, remaining.y) < NODE_DONE_BELOW_MS) {
        node = null;
        events.push({ type: 'nodeCompleted', timeS: endTimeS, vesselId: vessel.id });
      } else {
        node = { ...node, remaining };
      }
    }
  }

  return {
    vessel: {
      ...vessel,
      node,
      motion: { kind: 'physics', r, v },
      angleRad: next.angleRad,
      angularRateRadS: next.angularRateRadS,
      // While the player steers, hold mode aims for where the turn will stop.
      sasHoldAngleRad:
        vessel.steer !== 0 && torqueNm > 0
          ? sasRestAngle(
              next.angleRad,
              next.angularRateRadS,
              tuning.sasNaturalFrequencyRadS,
              torqueNm / props.inertiaKgM2,
            )
          : vessel.sasHoldAngleRad,
      sasMode,
      velocityReference,
      propellant,
      parachute,
    },
    events,
  };
}

/**
 * Why a vessel's armed parachute is still waiting, or null if it opens now.
 * The flight readouts show the same answer, so the HUD always agrees with the sim.
 */
export function armedParachuteWait(
  vessel: VesselState,
  r: Vec2,
  v: Vec2,
  assembly: Assembly,
  props: MassProps,
  sim: SimContext,
): ParachuteWait | null {
  const body = getBody(sim.bodies, vessel.bodyId);
  const radiusM = Math.hypot(r.x, r.y);
  const air = referenceVelocity(body, r, v, 'surface');
  return parachuteWait({
    densityKgM3: airAt(body, radiusM - body.radiusM).densityKgM3,
    heightM: lowestCornerAltitude(body, r, vessel.angleRad, contactShape(assembly, props)),
    airspeedMS: Math.hypot(air.x, air.y),
    verticalSpeedMS: (air.x * r.x + air.y * r.y) / radiusM,
    safeSpeedMS: safeParachuteSpeedMS(assembly),
    openBelowM: sim.catalog.tuning.parachuteOpenBelowM,
  });
}

function advanceLanded(
  vessel: VesselState,
  longitudeRad: number,
  assembly: Assembly,
  status: EngineStatus,
  timeS: number,
  dtS: number,
  sim: SimContext,
): VesselAdvance {
  const body = getBody(sim.bodies, vessel.bodyId);
  const props = massProps(assembly, vessel.propellant);
  const pose = landedPose(body, longitudeRad, standingHeightM(assembly, props), timeS);

  if (status.burning) {
    const thrustN = thrustAt(status.engine!.def.engine!, airAt(body, 0).pressurePa, status.output);
    if (liftsOff(thrustN, props.massKg, body, pose.r)) {
      // Released: it starts with the ground's velocity and flies this step.
      const released: VesselState = {
        ...vessel,
        angleRad: pose.angleRad,
        angularRateRadS: pose.angularRateRadS,
        sasHoldAngleRad: pose.angleRad,
        launchedAtS: vessel.launchedAtS ?? timeS,
      };
      // No contact check on this step: it is leaving the ground, not arriving.
      const flown = advanceFlying(released, pose.r, pose.v, assembly, status, timeS, dtS, sim, false);
      return {
        vessel: flown.vessel,
        events: [{ type: 'liftoff', timeS, vesselId: vessel.id, bodyId: body.id }, ...flown.events],
      };
    }
  }

  // Held down. A static fire still drains the tanks.
  const events: SimEvent[] = [];
  let propellant = vessel.propellant;
  if (status.burning) {
    const flowKgS = fullMassFlowKgS(status.engine!.def.engine!) * status.output;
    const remainingKg = status.feedPropellantKg - flowKgS * dtS;
    propellant = drainTanks(vessel.propellant, status, remainingKg);
    if (remainingKg <= 0) {
      events.push({
        type: 'engineBurnout',
        timeS: timeS + status.feedPropellantKg / flowKgS,
        vesselId: vessel.id,
        engineId: status.engine!.instanceId,
      });
    }
  }

  const after = landedPose(body, longitudeRad, standingHeightM(assembly, massProps(assembly, propellant)), timeS + dtS);
  return {
    vessel: {
      ...vessel,
      propellant,
      angleRad: after.angleRad,
      angularRateRadS: after.angularRateRadS,
      sasHoldAngleRad: after.angleRad,
    },
    events,
  };
}
