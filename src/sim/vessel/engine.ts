import { G0_MS2, STANDARD_PRESSURE_PA } from '../constants';
import type { EngineDef } from '../data/partSchema';
import { clamp } from '../math/angles';

/** Propellant flow at full throttle and full thrust limit (kg/s). It does not depend on pressure. */
export const fullMassFlowKgS = (engine: EngineDef): number =>
  engine.thrustVacN / (engine.ispVacS * G0_MS2);

/** Specific impulse at ambient pressure: vacuum Isp in space, falling linearly to the sea-level Isp at one standard atmosphere. */
export const ispAt = (engine: EngineDef, pressurePa: number): number =>
  engine.ispVacS + (engine.ispSlS - engine.ispVacS) * clamp(pressurePa / STANDARD_PRESSURE_PA, 0, 1);

/**
 * Thrust at ambient pressure for a given `output`, the product of throttle
 * and thrust limit (0–1). Mass flow scales with output; Isp sets how much
 * thrust each kilogram gives.
 */
export const thrustAt = (engine: EngineDef, pressurePa: number, output: number): number =>
  output * fullMassFlowKgS(engine) * G0_MS2 * ispAt(engine, pressurePa);
