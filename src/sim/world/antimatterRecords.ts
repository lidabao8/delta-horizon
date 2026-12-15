import type { SimContext } from './context';
import { vesselAssembly } from '../vessel/merged';
import type { VesselState, WorldState } from './state';

/**
 * Milestone A: how much antimatter the rings made between two states of the world (kg), for the records. Counted as what the traps
 * of each vessel running a ring (at either moment) gained; a vessel that is new in `after` (just launched, just undocked) counts
 * nothing, so a launch with full traps in Sandbox or a split is not production. A vessel making and burning antimatter in the same
 * tick would count only the gain; no shipped design does both.
 */
export function antimatterMadeKg(before: WorldState, after: WorldState, sim: SimContext): number {
  let madeKg = 0;
  for (const vessel of after.vessels) {
    const earlier = before.vessels.find((candidate) => candidate.id === vessel.id);
    if (!earlier || (!runsRing(earlier, sim) && !runsRing(vessel, sim))) continue;
    madeKg += Math.max(0, trapKg(vessel, sim) - trapKg(earlier, sim));
  }
  return madeKg;
}

/** Whether one of the vessel's accelerator rings is switched on. */
function runsRing(vessel: VesselState, sim: SimContext): boolean {
  const on = vessel.machines;
  if (!on) return false;
  return vesselAssembly(vessel, sim.catalog).allParts.some((part) => part.def.accelerator !== undefined && on[part.instanceId] === true);
}

/** The antimatter the vessel's traps hold (kg). */
function trapKg(vessel: VesselState, sim: SimContext): number {
  let kg = 0;
  for (const part of vesselAssembly(vessel, sim.catalog).allParts) if (part.def.tank?.trap) kg += vessel.propellant[part.instanceId] ?? 0;
  return kg;
}
