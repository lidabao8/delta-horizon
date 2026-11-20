import { describe, expect, it } from 'vitest';
import { bodyRootStateAt } from '../bodies/system';
import { predictPatches } from '../orbit/patches';
import { transferState } from '../testing/orbits';
import { capsuleOnly, testSim } from '../testing/sim';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { groundClearanceM, toRails } from './rails';
import { changeBody, soiTarget } from './soi';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld, warpLevels } from './warp';

const sim = testSim();
const cradle = sim.bodies.bodies['cradle']!;
const lumen = sim.bodies.bodies['lumen']!;
const TOP = warpLevels(sim.catalog.tuning).length - 1;

const spawn = (bodyId: string, r: { x: number; y: number }, v: { x: number; y: number }): WorldState =>
  spawnInFlight(emptyWorld(), capsuleOnly(), bodyId, { r, v }, 0, sim).world;

/** Position and velocity relative to Cradle's centre, whatever body the vessel belongs to (Cradle itself moves round Halcyon). */
function absolute(vessel: VesselState, timeS: number) {
  const home = bodyRootStateAt(sim.bodies, 'cradle', timeS);
  const there = bodyRootStateAt(sim.bodies, vessel.bodyId, timeS);
  const body = { r: { x: there.r.x - home.r.x, y: there.r.y - home.r.y }, v: { x: there.v.x - home.v.x, y: there.v.y - home.v.y } };
  const { r, v } = vesselKinematics(vessel, timeS, sim);
  return { r: { x: body.r.x + r.x, y: body.r.y + r.y }, v: { x: body.v.x + v.x, y: body.v.y + v.y } };
}

const transfer = (leadRad = 0) => transferState(cradle.mu, 11_500_000, lumen.orbit!.periodS, leadRad);

describe('changing body', () => {
  const timeS = 4321;
  const inLumen = activeVessel(spawn('lumen', { x: 1_500_000, y: -900_000 }, { x: 120, y: 340 }))!;
  const inCradle = activeVessel(spawn('cradle', { x: 10_900_000, y: 700_000 }, { x: -300, y: -820 }))!;

  it.each([
    ['leaving Lumen for Cradle', inLumen, 'cradle'],
    ['entering Lumen from Cradle', inCradle, 'lumen'],
    ['leaving, on rails', toRails(inLumen, timeS - 500), 'cradle'],
    ['entering, on rails', toRails(inCradle, timeS - 500), 'lumen'],
  ] as const)('%s keeps absolute position and velocity', (_name, vessel, toBodyId) => {
    const before = absolute(vessel, timeS);
    const moved = changeBody(vessel, toBodyId, timeS, sim);
    const after = absolute(moved, timeS);
    expect(moved.bodyId).toBe(toBodyId);
    expect(moved.motion.kind).toBe(vessel.motion.kind);
    expect(Math.hypot(after.r.x - before.r.x, after.r.y - before.r.y)).toBeLessThan(1e-6);
    expect(Math.hypot(after.v.x - before.v.x, after.v.y - before.v.y)).toBeLessThan(1e-9);
  });

  it('refuses bodies that are not parent and child', () => {
    expect(() => changeBody(inCradle, 'cradle', timeS, sim)).toThrow(/not parent and child/);
  });
});

describe('sphere-of-influence boundaries in flight', () => {
  it('leaves only while moving outward and enters only while moving inward', () => {
    const edge = lumen.soiRadiusM;
    const outward = activeVessel(spawn('lumen', { x: edge + 1, y: 0 }, { x: 50, y: 300 }))!;
    const inward = activeVessel(spawn('lumen', { x: edge + 1, y: 0 }, { x: -50, y: 300 }))!;
    expect(soiTarget(outward, 0, sim)).toBe('cradle');
    expect(soiTarget(inward, 0, sim)).toBeNull();

    // Lumen is at (11,500 km, 0) at time zero and moving in −y at 591 m/s.
    const justInside = { x: 11_500_000 - edge + 1, y: 0 };
    const closing = activeVessel(spawn('cradle', justInside, { x: 200, y: -591 }))!;
    const opening = activeVessel(spawn('cradle', justInside, { x: -200, y: -591 }))!;
    expect(soiTarget(closing, 0, sim)).toBe('lumen');
    expect(soiTarget(opening, 0, sim)).toBeNull();
  });

  it('a vessel crossing the boundary changes body once and does not flip back', () => {
    const edge = lumen.soiRadiusM;
    let world = spawn('cradle', { x: 11_500_000 - edge - 50, y: 0 }, { x: 200, y: -591 });
    const before = absolute(activeVessel(world)!, 0);
    const events: SimEvent[] = [];
    for (let step = 0; step < 600; step += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    const changes = events.filter((event) => event.type === 'soiChanged');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ fromBodyId: 'cradle', toBodyId: 'lumen' });
    expect(activeVessel(world)!.bodyId).toBe('lumen');
    // Ten seconds later it has moved about as far as its speed says: nothing jumped.
    const after = absolute(activeVessel(world)!, world.timeS);
    const moved = Math.hypot(after.r.x - before.r.x, after.r.y - before.r.y);
    expect(moved).toBeGreaterThan(5000);
    expect(moved).toBeLessThan(7500);
  });

  it('a vessel parked exactly on the boundary, moving along it, stays put', () => {
    const edge = lumen.soiRadiusM;
    // Circular speed at the edge of Lumen's sphere: it skims the boundary.
    const speed = Math.sqrt(lumen.mu / edge);
    let world = spawn('lumen', { x: edge, y: 0 }, { x: 0, y: speed });
    let changes = 0;
    for (let step = 0; step < 600; step += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      changes += result.events.filter((event) => event.type === 'soiChanged').length;
    }
    expect(changes).toBeLessThanOrEqual(1);
  });
});

