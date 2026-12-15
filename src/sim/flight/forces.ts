import { airAt, machMultiplier, speedOfSoundAt, type MachCurve } from '../bodies/atmosphere';
import type { Body } from '../bodies/system';
import type { EngineDef } from '../data/partSchema';
import { fullMassFlowKgS, thrustAt } from '../vessel/engine';
import { angularAcceleration, type AttitudeControl } from './attitude';
import { fieldAcceleration, type FlightField } from './fieldForces';

/**
 * The quantities RK4 integrates for one vessel: position and velocity
 * relative to the parent body's centre, the direction of the nose and its
 * rate, and the propellant in each pool the engines draw on (see
 * `vessel/feed.ts`). Pools of engines not burning are carried too, unchanged.
 */
export interface FlightVars {
  readonly rx: number;
  readonly ry: number;
  readonly vx: number;
  readonly vy: number;
  readonly angleRad: number;
  readonly angularRateRadS: number;
  readonly pools: readonly number[];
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
  /** The engines burning, each drawing on one pool. Empty when nothing burns. */
  readonly engines: readonly BurningEngine[];
  /**
   * Indices into `engines` of those whose thrust passes to the left and to the
   * right of the centre of mass, each list in order of distance (then height).
   * Twins of a mirrored design sit at the same place in both lists, so their
   * turning effects cancel exactly. Both empty when every engine is on the line.
   */
  readonly leftEngines: readonly number[];
  readonly rightEngines: readonly number[];
  /**
   * Indices of the engines lying on their side that push to the left and to
   * the right of the vessel (Milestone SFS), each list in the same order for
   * twins so a mirrored pair cancels exactly. Absent when no engine pushes
   * across the axis.
   */
  readonly pushLeftEngines?: readonly number[];
  readonly pushRightEngines?: readonly number[];
  readonly control: AttitudeControl;
  /** Drag multiplier by Mach number (Milestone 10); absent: none, and drag is computed exactly as before. */
  readonly transonic?: MachCurve;
  /** RCS blocks firing this step (Milestone 7); left out or empty when none fire. */
  readonly thrusters?: readonly FiringThruster[];
  /**
   * Where the open parachutes pull (2026-12-01), relative to the centre of mass in the vessel's frame (`alongM` toward the nose,
   * `acrossM` to its left), and the turning limits from the tuning. Absent: the chute turns nothing (as before).
   */
  readonly chute?: { readonly alongM: number; readonly acrossM: number; readonly maxNaturalFrequencyRadS: number; readonly dampingRatio: number };
  /** Milestone I: the interstellar medium's push and laser light on a sail. Absent: none (every other vessel, exactly as before). */
  readonly field?: FlightField;
}

/**
 * One RCS block firing. It pushes through the center of mass, along the
 * vessel's axis (`along`, +1 toward the nose) and across it (`across`, +1 to
 * the vessel's left), each −1, 0 or 1; `turn` (0–1) is how hard it fires to
 * help turn the vessel by hand: that adds no force, only flow (the torque is
 * in the attitude control).
 */
export interface FiringThruster {
  /** The block's thrust and specific impulse, as an engine's. */
  readonly def: EngineDef;
  readonly along: number;
  readonly across: number;
  readonly turn: number;
  readonly pool: number;
}

/** The propellant flow of one RCS block (kg/s): its full flow for each direction it pushes, and for turning. */
export const thrusterFlowKgS = (thruster: FiringThruster): number =>
  fullMassFlowKgS(thruster.def) * (Math.abs(thruster.along) + Math.abs(thruster.across) + thruster.turn);

/** One burning engine. */
export interface BurningEngine {
  readonly def: EngineDef;
  /** Throttle times thrust limit, 0–1. */
  readonly output: number;
  /** Index of the pool it draws on. */
  readonly pool: number;
  /**
   * Milestone A, only for an engine that burns antimatter too: the pool of Penning traps it draws on, and the share of its whole
   * mass flow that is antimatter. The rest of the flow comes out of `pool`. Absent for every other engine.
   */
  readonly antimatterPool?: number;
  readonly antimatterShare?: number;
  /** How far its line of thrust passes to the left of the centre of mass (m). */
  readonly offsetM: number;
  /** Its height along the axis, to order engines at equal offsets. */
  readonly centreM: number;
  /** −1 for an engine turned end for end (a docked partner's, Milestone 7b): it pushes toward the tail. Absent otherwise. */
  readonly direction?: -1;
  /**
   * An engine lying on its side (Milestone SFS) pushes across the axis, not along it: +1 toward the vessel's left, −1 toward its right.
   * Absent for every engine that pushes along the axis.
   */
  readonly across?: 1 | -1;
  /** For an engine pushing across the axis: its height above the centre of mass (m), the lever of the turn it makes. */
  readonly leverM?: number;
}

