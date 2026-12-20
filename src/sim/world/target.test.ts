import { describe, expect, it } from 'vitest';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from '../save/game';
import { TARGET_ID, pairInOrbit } from '../testing/pairs';
import { capsuleOnly, testSim } from '../testing/sim';
import { applyCommand, type Command } from './commands';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { liveTarget, nextTargetInRange, targetReadouts } from './target';
import { tickWorld } from './warp';

const sim = testSim();
const cradle = sim.bodies.bodies['cradle']!;
const lumen = sim.bodies.bodies['lumen']!;

const apply = (world: WorldState, ...commands: Command[]): WorldState => commands.reduce((current, command) => applyCommand(current, command, sim).world, world);
const ticks = (world: WorldState, count: number, commands: Command[] = []): WorldState => {
  let current = world;
  for (let tick = 0; tick < count; tick += 1) current = tickWorld(current, tick === 0 ? commands : [], sim).world;
  return current;
};

/** Two capsules around Cradle at chosen states: the first is the target, the second is flown. */
function twoCapsules(target: { r: [number, number]; v: [number, number] }, flown: { r: [number, number]; v: [number, number] }): WorldState {
  const state = (s: { r: [number, number]; v: [number, number] }) => ({ r: { x: s.r[0], y: s.r[1] }, v: { x: s.v[0], y: s.v[1] } });
  const first = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', state(target), 0, sim).world;
  return spawnInFlight(first, capsuleOnly(), 'cradle', state(flown), 0, sim).world;
}

describe('choosing a target', () => {
  it('is set for the flown vessel, kept across ticks, and cleared on request', () => {
    const world = apply(pairInOrbit(sim), { type: 'setTarget', kind: 'vessel', id: TARGET_ID });
    expect(world.target).toEqual({ vesselId: 'vessel-2', kind: 'vessel', id: TARGET_ID });
    expect(ticks(world, 120).target).toEqual(world.target);
    expect(apply(world, { type: 'setTarget', kind: null }).target).toBeNull();
  });

  it('may be a body', () => {
    const world = apply(pairInOrbit(sim), { type: 'setTarget', kind: 'body', id: 'lumen' });
    expect(liveTarget(world)).toEqual({ vesselId: 'vessel-2', kind: 'body', id: 'lumen' });
  });

  it('is refused for the vessel itself, a vessel that does not exist and an unknown body', () => {
    const world = pairInOrbit(sim);
    expect(apply(world, { type: 'setTarget', kind: 'vessel', id: 'vessel-2' }).target).toBeNull();
    expect(apply(world, { type: 'setTarget', kind: 'vessel', id: 'vessel-99' }).target).toBeNull();
    expect(apply(world, { type: 'setTarget', kind: 'body', id: 'nowhere' }).target).toBeNull();
  });

  it('is dropped when another vessel is flown, and when the flight is left', () => {
    const aimed = apply(pairInOrbit(sim), { type: 'setTarget', kind: 'vessel', id: TARGET_ID });
    const switched = apply(aimed, { type: 'switchVessel', vesselId: TARGET_ID });
    // At once for every reader, and gone from the world on the next tick.
    expect(liveTarget(switched)).toBeNull();
    expect(ticks(switched, 1).target).toBeNull();
    expect(apply(aimed, { type: 'leaveFlight' }).target).toBeNull();
  });

  it('is dropped when the target vessel is gone', () => {
    const aimed = apply(pairInOrbit(sim), { type: 'setTarget', kind: 'vessel', id: TARGET_ID });
    const gone = apply(aimed, { type: 'removeVessel', vesselId: TARGET_ID });
    expect(liveTarget(gone)).toBeNull();
    expect(targetReadouts(gone, sim)).toBeNull();
    expect(ticks(gone, 1).target).toBeNull();
  });

  it('survives a save and a load, and a save with a target whose vessel has gone still loads', () => {
    const aimed = apply(pairInOrbit(sim), { type: 'setTarget', kind: 'vessel', id: TARGET_ID });
    const load = (world: WorldState) =>
      deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, sim.catalog))), sim.catalog, 'test').world;
    expect(load(aimed)).toEqual(aimed);
    const dangling: WorldState = { ...aimed, vessels: aimed.vessels.filter((vessel) => vessel.id !== TARGET_ID) };
    const loaded = load(dangling);
    expect(liveTarget(loaded)).toBeNull();
    expect(ticks(loaded, 1).target).toBeNull();
  });

  it('the next-target key steps through the vessels in range, then none', () => {
    const world = pairInOrbit(sim);
    const first = nextTargetInRange(world, sim);
    expect(first).toEqual({ kind: 'vessel', id: TARGET_ID });
    const aimed = apply(world, { type: 'setTarget', ...first! });
    expect(nextTargetInRange(aimed, sim)).toBeNull();
  });
});