describe('prediction and rails warp agree', () => {
  /** Warps at the top level until the vessel changes body or warp stops, returning what happened. */
  function warpUntilEvent(world: WorldState, wanted: SimEvent['type'], maxTicks = 5000) {
    let current = tickWorld(world, [{ type: 'setWarp', index: TOP }], sim).world;
    for (let tick = 0; tick < maxTicks; tick += 1) {
      const result = tickWorld(current, [], sim);
      current = result.world;
      const event = result.events.find((candidate) => candidate.type === wanted);
      if (event) return { world: current, event };
    }
    throw new Error(`no ${wanted} event within ${maxTicks} ticks`);
  }

  const start = (): WorldState => spawn('cradle', transfer().r, transfer().v);
  const options = (world: WorldState) => ({
    clearanceM: groundClearanceM(activeVessel(world)!, sim),
    searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
    maxPatches: sim.catalog.tuning.maxPredictedPatches,
  });

  it('an encounter with Lumen is caught at the highest warp level', () => {
    const { world, event } = warpUntilEvent(start(), 'soiChanged');
    expect(event).toMatchObject({ fromBodyId: 'cradle', toBodyId: 'lumen' });
    const vessel = activeVessel(world)!;
    expect(vessel.bodyId).toBe('lumen');
    // It is on Lumen's sphere of influence at that moment, not somewhere past it.
    const { r } = vesselKinematics(vessel, event.timeS, sim);
    expect(Math.hypot(r.x, r.y)).toBeCloseTo(lumen.soiRadiusM, 0);
    // Warp did not stop for it.
    expect(world.warpIndex).toBe(TOP);
  });

  it('the predicted patches match where warp takes the vessel', () => {
    const world = start();
    const vessel = activeVessel(world)!;
    const patches = predictPatches(vesselKinematics(vessel, 0, sim), 'cradle', 0, sim.bodies, options(world));
    expect(patches.map((patch) => patch.bodyId).slice(0, 2)).toEqual(['cradle', 'lumen']);
    expect(patches[0]!.end).toBe('soiEntry');

    // First boundary: same time, same state in Lumen's frame.
    const first = warpUntilEvent(world, 'soiChanged');
    expect(first.event.timeS).toBeCloseTo(patches[0]!.endS, 3);
    const arrived = vesselKinematics(activeVessel(first.world)!, first.event.timeS, sim);
    expect(Math.hypot(arrived.r.x - patches[1]!.state.r.x, arrived.r.y - patches[1]!.state.r.y)).toBeLessThan(1);
    expect(Math.hypot(arrived.v.x - patches[1]!.state.v.x, arrived.v.y - patches[1]!.state.v.y)).toBeLessThan(1e-3);

    // Second patch: it ends the way, and when, the prediction said.
    const second = patches[1]!;
    expect(['soiExit', 'impact']).toContain(second.end);
    if (second.end === 'soiExit') {
      const out = warpUntilEvent(first.world, 'soiChanged');
      expect(out.event).toMatchObject({ fromBodyId: 'lumen', toBodyId: 'cradle' });
      expect(out.event.timeS).toBeCloseTo(second.endS, 2);
      expect(patches[2]!.bodyId).toBe('cradle');
    } else {
      const stopped = warpUntilEvent(first.world, 'warpStopped');
      expect(stopped.event.timeS).toBeCloseTo(second.endS - sim.catalog.tuning.warpStopBeforeImpactS, 2);
    }
  });

  it('with no encounter the prediction is one open-ended patch with a closest approach', () => {
    const state = transfer(Math.PI);
    const world = spawn('cradle', state.r, state.v);
    const patches = predictPatches(state, 'cradle', 0, sim.bodies, options(world));
    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({ bodyId: 'cradle', end: 'none', endS: Infinity });
    expect(patches[0]!.closest!.childId).toBe('lumen');
    expect(patches[0]!.closest!.distanceM).toBeGreaterThan(lumen.soiRadiusM);
    expect(patches[0]!.closest!.atS).toBeGreaterThan(0);
  });

  it('stops predicting at atmosphere entry, and at the patch limit', () => {
    const entering = predictPatches({ r: { x: 0, y: 940_000 }, v: { x: 1700, y: 0 } }, 'cradle', 0, sim.bodies, {
      clearanceM: 0,
      searchOrbits: 3,
      maxPatches: 3,
    });
    expect(entering).toHaveLength(1);
    expect(entering[0]!.end).toBe('atmosphereEntry');

    const world = start();
    const limited = predictPatches(transfer(), 'cradle', 0, sim.bodies, { ...options(world), maxPatches: 1 });
    expect(limited).toHaveLength(1);
    expect(limited[0]!.end).toBe('soiEntry');
  });
});
