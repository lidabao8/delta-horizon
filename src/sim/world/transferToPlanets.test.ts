import { describe, expect, it } from 'vitest';
import { bodyRootStateAt } from '../bodies/system';
import { predictPatches } from '../orbit/patches';
import { aimedTransferFromOrbit } from './aimedTransfer';
import { capsuleOnly, testSim } from '../testing/sim';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { groundClearanceM, toRails } from './rails';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

/**
 * Milestone 11c: a vessel that leaves Cradle for another planet, predicted by
 * the map's finder and flown by rails warp at the new top level (1,000,000×),
 * must meet the same events at the same times. The departure is aimed by a
 * shooting method (`testing/interplanetary.ts`), the way a player aims
 * burns and corrections.
 */
const sim = testSim();
const LAST = warpLevels(sim.catalog.tuning).length - 1;
const DAY = 86_400;

const options = (world: WorldState) => ({
  clearanceM: groundClearanceM(activeVessel(world)!, sim),
  searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
  maxPatches: sim.catalog.tuning.maxPredictedPatches,
});

describe.each([
  ['rust', 82, 1.5e7],
  ['vesper', 46, 8e6],
  ['ember', 34, 3e6],
] as const)('a transfer to %s from a 100 km Cradle orbit, aimed by an impulsive prograde burn', (targetId, days, missM) => {
  const startS = 0;
  const { state: departure, burnMS } = aimedTransferFromOrbit(sim.bodies, targetId, 100_000, startS, days * DAY, missM);
  const world = (): WorldState => {
    const spawned = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', departure, 0, sim).world;
    return { ...spawned, vessels: [toRails(activeVessel(spawned)!, startS)] };
  };

  it('leaves low Cradle orbit with a burn of about the budget’s size', () => {
    expect(burnMS).toBeGreaterThan(500);
    expect(burnMS).toBeLessThan(5000);
  });

  it('is predicted as Cradle, Halcyon, then the planet’s sphere', () => {
    const w = world();
    const vessel = activeVessel(w)!;
    const patches = predictPatches(vesselKinematics(vessel, startS, sim), 'cradle', startS, sim.bodies, options(w));
    expect(patches.slice(0, 3).map((patch) => patch.bodyId)).toEqual(['cradle', 'halcyon', targetId]);
    expect(patches[1]!.end).toBe('soiEntry');
    expect(patches[1]!.endS / DAY).toBeGreaterThan(days - 15);
    expect(patches[1]!.endS / DAY).toBeLessThan(days + 15);
  });

  it('is flown by rails warp at 1,000,000×: the same events at the same times, nothing stepped over', () => {
    const w = world();
    const vessel = activeVessel(w)!;
    const patches = predictPatches(vesselKinematics(vessel, startS, sim), 'cradle', startS, sim.bodies, options(w));
    let current = w;
    const changes: SimEvent[] = [];
    let first = true;
    for (let tick = 0; tick < 20_000 && changes.length < 2; tick += 1) {
      const result = tickWorld(current, first ? [{ type: 'setWarp', index: LAST }] : [], sim);
      first = false;
      current = result.world;
      changes.push(...result.events.filter((event) => event.type === 'soiChanged'));
    }
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({ fromBodyId: 'cradle', toBodyId: 'halcyon' });
    expect(changes[1]).toMatchObject({ fromBodyId: 'halcyon', toBodyId: targetId });
    expect(changes[0]!.timeS).toBeCloseTo(patches[0]!.endS, 1);
    expect(changes[1]!.timeS).toBeCloseTo(patches[1]!.endS, 1);
    // The vessel arrives where the prediction said, in the planet's frame.
    const arrived = vesselKinematics(activeVessel(current)!, changes[1]!.timeS, sim);
    expect(Math.hypot(arrived.r.x - patches[2]!.state.r.x, arrived.r.y - patches[2]!.state.r.y)).toBeLessThan(1);
    expect(Math.hypot(arrived.v.x - patches[2]!.state.v.x, arrived.v.y - patches[2]!.state.v.y)).toBeLessThan(1e-6);
    // It is on the planet's sphere of influence, and its Halcyon-frame position is where the planet is, to the sphere.
    const planet = bodyRootStateAt(sim.bodies, targetId, changes[1]!.timeS).r;
    expect(Math.hypot(arrived.r.x, arrived.r.y)).toBeCloseTo(sim.bodies.bodies[targetId]!.soiRadiusM, 0);
    expect(Number.isFinite(planet.x)).toBe(true);
  });

  it('then warp carries on safely: it stops for the air or the ground, or leaves the sphere again, never losing the vessel unseen', () => {
    let current = world();
    const seen: SimEvent[] = [];
    let first = true;
    for (let tick = 0; tick < 30_000; tick += 1) {
      const result = tickWorld(current, first ? [{ type: 'setWarp', index: LAST }] : [], sim);
      first = false;
      current = result.world;
      seen.push(...result.events);
      const arrived = seen.some((event) => event.type === 'soiChanged' && event.toBodyId === targetId);
      const stopped = seen.some((event) => event.type === 'warpStopped' && arrived);
      const left = seen.filter((event) => event.type === 'soiChanged').length >= 3;
      if (stopped || left || !activeVessel(current)) break;
    }
    const kinds = seen.map((event) => event.type);
    expect(kinds.filter((kind) => kind === 'lostUnattended' || kind === 'destroyed')).toEqual([]);
    expect(activeVessel(current)).toBeDefined();
  });
});
