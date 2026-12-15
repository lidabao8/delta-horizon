import type { Body } from '../bodies/system';
import type { Tuning } from '../data/tuningSchema';
import { fieldAcceleration, type FlightField, type LaserBeam } from '../flight/fieldForces';
import { massProps } from '../vessel/massProps';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { STANDARD_G_MS2 } from '../math/interstellar';
import type { Assembly } from '../vessel/assemble';
import { vesselAssembly } from '../vessel/merged';
import { getBody } from '../bodies/system';
import type { SimContext } from './context';
import type { VesselState } from './state';

/**
 * Milestone I: which of a vessel's field parts are working, and the `FlightParams.field` they give (`docs/milestone-i.md`,
 * section 1.2). A ramjet or magnetic sail works when it is switched on (A's machines) and the vessel is between the stars; a light
 * sail works when laser light is on it (`laserLit`, set each tick by the world).
 */

/** The scoop and brake areas (m²) of a vessel's switched-on ramjets and magnetic sails. */
export function fieldAreas(vessel: Pick<VesselState, 'machines'>, assembly: Assembly): { ramjetAreaM2: number; magSailAreaM2: number } {
  let ramjetAreaM2 = 0;
  let magSailAreaM2 = 0;
  const machines = vessel.machines;
  if (!machines) return { ramjetAreaM2, magSailAreaM2 };
  for (const part of assembly.allParts) {
    if (machines[part.instanceId] !== true) continue;
    if (part.def.ramjet) ramjetAreaM2 += Math.PI * part.def.ramjet.scoopRadiusM ** 2;
    if (part.def.magSail) magSailAreaM2 += Math.PI * part.def.magSail.fieldRadiusM ** 2;
  }
  return { ramjetAreaM2, magSailAreaM2 };
}

/** Whether a vessel carries a light sail. */
export const carriesSail = (assembly: Assembly): boolean => assembly.allParts.some((part) => part.def.lightSail === true);

/**
 * The field for one step, or undefined when nothing of it applies (so the step is exactly today's). `beams` are the laser beams on
 * the vessel, in its parent body's frame; they count only on a vessel with a light sail.
 */
export function flightField(vessel: VesselState, assembly: Assembly, body: Body, tuning: Tuning, beams: readonly LaserBeam[] = []): FlightField | undefined {
  const medium = tuning.interstellar;
  if (!medium) return undefined;
  const areas = body.isSpace ? fieldAreas(vessel, assembly) : { ramjetAreaM2: 0, magSailAreaM2: 0 };
  const lit = beams.length > 0 && carriesSail(assembly) ? beams : [];
  if (areas.ramjetAreaM2 === 0 && areas.magSailAreaM2 === 0 && lit.length === 0) return undefined;
  return {
    densityKgM3: body.isSpace ? medium.mediumDensityKgM3 : 0,
    ramjetAreaM2: areas.ramjetAreaM2,
    ramjetMinSpeedMS: medium.ramjetMinSpeedFraction * SPEED_OF_LIGHT_MS,
    fusionShare: medium.ramjetFusionShare,
    pushShare: medium.ramjetPushShare,
    magSailAreaM2: areas.magSailAreaM2,
    maxBrakeMS2: medium.magSailMaxBrakeG * STANDARD_G_MS2,
    beams: lit,
  };
}

/**
 * Whether the medium or the light is pushing a vessel now: a switched-on ramjet or magnetic sail between the stars, or light on a
 * sail. Such a vessel is "thrusting": it stays in physics, and burn warp may carry it.
 */
export function fieldPushing(vessel: VesselState, sim: SimContext): boolean {
  if (!sim.catalog.tuning.interstellar) return false;
  if (vessel.laserLit === true) return true;
  if (!vessel.machines) return false;
  if (!getBody(sim.bodies, vessel.bodyId).isSpace) return false;
  const areas = fieldAreas(vessel, vesselAssembly(vessel, sim.catalog));
  return areas.ramjetAreaM2 > 0 || areas.magSailAreaM2 > 0;
}

/**
 * How hard the medium pushes a vessel now (N), for choosing burn-warp steps: the ramjet's thrust or the magnetic sail's drag at its
 * speed, and for a lit sail the most an array could give at its range. 0 when nothing pushes.
 */
export function fieldPushN(vessel: VesselState, assembly: Assembly, sim: SimContext): number {
  const tuning = sim.catalog.tuning;
  if (!tuning.interstellar || vessel.motion.kind !== 'physics') return 0;
  const body = getBody(sim.bodies, vessel.bodyId);
  const field = flightField(vessel, assembly, body, tuning);
  let pushN = 0;
  if (field) {
    const { r, v } = vessel.motion;
    const massKg = massProps(assembly, vessel.propellant).massKg;
    const a = fieldAcceleration(r.x, r.y, v.x, v.y, vessel.angleRad, massKg, field);
    pushN += Math.hypot(a.x, a.y) * massKg;
  }
  // A lit sail: the strongest array in the catalog, at full power (a bound, for the step only).
  if (vessel.laserLit) for (const part of sim.catalog.partList) if (part.laserArray) pushN = Math.max(pushN, (2 * part.laserArray.powerW) / SPEED_OF_LIGHT_MS);
  return pushN;
}