/** The left and right lists for `FlightParams`, from the engines' offsets. */
export function enginesBySide(engines: readonly BurningEngine[]): {
  leftEngines: number[];
  rightEngines: number[];
  pushLeftEngines?: number[];
  pushRightEngines?: number[];
} {
  const order = (a: number, b: number) =>
    Math.abs(engines[a]!.offsetM) - Math.abs(engines[b]!.offsetM) || engines[a]!.centreM - engines[b]!.centreM;
  const indices = engines.map((_, index) => index);
  const along = indices.filter((index) => engines[index]!.across === undefined);
  const base = {
    leftEngines: along.filter((index) => engines[index]!.offsetM > 0).sort(order),
    rightEngines: along.filter((index) => engines[index]!.offsetM < 0).sort(order),
  };
  const across = indices.filter((index) => engines[index]!.across !== undefined);
  if (across.length === 0) return base;
  // Height first, then distance from the axis, the same for both twins of a mirrored pair.
  const byHeight = (a: number, b: number) => engines[a]!.centreM - engines[b]!.centreM || Math.abs(engines[a]!.offsetM) - Math.abs(engines[b]!.offsetM);
  return {
    ...base,
    pushLeftEngines: across.filter((index) => engines[index]!.across === 1).sort(byHeight),
    pushRightEngines: across.filter((index) => engines[index]!.across === -1).sort(byHeight),
  };
}

/** Propellant flow (kg/s) out of each pool, at the engines' current output. */
export function poolFlowsKgS(params: FlightParams, poolCount: number): number[] {
  const flows = new Array<number>(poolCount).fill(0);
  for (const engine of params.engines) {
    if (engine.antimatterPool === undefined) flows[engine.pool] = flows[engine.pool]! + fullMassFlowKgS(engine.def) * engine.output;
    else {
      // A two-pool engine (Milestone A): its flow is split between its fuel and its traps.
      const flowKgS = fullMassFlowKgS(engine.def) * engine.output;
      const share = engine.antimatterShare ?? 0;
      flows[engine.pool] = flows[engine.pool]! + flowKgS * (1 - share);
      flows[engine.antimatterPool] = flows[engine.antimatterPool]! + flowKgS * share;
    }
  }
  if (params.thrusters) for (const thruster of params.thrusters) flows[thruster.pool] = flows[thruster.pool]! + thrusterFlowKgS(thruster);
  return flows;
}

