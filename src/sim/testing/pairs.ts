import { getBody } from '../bodies/system';
import type { SimContext } from '../world/context';
import { findScenario } from '../world/scenarios';
import { spawnInFlight } from '../world/spawn';
import type { WorldState } from '../world/state';
import { starterRocket } from './catalog';
import { singleStageRocket } from './sim';

/** Test support: two vessels close together in orbit, for the rendezvous records and tests (Milestone 7). */

/** The id of the vessel that is not flown: the target of a rendezvous. */
export const TARGET_ID = 'vessel-1';

/**
 * A pair in low orbit. The first vessel (not flown) has SAS off and turns
 * slowly. The second (flown) sits 150 m behind it and 60 m higher, on SAS
 * Hold, starting 0.3 rad away from the direction it holds, so its stability
 * system has work to do.
 */
export function pairInOrbit(sim: SimContext): WorldState {
  const first = findScenario('low-orbit').build(sim, starterRocket());
  const body = getBody(sim.bodies, sim.bodies.rootId);
  const direction = Math.sign(body.rotationRateRadS) || 1;
  const radiusM = body.radiusM + 80_060;
  const speedMS = Math.sqrt(body.mu / radiusM);
  const at = Math.PI / 2 - (direction * 150) / radiusM;
  const heading = at + (direction * Math.PI) / 2;
  const state = {
    r: { x: radiusM * Math.cos(at), y: radiusM * Math.sin(at) },
    v: { x: speedMS * Math.cos(heading), y: speedMS * Math.sin(heading) },
  };
  const world = spawnInFlight(first, singleStageRocket(), body.id, state, heading, sim, true).world;
  return {
    ...world,
    vessels: world.vessels.map((vessel) =>
      vessel.id === TARGET_ID
        ? { ...vessel, sasMode: 'off' as const, angularRateRadS: 0.02 }
        : { ...vessel, sasHoldAngleRad: vessel.angleRad + 0.3 },
    ),
  };
}
