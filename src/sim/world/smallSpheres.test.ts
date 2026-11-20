import { describe, expect, it } from 'vitest';
import { bodyStateAt, getBody } from '../bodies/system';
import { propagateKepler } from '../orbit/kepler';
import { predictPatches } from '../orbit/patches';
import { capsuleOnly, testSim } from '../testing/sim';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { toRails, groundClearanceM } from './rails';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

/**
 * Milestone 11b, the advisor's check: the small spheres of influence (Pip
 * 120 km, Ash 42 km, Flint 24 km) are met at the top rails warp level and by
 * the map's prediction alike.
 */
const sim = testSim();
const TOP = warpLevels(sim.catalog.tuning).length - 1;

/** A coasting state in `parentId`'s frame at time 0 that passes `missM` from `moonId`'s centre at `arriveS`, moving relative to it at `relMS`. */
function aimedAt(moonId: string, parentId: string, arriveS: number, missM: number, relMS: number) {
  const parent = getBody(sim.bodies, parentId);
  const moon = bodyStateAt(getBody(sim.bodies, moonId), arriveS);
  const unit = { x: -moon.r.y / Math.hypot(moon.r.x, moon.r.y), y: moon.r.x / Math.hypot(moon.r.x, moon.r.y) }; // sideways to the radius
  const at = { r: { x: moon.r.x + missM * (moon.r.x / Math.hypot(moon.r.x, moon.r.y)), y: moon.r.y + missM * (moon.r.y / Math.hypot(moon.r.x, moon.r.y)) }, v: { x: moon.v.x + relMS * unit.x, y: moon.v.y + relMS * unit.y } };
  return propagateKepler(at, parent.mu, -arriveS);
}

describe.each([
  ['pip', 'cradle', 3000, 60_000, 150],
  ['ash', 'rust', 900, 10_000, 120],
  ['flint', 'rust', 900, 8_000, 120],
] as const)('a path aimed through %s’s sphere', (moonId, parentId, arriveS, missM, relMS) => {
  const start = aimedAt(moonId, parentId, arriveS, missM, relMS);
  const world = (): WorldState => {
    const spawned = spawnInFlight(emptyWorld(), capsuleOnly(), parentId, start, 0, sim).world;
    return { ...spawned, vessels: [toRails(activeVessel(spawned)!, 0)] };
  };

  it('is predicted as an entry into the moon’s sphere', () => {
    const vessel = activeVessel(world())!;
    const patches = predictPatches(vesselKinematics(vessel, 0, sim), parentId, 0, sim.bodies, {
      clearanceM: groundClearanceM(vessel, sim),
      searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
      maxPatches: sim.catalog.tuning.maxPredictedPatches,
    });
    expect(patches.slice(0, 2).map((patch) => patch.bodyId)).toEqual([parentId, moonId]);
    expect(patches[0]!.end).toBe('soiEntry');
    expect(patches[0]!.endS).toBeLessThan(arriveS);
  });

  it('is met by rails warp at the top level, at the predicted time', () => {
    const vessel = activeVessel(world())!;
    const patches = predictPatches(vesselKinematics(vessel, 0, sim), parentId, 0, sim.bodies, {
      clearanceM: groundClearanceM(vessel, sim),
      searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
      maxPatches: sim.catalog.tuning.maxPredictedPatches,
    });
    const first = tickWorld(world(), [{ type: 'setWarp', index: TOP }], sim);
    let current = first.world;
    let found: SimEvent | undefined = first.events.find((event) => event.type === 'soiChanged');
    for (let tick = 0; tick < 5000 && !found; tick += 1) {
      const result = tickWorld(current, [], sim);
      current = result.world;
      found = result.events.find((event) => event.type === 'soiChanged');
    }
    expect(found).toMatchObject({ fromBodyId: parentId, toBodyId: moonId });
    expect(found!.timeS).toBeCloseTo(patches[0]!.endS, 1);
  });
});
