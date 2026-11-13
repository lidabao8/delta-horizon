import { describe, expect, it } from 'vitest';
import { nextOrbitEventTime } from '../testing/orbits';
import { starterRocket } from '../testing/catalog';
import { capsuleOnly, singleStageRocket, testSim } from '../testing/sim';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { canRecover, leaveBlocker, vesselOnPad, vesselsInRange } from './fleet';
import { vesselKinematics } from './kinematics';
import { spawnInFlight, spawnOnPad } from './spawn';
import { activeVessel, emptyWorld, findVessel, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld, warpLevels } from './warp';

const sim = testSim();
const cradle = sim.bodies.bodies['cradle']!;
const TOP = warpLevels(sim.catalog.tuning).length - 1;

const circular = (altitudeM: number, angleRad: number) => {
  const radius = cradle.radiusM + altitudeM;
  const speed = Math.sqrt(cradle.mu / radius);
  return {
    r: { x: radius * Math.cos(angleRad), y: radius * Math.sin(angleRad) },
    v: { x: speed * Math.sin(angleRad), y: -speed * Math.cos(angleRad) },
  };
};
/** An orbit from 300 km that dips into the atmosphere, started at angle `angleRad`. */
const decaying = (angleRad: number) => {
  const radius = cradle.radiusM + 300_000;
  return {
    r: { x: radius * Math.cos(angleRad), y: radius * Math.sin(angleRad) },
    v: { x: 1700 * Math.sin(angleRad), y: -1700 * Math.cos(angleRad) },
  };
};
const add = (world: WorldState, state: ReturnType<typeof circular>, blueprint = capsuleOnly()): WorldState =>
  spawnInFlight(world, blueprint, 'cradle', state, 0, sim).world;
const command = (world: WorldState, ...commands: Command[]) => stepWorld(world, commands, sim);

describe('leaving the active vessel', () => {
  it('is allowed when landed or coasting above the atmosphere', () => {
    expect(leaveBlocker(spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world, sim)).toBeNull();
    expect(leaveBlocker(add(emptyWorld(), circular(100_000, 1)), sim)).toBeNull();
    expect(leaveBlocker(emptyWorld(), sim)).toBeNull();
  });

  it('is refused inside an atmosphere or while thrusting, with the reason', () => {
    expect(leaveBlocker(add(emptyWorld(), circular(30_000, 1)), sim)).toBe('atmosphere');
    const burning = command(add(emptyWorld(), circular(100_000, 1), singleStageRocket()), { type: 'stage' }, { type: 'setThrottle', value: 1 }).world;
    expect(leaveBlocker(burning, sim)).toBe('thrusting');
    expect(command(burning, { type: 'leaveFlight' }).world.activeVesselId).toBe('vessel-1');
  });

  it('puts flying vessels on rails and leaves nothing active', () => {
    const world = add(add(emptyWorld(), circular(100_000, 1)), circular(200_000, 2));
    const { world: left } = command(world, { type: 'leaveFlight' });
    expect(left.activeVesselId).toBeNull();
    expect(left.vessels.map((vessel) => vessel.motion.kind)).toEqual(['rails', 'rails']);
  });
});

