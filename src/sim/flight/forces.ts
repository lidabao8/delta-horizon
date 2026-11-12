import { airAt } from '../bodies/atmosphere';
import type { Body } from '../bodies/system';
import type { EngineDef } from '../data/partSchema';
import { fullMassFlowKgS, thrustAt } from '../vessel/engine';
import { angularAcceleration, type AttitudeControl } from './attitude';

/**
 * The quantities RK4 integrates for one vessel: position and velocity
 * relative to the parent body's centre, the direction of the nose and its
 * rate, and the propellant the running engine can draw on.
 */
export interface FlightVars {
  readonly rx: number;
  readonly ry: number;
  readonly vx: number;
  readonly vy: number;
  readonly angleRad: number;
  readonly angularRateRadS: number;
  readonly feedPropellantKg: number;
}

/**
 * A vessel's drag areas (Cd·A, in m²) for air arriving from each direction,
 * plus drag that does not depend on attitude (an open parachute).
 */
export interface DragAreas {
  readonly noseFirstM2: number;
  readonly tailFirstM2: number;
  readonly sideM2: number;
  readonly fixedM2: number;
}

/** The same drag area whichever way the vessel points. */
export const uniformDrag = (areaM2: number): DragAreas => ({
  noseFirstM2: areaM2,
  tailFirstM2: areaM2,
  sideM2: areaM2,
  fixedM2: 0,
});

/**
 * Drag area for air meeting the vessel at an angle. `cosAttack` is the
 * cosine of the angle between the nose and the direction of travel through
 * the air: 1 nose-first, −1 tail-first, 0 side-on. The end-on and side-on
 * areas blend with cos² and sin², so the result changes smoothly as the
 * vessel turns.
 */
export function dragAreaAt(drag: DragAreas, cosAttack: number): number {
  const along = cosAttack * cosAttack;
  const endOn = cosAttack >= 0 ? drag.noseFirstM2 : drag.tailFirstM2;
  return drag.fixedM2 + endOn * along + drag.sideM2 * (1 - along);
}

/** Everything about a vessel that is held fixed while one step is integrated. */
export interface FlightParams {
  readonly body: Body;
  /** All mass except the propellant the engine is drawing on. */
  readonly fixedMassKg: number;
  readonly inertiaKgM2: number;
  readonly drag: DragAreas;
  /** The running engine, or null when nothing is burning. */
  readonly engine: EngineDef | null;
  /** Throttle times thrust limit, 0–1. */
  readonly engineOutput: number;
  readonly control: AttitudeControl;
}

/** Propellant flow (kg/s) of the running engine at its current output. */
export const propellantFlowKgS = (params: FlightParams): number =>
  params.engine ? fullMassFlowKgS(params.engine) * params.engineOutput : 0;

/** Time derivative of the flight variables: the right-hand side of the equations of motion. */
export function flightDerivative(vars: FlightVars, params: FlightParams): FlightVars {
  const { body } = params;
  const radiusM = Math.hypot(vars.rx, vars.ry);
  const massKg = params.fixedMassKg + vars.feedPropellantKg;

  // Gravity from the parent body only.
  const gravity = -body.mu / radiusM ** 3;
  let ax = gravity * vars.rx;
  let ay = gravity * vars.ry;

  const air = airAt(body, radiusM - body.radiusM);

  let propellantRate = 0;
  if (params.engine) {
    // Thrust acts along the vessel's axis, through the centre of mass.
    const thrustN = thrustAt(params.engine, air.pressurePa, params.engineOutput);
    ax += (thrustN * Math.cos(vars.angleRad)) / massKg;
    ay += (thrustN * Math.sin(vars.angleRad)) / massKg;
    propellantRate = -propellantFlowKgS(params);
  }

  if (air.densityKgM3 > 0) {
    // The air turns with the body, so drag uses velocity relative to ω × r.
    const relX = vars.vx + body.rotationRateRadS * vars.ry;
    const relY = vars.vy - body.rotationRateRadS * vars.rx;
    const speed = Math.hypot(relX, relY);
    if (speed > 0) {
      // How squarely the nose faces the oncoming air decides how much drag there is.
      const cosAttack = (relX * Math.cos(vars.angleRad) + relY * Math.sin(vars.angleRad)) / speed;
      const factor = (-0.5 * air.densityKgM3 * speed * dragAreaAt(params.drag, cosAttack)) / massKg;
      // Drag only: the force is straight against the motion through the air. There is no lift.
      ax += factor * relX;
      ay += factor * relY;
    }
  }

  return {
    rx: vars.vx,
    ry: vars.vy,
    vx: ax,
    vy: ay,
    angleRad: vars.angularRateRadS,
    angularRateRadS: angularAcceleration(params.control, vars.angleRad, vars.angularRateRadS, params.inertiaKgM2),
    feedPropellantKg: propellantRate,
  };
}
