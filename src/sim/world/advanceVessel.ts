import { airAt } from '../bodies/atmosphere';
import { getBody } from '../bodies/system';
import { steeringControl } from '../flight/attitude';
import { longitudeAt } from '../bodies/rotation';
import { assessTouchdown, landedPose, liftsOff, lowestCornerAltitude } from '../flight/contact';
import type { FlightParams, FlightVars } from '../flight/forces';
import { integrateStep } from '../flight/integrator';
import { assemble, type Assembly, type PropellantState, type StackPart } from '../vessel/assemble';
import { fullMassFlowKgS, thrustAt } from '../vessel/engine';
import { boundsAbout, massProps } from '../vessel/massProps';
import { activeEngine, feedingTanks } from '../vessel/staging';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import type { VesselState } from './state';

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

export function engineStatus(vessel: VesselState, assembly: Assembly): EngineStatus {
  const engine = activeEngine(assembly);
  const tanks = engine ? feedingTanks(assembly) : [];
  const feedPropellantKg = tanks.reduce((sum, tank) => sum + (vessel.propellant[tank.instanceId] ?? 0), 0);
  const burning = engine !== null && vessel.engineIgnited && vessel.throttle > 0 && feedPropellantKg > 0;
  return {
    engine,
    tanks,
    feedPropellantKg,
    output: burning ? vessel.throttle * engine.thrustLimit : 0,
    burning,
  };
}

/** Reaction-wheel torque a vessel has available (N·m). Debris has none. */
const availableTorqueNm = (assembly: Assembly): number =>
  assembly.parts.reduce((sum, part) => sum + (part.def.command?.torqueNm ?? 0), 0);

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
  return vessel.motion.kind === 'landed'
    ? advanceLanded(vessel, vessel.motion.longitudeRad, assembly, status, timeS, dtS, sim)
    : advanceFlying(vessel, vessel.motion, assembly, status, timeS, dtS, sim, true);
}

function advanceFlying(
  vessel: VesselState,
  motion: Extract<VesselState['motion'], { kind: 'physics' }>,
  assembly: Assembly,
  status: EngineStatus,
  timeS: number,
  dtS: number,
  sim: SimContext,
  checkContact: boolean,
): VesselAdvance {
  const body = getBody(sim.bodies, vessel.bodyId);
  const props = massProps(assembly, vessel.propellant);

  const params: FlightParams = {
    body,
    fixedMassKg: props.massKg - status.feedPropellantKg,
    inertiaKgM2: props.inertiaKgM2,
    dragAreaM2: sim.catalog.tuning.dragCoefficient * Math.PI * (assembly.maxDiameterM / 2) ** 2,
    engine: status.burning ? status.engine!.def.engine! : null,
    engineOutput: status.output,
    control: steeringControl(vessel.steer, availableTorqueNm(assembly)),
  };
  const vars: FlightVars = {
    rx: motion.r.x,
    ry: motion.r.y,
    vx: motion.v.x,
    vy: motion.v.y,
    angleRad: vessel.angleRad,
    angularRateRadS: vessel.angularRateRadS,
    feedPropellantKg: status.feedPropellantKg,
  };

  const outcome = integrateStep(vars, params, dtS);
  const next = outcome.vars;
  const events: SimEvent[] = [];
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

  if (checkContact && lowestCornerAltitude(body, r, next.angleRad, boundsAbout(assembly, props.comM)) <= 0) {
    const tuning = sim.catalog.tuning.touchdown;
    const touchdown = assessTouchdown(body, r, v, next.angleRad, {
      maxVerticalSpeedMS: assembly.parts.at(-1)!.def.crashToleranceMS,
      maxHorizontalSpeedMS: tuning.maxHorizontalSpeedMS,
      maxTiltRad: tuning.maxTiltRad,
    });
    const longitudeRad = longitudeAt(body, r, endTimeS);

    if (!touchdown.safe) {
      const cause =
        touchdown.tiltRad > tuning.maxTiltRad
          ? 'tilt'
          : touchdown.horizontalSpeedMS > tuning.maxHorizontalSpeedMS
            ? 'horizontal speed'
            : 'vertical speed';
      events.push({
        type: 'destroyed',
        timeS: endTimeS,
        vesselId: vessel.id,
        vesselName: vessel.name,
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
    const pose = landedPose(body, longitudeRad, massProps(assembly, propellant).comM, endTimeS);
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
        propellant,
      },
      events,
    };
  }

  return {
    vessel: {
      ...vessel,
      motion: { kind: 'physics', r, v },
      angleRad: next.angleRad,
      angularRateRadS: next.angularRateRadS,
      propellant,
    },
    events,
  };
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
  const pose = landedPose(body, longitudeRad, props.comM, timeS);

  if (status.burning) {
    const thrustN = thrustAt(status.engine!.def.engine!, airAt(body, 0).pressurePa, status.output);
    if (liftsOff(thrustN, props.massKg, body, pose.r)) {
      // Released: it starts with the ground's velocity and flies this step.
      const released: VesselState = {
        ...vessel,
        angleRad: pose.angleRad,
        angularRateRadS: pose.angularRateRadS,
        launchedAtS: vessel.launchedAtS ?? timeS,
      };
      // No contact check on this step: it is leaving the ground, not arriving.
      const flown = advanceFlying(
        released,
        { kind: 'physics', r: pose.r, v: pose.v },
        assembly,
        status,
        timeS,
        dtS,
        sim,
        false,
      );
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

  const after = landedPose(body, longitudeRad, massProps(assembly, propellant).comM, timeS + dtS);
  return {
    vessel: { ...vessel, propellant, angleRad: after.angleRad, angularRateRadS: after.angularRateRadS },
    events,
  };
}