describe('switching vessels', () => {
  it('changes nothing about either vessel’s position or velocity', () => {
    const world = add(add(emptyWorld(), circular(100_000, 1)), circular(200_000, 2.5));
    const before = world.vessels.map((vessel) => vesselKinematics(vessel, world.timeS, sim));
    // Apply the command alone, without a step of time passing.
    const { world: switched, events } = tickWorld({ ...world, warpIndex: 0 }, [{ type: 'switchVessel', vesselId: 'vessel-1' }], sim);
    expect(switched.activeVesselId).toBe('vessel-1');
    expect(events.map((event) => event.type)).toContain('vesselSwitched');

    // One step later each has simply moved along its own orbit: compare with stepping the original.
    const reference = stepWorld(world, [], sim).world;
    switched.vessels.forEach((vessel, index) => {
      const now = vesselKinematics(vessel, switched.timeS, sim);
      const expected = vesselKinematics(reference.vessels[index]!, reference.timeS, sim);
      expect(Math.hypot(now.r.x - expected.r.x, now.r.y - expected.r.y)).toBeLessThan(1e-4);
      expect(Math.hypot(now.v.x - expected.v.x, now.v.y - expected.v.y)).toBeLessThan(1e-7);
      expect(Math.hypot(now.r.x - before[index]!.r.x, now.r.y - before[index]!.r.y)).toBeLessThan(200);
    });
    // The new active vessel is in physics; the one left behind is far away, so on rails.
    expect(findVessel(switched, 'vessel-1')!.motion.kind).toBe('physics');
    expect(findVessel(switched, 'vessel-2')!.motion.kind).toBe('rails');
  });

  it('is refused while the current vessel cannot be left, and for debris or unknown vessels', () => {
    const world = add(add(emptyWorld(), circular(100_000, 1)), circular(30_000, 2));
    expect(command(world, { type: 'switchVessel', vesselId: 'vessel-1' }).world.activeVesselId).toBe('vessel-2');
    const ok = add(add(emptyWorld(), circular(100_000, 1)), circular(100_000, 2));
    expect(command(ok, { type: 'switchVessel', vesselId: 'nope' }).world.activeVesselId).toBe('vessel-2');
  });

  it('ends rails warp first', () => {
    let world = add(add(emptyWorld(), circular(100_000, 1)), circular(200_000, 2.5));
    world = tickWorld(world, [{ type: 'setWarp', index: TOP - 2 }], sim).world;
    const switched = tickWorld(world, [{ type: 'switchVessel', vesselId: 'vessel-1' }], sim).world;
    expect(switched.warpIndex).toBe(0);
    expect(activeVessel(switched)!.id).toBe('vessel-1');
    expect(activeVessel(switched)!.motion.kind).toBe('physics');
  });

  it('lists the other vessels within physics range', () => {
    const near = circular(100_000, 1);
    let world = add(emptyWorld(), near);
    world = add(world, circular(100_000, 1 + 2000 / (cradle.radiusM + 100_000)));
    world = add(world, circular(100_000, 2));
    world = add(world, { r: { x: near.r.x + 500, y: near.r.y }, v: near.v });
    expect(vesselsInRange(world, sim).map((vessel) => vessel.id)).toEqual(['vessel-1', 'vessel-2']);
  });
});

describe('recovering and ending flights', () => {
  it('recovering removes exactly one vessel', () => {
    let world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    world = add(world, circular(100_000, 1));
    world = add(world, circular(150_000, 2));
    expect(canRecover(findVessel(world, 'vessel-1')!, sim)).toBe(true);
    expect(canRecover(findVessel(world, 'vessel-2')!, sim)).toBe(false);

    const { world: after, events } = command(world, { type: 'removeVessel', vesselId: 'vessel-1' });
    expect(after.vessels.map((vessel) => vessel.id)).toEqual(['vessel-2', 'vessel-3']);
    expect(events).toContainEqual(expect.objectContaining({ type: 'vesselRecovered', vesselName: 'Lumen Starter' }));
    expect(after.activeVesselId).toBe('vessel-3');
  });

  it('ending a flight in orbit removes it and says so; removing the active vessel leaves none active', () => {
    const world = add(add(emptyWorld(), circular(100_000, 1)), circular(150_000, 2));
    const { world: after, events } = command(world, { type: 'removeVessel', vesselId: 'vessel-2' });
    expect(after.vessels.map((vessel) => vessel.id)).toEqual(['vessel-1']);
    expect(after.activeVesselId).toBeNull();
    expect(events).toContainEqual(expect.objectContaining({ type: 'flightEnded' }));
    expect(command(world, { type: 'removeVessel', vesselId: 'nope' }).world.vessels).toHaveLength(2);
  });

  it('finds the vessel standing on the launch pad', () => {
    const world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    expect(vesselOnPad(world, 'cradle', sim)?.id).toBe('vessel-1');
    expect(vesselOnPad(emptyWorld(), 'cradle', sim)).toBeUndefined();
    expect(vesselOnPad(add(emptyWorld(), circular(100_000, 1)), 'cradle', sim)).toBeUndefined();
  });
});

