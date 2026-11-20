import { getBody } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { probeDesign } from '../vessel/probeDesign';
import type { SimContext } from '../world/context';
import { spawnInFlight, spawnLanded } from '../world/spawn';
import { emptyWorld, type WorldState } from '../world/state';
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