/** Time derivative of the flight variables: the right-hand side of the equations of motion. */
export function flightDerivative(vars: FlightVars, params: FlightParams): FlightVars {
  const { body } = params;
  const radiusM = Math.hypot(vars.rx, vars.ry);
  let poolsKg = 0;
  for (const kg of vars.pools) poolsKg += kg;
  const massKg = params.fixedMassKg + poolsKg;

  // Gravity from the parent body only.
  const gravity = -body.mu / radiusM ** 3;
  let ax = gravity * vars.rx;
  let ay = gravity * vars.ry;

  const air = airAt(body, radiusM - body.radiusM);

  const poolRates = vars.pools.map(() => 0);
  let thrustTorqueNm = 0;
  if (params.engines.length > 0) {
    // Every engine pushes along the vessel's axis; together they push the vessel along it.
    const thrusts = params.engines.map((engine) => thrustAt(engine.def, air.pressurePa, engine.output));
    let thrustN = 0;
    // A turned engine (direction −1) pushes toward the tail.
    params.engines.forEach((engine, index) => {
      if (engine.across !== undefined) return;
      thrustN += engine.direction === -1 ? -thrusts[index]! : thrusts[index]!;
    });
    ax += (thrustN * Math.cos(vars.angleRad)) / massKg;
    ay += (thrustN * Math.sin(vars.angleRad)) / massKg;
    for (const engine of params.engines) {
      if (engine.antimatterPool === undefined) poolRates[engine.pool] = poolRates[engine.pool]! - fullMassFlowKgS(engine.def) * engine.output;
      else {
        // A two-pool engine (Milestone A): the same split as `poolFlowsKgS`.
        const flowKgS = fullMassFlowKgS(engine.def) * engine.output;
        const share = engine.antimatterShare ?? 0;
        poolRates[engine.pool] = poolRates[engine.pool]! - flowKgS * (1 - share);
        poolRates[engine.antimatterPool] = poolRates[engine.antimatterPool]! - flowKgS * share;
      }
    }
    // An engine whose thrust passes beside the centre of mass also turns the vessel: one on the left
    // turns it clockwise (torque −offset × thrust). Each side is summed in the same order, so mirrored
    // engines cancel exactly.
    if (params.leftEngines.length > 0 || params.rightEngines.length > 0) {
      const moment = (side: readonly number[]) =>
        side.reduce((sum, index) => sum + Math.abs(params.engines[index]!.offsetM) * thrusts[index]!, 0);
      thrustTorqueNm = -(moment(params.leftEngines) - moment(params.rightEngines));
    }
    if (params.pushLeftEngines || params.pushRightEngines) {
      // Engines lying on their side push across the axis, and turn the vessel by their height above the centre of mass:
      // torque = lever × across force. Each side is summed in the same order, so a mirrored pair cancels exactly.
      const left = params.pushLeftEngines ?? [];
      const right = params.pushRightEngines ?? [];
      const force = (side: readonly number[]) => side.reduce((sum, index) => sum + thrusts[index]!, 0);
      const lever = (side: readonly number[]) => side.reduce((sum, index) => sum + params.engines[index]!.leverM! * thrusts[index]!, 0);
      const acrossN = force(left) - force(right);
      const cos = Math.cos(vars.angleRad);
      const sin = Math.sin(vars.angleRad);
      ax += (-acrossN * sin) / massKg;
      ay += (acrossN * cos) / massKg;
      thrustTorqueNm += lever(left) - lever(right);
    }
  }

  if (params.thrusters && params.thrusters.length > 0) {
    // RCS pushes through the center of mass: along the nose and across it, never turning the vessel.
    const cos = Math.cos(vars.angleRad);
    const sin = Math.sin(vars.angleRad);
    for (const thruster of params.thrusters) {
      const thrustN = thrustAt(thruster.def, air.pressurePa, 1);
      ax += (thrustN * (thruster.along * cos - thruster.across * sin)) / massKg;
      ay += (thrustN * (thruster.along * sin + thruster.across * cos)) / massKg;
      poolRates[thruster.pool] = poolRates[thruster.pool]! - thrusterFlowKgS(thruster);
    }
  }

  if (params.field) {
    const push = fieldAcceleration(vars.rx, vars.ry, vars.vx, vars.vy, vars.angleRad, massKg, params.field);
    ax += push.x;
    ay += push.y;
  }

  let chuteAccelRadS2 = 0;
  if (air.densityKgM3 > 0) {
    // The air turns with the body, so drag uses velocity relative to ω × r.
    const relX = vars.vx + body.rotationRateRadS * vars.ry;
    const relY = vars.vy - body.rotationRateRadS * vars.rx;
    const speed = Math.hypot(relX, relY);
    if (speed > 0) {
      // How squarely the nose faces the oncoming air decides how much drag there is.
      const cosAttack = (relX * Math.cos(vars.angleRad) + relY * Math.sin(vars.angleRad)) / speed;
      let areaM2 = dragAreaAt(params.drag, cosAttack);
      if (params.transonic) {
        // The rise applies to the vessel's own drag, not to an open parachute.
        const sound = speedOfSoundAt(body, radiusM - body.radiusM);
        if (sound !== null) areaM2 = params.drag.fixedM2 + (areaM2 - params.drag.fixedM2) * machMultiplier(params.transonic, speed / sound);
      }
      const factor = (-0.5 * air.densityKgM3 * speed * areaM2) / massKg;
      // Drag only: the force is straight against the motion through the air. There is no lift.
      ax += factor * relX;
      ay += factor * relY;
      const chute = params.chute;
      if (chute && params.drag.fixedM2 > 0) {
        // The chute pulls at its attachment, straight back along the airflow: it turns the vessel until the chute trails
        // behind the centre of mass (a pendulum), with torque lever × drag × sin(angle off). The air damps the swing.
        const cos = Math.cos(vars.angleRad);
        const sin = Math.sin(vars.angleRad);
        const leverX = chute.alongM * cos - chute.acrossM * sin;
        const leverY = chute.alongM * sin + chute.acrossM * cos;
        const leverM = Math.hypot(leverX, leverY);
        if (leverM > 1e-6) {
          const pullN = 0.5 * air.densityKgM3 * speed * speed * params.drag.fixedM2;
          // sin of the angle from the lever to the trailing direction (−air velocity).
          const sinOff = (leverX * -relY - leverY * -relX) / (leverM * speed);
          const stiffness = Math.min((leverM * pullN) / params.inertiaKgM2, chute.maxNaturalFrequencyRadS ** 2);
          chuteAccelRadS2 = stiffness * sinOff - 2 * chute.dampingRatio * Math.sqrt(stiffness) * vars.angularRateRadS;
        }
      }
    }
  }

  return {
    rx: vars.vx,
    ry: vars.vy,
    vx: ax,
    vy: ay,
    angleRad: vars.angularRateRadS,
    angularRateRadS: ((): number => {
      const base =
        thrustTorqueNm === 0
          ? angularAcceleration(params.control, vars.angleRad, vars.angularRateRadS, params.inertiaKgM2)
          : angularAcceleration(params.control, vars.angleRad, vars.angularRateRadS, params.inertiaKgM2) + thrustTorqueNm / params.inertiaKgM2;
      // Only a vessel with an open chute gets the term, so every other one is computed exactly as before.
      return params.chute ? base + chuteAccelRadS2 : base;
    })(),
    pools: poolRates,
  };
}