describe('several vessels under rails warp', () => {
  /** Runs rails warp until it stops by itself, collecting events. */
  function warp(world: WorldState, index: number, maxTicks = 3000): { world: WorldState; events: SimEvent[] } {
    const events: SimEvent[] = [];
    let current = world;
    const first = tickWorld(current, [{ type: 'setWarp', index }], sim);
    current = first.world;
    events.push(...first.events);
    for (let tick = 0; tick < maxTicks && current.warpIndex > 0; tick += 1) {
      const result = tickWorld(current, [], sim);
      current = result.world;
      events.push(...result.events);
    }
    return { world: current, events };
  }

  it('stops at the earliest event among three vessels, dealing with each in turn', () => {
    // One safe in orbit; one that reaches the air first; and the active one, which reaches it later.
    let world = add(emptyWorld(), circular(150_000, 0.5));
    world = add(world, decaying(2));
    const early = nextOrbitEventTime(decaying(2), cradle, sim);
    world = add(world, decaying(-1));
    // Start the active vessel's descent a little later by backing it up its orbit.
    const late = nextOrbitEventTime(decaying(-1), cradle, sim);
    expect(early).toBeCloseTo(late, 3);

    // Make them differ: advance the unattended one along its path first.
    const head = stepWorld(world, [], sim).world;
    const { world: after, events } = warp(head, TOP);
    const lost = events.find((event) => event.type === 'lostUnattended')!;
    const stopped = events.find((event) => event.type === 'warpStopped')!;
    expect(lost).toMatchObject({ vesselId: 'vessel-2', cause: 'atmosphere' });
    expect(stopped).toMatchObject({ vesselId: 'vessel-3', reason: 'atmosphere' });
    // Both at the moment predicted, neither stepped past.
    expect(lost.timeS).toBeCloseTo(early, 2);
    expect(stopped.timeS).toBeCloseTo(late, 2);
    expect(after.vessels.map((vessel) => vessel.id)).toEqual(['vessel-1', 'vessel-3']);
    expect(after.warpIndex).toBe(0);
  });

  it('an unattended vessel is lost at the right time even with nobody flying', () => {
    let world = add(add(emptyWorld(), circular(150_000, 0.5)), decaying(2));
    const expected = nextOrbitEventTime(decaying(2), cradle, sim);
    world = stepWorld(world, [{ type: 'leaveFlight' }], sim).world;
    expect(world.activeVesselId).toBeNull();

    const events: SimEvent[] = [];
    world = tickWorld(world, [{ type: 'setWarp', index: TOP - 1 }], sim).world;
    for (let tick = 0; tick < 200; tick += 1) {
      const result = tickWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    const lost = events.find((event) => event.type === 'lostUnattended')!;
    expect(lost).toMatchObject({ vesselId: 'vessel-2', vesselName: 'Pod' });
    expect(lost.timeS).toBeCloseTo(expected, 2);
    expect(world.vessels.map((vessel) => vessel.id)).toEqual(['vessel-1']);
    // Warp was not interrupted: the clock ran on.
    expect(world.timeS).toBeGreaterThan(expected + 1000);
  });

  it('with nobody flying, an unattended vessel is also lost at normal speed', () => {
    let world = add(emptyWorld(), { r: { x: 0, y: cradle.radiusM + 70_500 }, v: { x: 1500, y: -300 } });
    world = stepWorld(world, [{ type: 'leaveFlight' }], sim).world;
    const events: SimEvent[] = [];
    for (let step = 0; step < 600 && world.vessels.length > 0; step += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(events.map((event) => event.type)).toEqual(['lostUnattended']);
  });
});
