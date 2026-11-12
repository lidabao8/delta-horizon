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

/** Everything about a vessel that is held fixed while one step is integrated. */
export interface FlightParams {
  readonly body: Body;
  /** All mass except the propellant the engine is drawing on. */
  readonly fixedMassKg: number;
  readonly inertiaKgM2: number;
  /** Drag coefficient times reference area (m²). */
  readonly dragAreaM2: number;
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

  if (air.densityKgM3 > 0 && params.dragAreaM2 > 0) {
    // The air turns with the body, so drag uses velocity relative to ω × r.
    const relX = vars.vx + body.rotationRateRadS * vars.ry;
    const relY = vars.vy - body.rotationRateRadS * vars.rx;
    const speed = Math.hypot(relX, relY);
    const factor = (-0.5 * air.densityKgM3 * speed * params.dragAreaM2) / massKg;
    ax += factor * relX;
    ay += factor * relY;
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
