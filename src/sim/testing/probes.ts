import { getBody } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { probeDesign } from '../vessel/probeDesign';
import type { SimContext } from '../world/context';
import { spawnInFlight, spawnLanded } from '../world/spawn';
import { emptyWorld, type VesselState, type WorldState } from '../world/state';
import { vesselAssembly } from '../vessel/merged';
import { newCareer } from '../career/state';

/** Test support (Milestone 9): small uncrewed craft with power and radio parts. */

/** The probe on a circular orbit `altitudeM` above `bodyId`, starting at the angle `phaseRad` round it (0: on the +x side), with SAS as spawned. */
export function probeInOrbit(sim: SimContext, design: Blueprint, bodyId: string, altitudeM: number, phaseRad = 0, world: WorldState = emptyWorld()): { world: WorldState; vesselId: string } {
  const body = getBody(sim.bodies, bodyId);
  const radiusM = body.radiusM + altitudeM;
  const speedMS = Math.sqrt(body.mu / radiusM);
  const r = { x: radiusM * Math.cos(phaseRad), y: radiusM * Math.sin(phaseRad) };
  return spawnInFlight(world, design, bodyId, { r, v: { x: -speedMS * Math.sin(phaseRad), y: speedMS * Math.cos(phaseRad) } }, phaseRad + Math.PI / 2, sim, false);
}

export { spawnLanded, newCareer, probeDesign };

/**
 * The vessel with every solar array, radiator, dish and magnetic scoop out, as a player sets them after reaching orbit
 * (they extend and retract since 2026-11-30, and start folded).
 */
export function withPartsOut(vessel: VesselState, sim: SimContext): VesselState {
  const panels: Record<string, { out: boolean; atS: number }> = { ...(vessel.panels ?? {}) };
  for (const part of vesselAssembly(vessel, sim.catalog).allParts) {
    if (part.def.solar?.deploys || part.def.radiator || part.def.antenna?.deploys || part.def.magneticScoop) panels[part.instanceId] = { out: true, atS: -1e6 };
  }
  return { ...vessel, panels };
}

/** `probeInOrbit` with every deployable part out (`withPartsOut`). */
export function probeInOrbitOut(sim: SimContext, design: Blueprint, bodyId: string, altitudeM: number, phaseRad = 0, world: WorldState = emptyWorld()): { world: WorldState; vesselId: string } {
  const made = probeInOrbit(sim, design, bodyId, altitudeM, phaseRad, world);
  return { ...made, world: { ...made.world, vessels: made.world.vessels.map((vessel) => (vessel.id === made.vesselId ? withPartsOut(vessel, sim) : vessel)) } };
}
