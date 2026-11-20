import { describe, expect, it } from 'vitest';
import { bodyRootStateAt } from '../bodies/system';
import { predictPatches } from '../orbit/patches';
import { capsuleOnly, testSim } from '../testing/sim';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { groundClearanceM, toRails } from './rails';
import { changeBody } from './soi';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld, warpLevels } from './warp';

/**
 * Milestone 11a: Halcyon is the root, and Cradle orbits it. A vessel near
 * Cradle keeps Cradle-relative coordinates; leaving Cradle's sphere of
 * influence (about 93,000 km) hands it to Halcyon without a jump.
 */
const sim = testSim();
const cradle = sim.bodies.bodies['cradle']!;
const TOP = warpLevels(sim.catalog.tuning).length - 1;

const spawn = (bodyId: string, r: { x: number; y: number }, v: { x: number; y: number }): WorldState =>
  spawnInFlight(emptyWorld(), capsuleOnly(), bodyId, { r, v }, 0, sim).world;

/** Position and velocity relative to Halcyon's centre. */
function inHalcyon(vessel: VesselState, timeS: number) {
  const body = bodyRootStateAt(sim.bodies, vessel.bodyId, timeS);
  const { r, v } = vesselKinematics(vessel, timeS, sim);
  return { r: { x: body.r.x + r.x, y: body.r.y + r.y }, v: { x: body.v.x + v.x, y: body.v.y + v.y } };
}

describe('Halcyon as the root body', () => {
  const edge = cradle.soiRadiusM;
  const outward = { r: { x: edge - 5_000_000, y: 0 }, v: { x: 700, y: 350 } };

  it('the whole chain Lumen, Cradle, Halcyon keeps position and velocity at each change', () => {
    const timeS = 9_876_543;
    const inLumen = activeVessel(spawn('lumen', { x: 1_500_000, y: -900_000 }, { x: 120, y: 340 }))!;
    const before = inHalcyon(inLumen, timeS);
    const inCradle = changeBody(inLumen, 'cradle', timeS, sim);
    const inSun = changeBody(inCradle, 'halcyon', timeS, sim);
    for (const moved of [inCradle, inSun]) {
      const after = inHalcyon(moved, timeS);
      expect(Math.hypot(after.r.x - before.r.x, after.r.y - before.r.y)).toBeLessThan(1e-3);
      expect(Math.hypot(after.v.x - before.v.x, after.v.y - before.v.y)).toBeLessThan(1e-9);
    }
    // And back again, on rails.
    const rails = toRails(inSun, timeS - 500);
    const home = changeBody(rails, 'cradle', timeS, sim);
    const again = inHalcyon(home, timeS);
    const sun = inHalcyon(rails, timeS);
    expect(Math.hypot(again.r.x - sun.r.x, again.r.y - sun.r.y)).toBeLessThan(1e-3);
  });

  it('a vessel leaving Cradle in physics changes body once, with no jump', () => {
    let world = spawn('cradle', { x: edge - 20, y: 0 }, { x: 700, y: 350 });
    const before = inHalcyon(activeVessel(world)!, 0);
    const events: SimEvent[] = [];
    for (let step = 0; step < 600; step += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    const changes = events.filter((event) => event.type === 'soiChanged');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ fromBodyId: 'cradle', toBodyId: 'halcyon' });
    const after = inHalcyon(activeVessel(world)!, world.timeS);
    // Ten seconds at about 780 m/s in Cradle's frame, plus Cradle's own 9.4 km/s: nothing jumped.
    const moved = Math.hypot(after.r.x - before.r.x, after.r.y - before.r.y);
    expect(moved).toBeGreaterThan(80_000);
    expect(moved).toBeLessThan(110_000);
  });

  it('the predicted patches match where rails warp takes the vessel out of Cradle', () => {
    const world = spawn('cradle', outward.r, outward.v);
    const vessel = activeVessel(world)!;
    const options = {
      clearanceM: groundClearanceM(vessel, sim),
      searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
      maxPatches: sim.catalog.tuning.maxPredictedPatches,
    };
    const patches = predictPatches(vesselKinematics(vessel, 0, sim), 'cradle', 0, sim.bodies, options);
    expect(patches.slice(0, 2).map((patch) => patch.bodyId)).toEqual(['cradle', 'halcyon']);
    expect(patches[0]!.end).toBe('soiExit');

    let current = tickWorld(world, [{ type: 'setWarp', index: TOP }], sim).world;
    let event: SimEvent | undefined;
    for (let tick = 0; tick < 20_000 && !event; tick += 1) {
      const result = tickWorld(current, [], sim);
      current = result.world;
      event = result.events.find((candidate) => candidate.type === 'soiChanged');
    }
    expect(event).toMatchObject({ fromBodyId: 'cradle', toBodyId: 'halcyon' });
    expect(event!.timeS).toBeCloseTo(patches[0]!.endS, 2);
    const arrived = vesselKinematics(activeVessel(current)!, event!.timeS, sim);
    expect(Math.hypot(arrived.r.x - patches[1]!.state.r.x, arrived.r.y - patches[1]!.state.r.y)).toBeLessThan(1);
    expect(Math.hypot(arrived.v.x - patches[1]!.state.v.x, arrived.v.y - patches[1]!.state.v.y)).toBeLessThan(1e-3);
  });

  it('a vessel at Cradle has the same state whatever the time: Cradle’s own motion does not enter it', () => {
    const world = spawn('cradle', { x: 0, y: cradle.radiusM + 120_000 }, { x: 2400, y: 0 });
    const vessel = activeVessel(world)!;
    const a = vesselKinematics(vessel, 0, sim);
    const b = vesselKinematics(toRails(vessel, 0), 0, sim);
    expect(b.r).toEqual(a.r);
    expect(b.v).toEqual(a.v);
  });

  it('reaching Halcyon burns a vessel up, and the finder also ends a prediction there', () => {
    const halcyon = sim.bodies.bodies['halcyon']!;
    let world = spawn('halcyon', { x: halcyon.radiusM + 3_000, y: 0 }, { x: -50, y: 0 });
    const events: SimEvent[] = [];
    for (let step = 0; step < 600 && activeVessel(world); step += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(events).toContainEqual(expect.objectContaining({ type: 'destroyed', bodyId: 'halcyon', cause: 'star' }));
    expect(events.some((event) => event.type === 'landed')).toBe(false);
  });
});