describe('a format 8 save with every new field', () => {
  it('round-trips exactly', () => {
    let world = apply(pairInOrbit(sim), { type: 'setTarget', kind: 'vessel', id: TARGET_ID }, { type: 'setNode', timeS: 900, progradeMS: 12, radialMS: -3 });
    world = {
      ...world,
      warpTarget: { vesselId: TARGET_ID, kind: 'event', timeS: 5000 },
      vessels: world.vessels.map((vessel) => (vessel.id === TARGET_ID ? vessel : { ...vessel, sasMode: 'antiTarget' as const, translate: { along: -1, across: 1 } })),
    };
    const saved = JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: world, revertToBuilder: null }, sim.catalog)));
    // Saved in the current format (10 since Milestone 7b), which keeps every format 8 field.
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    const loaded = deserializeSave(saved, sim.catalog, 'test');
    expect(loaded.world).toEqual(world);
    expect(JSON.stringify(loaded.world)).toBe(JSON.stringify(world));
    expect(loaded.revertToLaunch).toEqual(world);
  });
});

describe('target readouts', () => {
  const R = cradle.radiusM + 100_000;

  it('give distance, relative speed and a positive closing rate while closing', () => {
    // The target 1,000 m ahead along +x of the flown vessel, which closes on it at 3 m/s and drifts sideways at 4 m/s.
    const world = apply(twoCapsules({ r: [1000, R], v: [100, 0] }, { r: [0, R], v: [103, 4] }), { type: 'setTarget', kind: 'vessel', id: 'vessel-1' });
    const readouts = targetReadouts(world, sim)!;
    expect(readouts.name).toBe(activeVessel(world)!.name);
    expect(readouts.distanceM).toBeCloseTo(1000, 9);
    expect(readouts.relativeSpeedMS).toBeCloseTo(5, 9);
    expect(readouts.closingRateMS).toBeCloseTo(3, 9);
    expect(readouts.bearingRad).toBeCloseTo(0, 12);
    // The vessel is straight above the body's center (+y), so +x is a quarter turn clockwise from vertical.
    expect(readouts.directionFromVerticalRad).toBeCloseTo(-Math.PI / 2, 9);
  });

  it('give a negative closing rate while parting', () => {
    const world = apply(twoCapsules({ r: [1000, R], v: [100, 0] }, { r: [0, R], v: [98, 0] }), { type: 'setTarget', kind: 'vessel', id: 'vessel-1' });
    expect(targetReadouts(world, sim)!.closingRateMS).toBeCloseTo(-2, 9);
  });

  it('for the body being orbited, measure to its surface', () => {
    const world = apply(twoCapsules({ r: [1000, R], v: [100, 0] }, { r: [0, R], v: [2000, -50] }), { type: 'setTarget', kind: 'body', id: 'cradle' });
    const readouts = targetReadouts(world, sim)!;
    expect(readouts.distanceM).toBeCloseTo(100_000, 6);
    expect(readouts.closingRateMS).toBeCloseTo(50, 9);
    expect(readouts.directionFromVerticalRad).toBeCloseTo(Math.PI, 9);
  });

  it('for another body, measure from where it is now', () => {
    const world = apply(twoCapsules({ r: [1000, R], v: [100, 0] }, { r: [0, R], v: [2000, 0] }), { type: 'setTarget', kind: 'body', id: 'lumen' });
    const readouts = targetReadouts(world, sim)!;
    const moon = lumen.orbit!.epochState.r;
    expect(readouts.distanceM).toBeCloseTo(Math.hypot(moon.x, moon.y - R) - lumen.radiusM, 3);
    expect(readouts.name).toBe('Lumen');
  });

  it('are null without a target, and change nothing in the world', () => {
    const plain = pairInOrbit(sim);
    expect(targetReadouts(plain, sim)).toBeNull();
    const aimed = apply(plain, { type: 'setTarget', kind: 'vessel', id: TARGET_ID });
    const before = JSON.stringify(aimed);
    targetReadouts(aimed, sim);
    expect(JSON.stringify(aimed)).toBe(before);
  });
});
