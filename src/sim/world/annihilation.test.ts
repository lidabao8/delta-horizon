import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { FIXED_DT_S } from '../constants';
import { blastRadiusM } from '../math/antimatter';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { vesselAssembly } from '../vessel/merged';
import { heldTraps, overloadedTraps, stepLoadG, trapDrawW } from './annihilation';
import { powerReadout } from './charge';
import type { SimEvent } from './events';
import { spawnInFlight } from './spawn';
import { stepPhysics, stepWorld } from './step';
import { emptyWorld, type VesselState, type WorldState } from './state';

/** Milestone A, step A3: traps draw power, fail on power loss, load or destruction, and their antimatter blasts what is near. */
const sim = testSim();
const cradle = getBody(sim.bodies, 'cradle');
const tuning = sim.catalog.tuning.antimatter!;
const orbitR = cradle.radiusM + 2e5;
const orbitV = Math.sqrt(cradle.mu / orbitR);

/** A probe core (100 kJ, 25 W), a battery cell (100 kJ) and a small trap. */
const holder = (name: string, trap = 'penning-trap-1') =>
  blueprintFromStack(name, [
    { id: 'core', partId: 'probe-core' },
    { id: 'trap', partId: trap },
    { id: 'cell', partId: 'battery-cell' },
  ]);

/** Adds a vessel `offsetM` along the orbit from the first, holding `kg` in its trap, with `chargeJ` (absent: full). */
function add(world: WorldState, name: string, offsetM: number, kg: number, chargeJ?: number, trap?: string): { world: WorldState; id: string } {
  const spawned = spawnInFlight(world, holder(name, trap), 'cradle', { r: { x: offsetM, y: orbitR }, v: { x: -orbitV, y: 0 } }, 0, sim);
  const id = spawned.vesselId;
  const vessels = spawned.world.vessels.map((vessel) =>
    vessel.id === id ? { ...vessel, propellant: { ...vessel.propellant, trap: kg }, ...(chargeJ === undefined ? {} : { chargeJ }) } : vessel,
  );
  // The first vessel added stays the flown one.
  return { world: { ...spawned.world, vessels, activeVesselId: world.activeVesselId ?? id }, id };
}

const step = (world: WorldState, count = 1): { world: WorldState; events: SimEvent[] } => {
  const events: SimEvent[] = [];
  let current = world;
  for (let index = 0; index < count; index += 1) {
    const result = stepPhysics(current, sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
};

const alive = (world: WorldState, id: string): boolean => world.vessels.some((vessel) => vessel.id === id);
const vesselOf = (world: WorldState, id: string): VesselState => world.vessels.find((vessel) => vessel.id === id)!;

describe('trap power (Milestone A)', () => {
  it('a filled trap draws its power; an empty one draws nothing', () => {
    const full = add(emptyWorld(), 'Full', 0, 1e-6);
    const vessel = vesselOf(full.world, full.id);
    const assembly = vesselAssembly(vessel, sim.catalog);
    expect(heldTraps(vessel, assembly).map((trap) => trap.partId)).toEqual(['trap']);
    expect(trapDrawW(vessel, assembly)).toBe(100);
    // 200 kJ over the probe core's 25 W, its SAS's 30 W and the trap's 100 W: about 1,290 s to empty (no panels).
    const readout = powerReadout(vessel, 0, sim)!;
    expect(readout.emptyInS).toBeCloseTo(200_000 / 155, 6);
    const empty = add(emptyWorld(), 'Empty', 0, 0);
    const emptyVessel = vesselOf(empty.world, empty.id);
    expect(trapDrawW(emptyVessel, vesselAssembly(emptyVessel, sim.catalog))).toBe(0);
    expect(powerReadout(emptyVessel, 0, sim)!.emptyInS).toBeCloseTo(200_000 / 55, 6);
  });

  it('the battery runs down at the trap draw over steps', () => {
    const full = add(emptyWorld(), 'Full', 0, 1e-6, 100_000);
    const after = step(full.world, 60);
    expect(vesselOf(after.world, full.id).chargeJ).toBeCloseTo(100_000 - 155, 6);
    expect(after.events.some((event) => event.type === 'trapFailed')).toBe(false);
  });

  it('a trap whose battery runs empty fails and its blast destroys the vessel', () => {
    const low = add(emptyWorld(), 'Low', 0, 1e-6, 1);
    const after = step(low.world);
    const failed = after.events.find((event) => event.type === 'trapFailed');
    expect(failed).toMatchObject({ type: 'trapFailed', vesselId: low.id, partId: 'trap', cause: 'power', kg: 1e-6 });
    expect(after.events.find((event) => event.type === 'destroyed')).toMatchObject({ vesselId: low.id, cause: 'antimatter' });
    expect(alive(after.world, low.id)).toBe(false);
    expect(after.world.activeVesselId).toBeNull();
  });

  it('an empty trap with no power is harmless', () => {
    const low = add(emptyWorld(), 'Low', 0, 0, 1);
    const after = step(low.world, 10);
    expect(after.events.some((event) => event.type === 'trapFailed')).toBe(false);
    expect(alive(after.world, low.id)).toBe(true);
  });
});

describe('trap load (Milestone A)', () => {
  it('free fall in orbit is no load; a change of 2 m/s in one step is about 12 g', () => {
    const base = add(emptyWorld(), 'Base', 0, 1e-6);
    const before = vesselOf(base.world, base.id);
    const after = vesselOf(step(base.world).world, base.id);
    expect(stepLoadG(before, after, FIXED_DT_S, sim)).toBeLessThan(1e-3);
    const motion = after.motion as Extract<VesselState['motion'], { kind: 'physics' }>;
    const hit = { ...after, motion: { ...motion, v: { x: motion.v.x + 2, y: motion.v.y } } };
    expect(stepLoadG(before, hit, FIXED_DT_S, sim)).toBeCloseTo(120 / 9.80665, 1);
    // A hard hit: trap II (10 g) fails, trap I (15 g) holds.
    expect(overloadedTraps(before, hit, FIXED_DT_S, 0, sim)).toEqual([]);
    const big = add(emptyWorld(), 'Big', 0, 1e-3, undefined, 'penning-trap-2');
    const bigBefore = vesselOf(big.world, big.id);
    const bigAfter = vesselOf(step(big.world).world, big.id);
    const bigMotion = bigAfter.motion as Extract<VesselState['motion'], { kind: 'physics' }>;
    const bigHit = { ...bigAfter, motion: { ...bigMotion, v: { x: bigMotion.v.x + 2, y: bigMotion.v.y } } };
    expect(overloadedTraps(bigBefore, bigHit, FIXED_DT_S, 0, sim).map((trap) => trap.cause)).toEqual(['load']);
  });

  it("a decoupler's kick is given before the step and is no load: dropping a stage is safe", () => {
    const design = blueprintFromStack('Stager', [
      { id: 'core', partId: 'probe-core' },
      { id: 'trap', partId: 'penning-trap-2' },
      { id: 'cell', partId: 'battery-cell' },
      { id: 'dec', partId: 'decoupler' },
      { id: 'tank', partId: 'tank' },
      { id: 'engine', partId: 'engine-a' },
    ]);
    const spawned = spawnInFlight(emptyWorld(), design, 'cradle', { r: { x: 0, y: orbitR }, v: { x: -orbitV, y: 0 } }, 0, sim);
    let world: WorldState = { ...spawned.world, vessels: spawned.world.vessels.map((vessel) => ({ ...vessel, propellant: { ...vessel.propellant, trap: 1e-3 }, throttle: 0 })) };
    const events: SimEvent[] = [];
    for (let index = 0; index < 4; index += 1) {
      const result = stepWorld(world, [{ type: 'stage' }, { type: 'setThrottle', value: 0 }], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(events.some((event) => event.type === 'stageSeparated')).toBe(true);
    expect(events.some((event) => event.type === 'trapFailed')).toBe(false);
    expect(alive(world, spawned.vesselId)).toBe(true);
  });

  it('a vessel that crashes into the ground sets off its trap', () => {
    const spawned = spawnInFlight(emptyWorld(), holder('Faller'), 'cradle', { r: { x: 0, y: cradle.radiusM + 300 }, v: { x: 0, y: -120 } }, 0, sim);
    const world: WorldState = { ...spawned.world, vessels: spawned.world.vessels.map((vessel) => ({ ...vessel, propellant: { ...vessel.propellant, trap: 1e-6 } })) };
    let current = world;
    let failed: SimEvent | undefined;
    for (let index = 0; index < 600 && !failed; index += 1) {
      const result = stepPhysics(current, sim);
      current = result.world;
      failed = result.events.find((event) => event.type === 'trapFailed');
    }
    expect(failed).toMatchObject({ type: 'trapFailed', cause: 'destroyed', kg: 1e-6 });
    expect(alive(current, spawned.vesselId)).toBe(false);
  });
});

describe('the blast (Milestone A)', () => {
  it('reaches 10 km × ∛kg: 0.5 g reaches about 794 m', () => {
    expect(blastRadiusM(5e-4, tuning)).toBeCloseTo(793.7, 1);
  });

  it('a vessel 700 m away is destroyed, one 900 m away survives', () => {
    const a = add(emptyWorld(), 'Holder', 0, 5e-4, 1);
    const near = add(a.world, 'Near', -700, 0);
    const far = add(near.world, 'Far', 900, 0);
    const after = step(far.world);
    expect(after.events.filter((event) => event.type === 'trapFailed')).toHaveLength(1);
    expect(alive(after.world, a.id)).toBe(false);
    expect(alive(after.world, near.id)).toBe(false);
    expect(alive(after.world, far.id)).toBe(true);
    expect(after.events.filter((event) => event.type === 'destroyed').map((event) => (event as { vesselId: string }).vesselId).sort()).toEqual([a.id, near.id].sort());
  });

  it('sets off the filled traps it reaches, and their blasts reach further (the chain)', () => {
    const a = add(emptyWorld(), 'Holder', 0, 5e-4, 1);
    // 1 g reaches 1,000 m: from 700 m out it reaches the vessel 1,500 m from the first, out of the first blast's reach.
    const chained = add(a.world, 'Second', 700, 1e-3);
    const third = add(chained.world, 'Third', 1500, 0);
    const after = step(third.world);
    const failed = after.events.filter((event) => event.type === 'trapFailed');
    expect(failed.map((event) => (event as { vesselId: string }).vesselId)).toEqual([a.id, chained.id]);
    expect(failed[1]).toMatchObject({ cause: 'destroyed', kg: 1e-3 });
    expect(alive(after.world, third.id)).toBe(false);
  });

  it('without the chain the same third vessel survives', () => {
    const a = add(emptyWorld(), 'Holder', 0, 5e-4, 1);
    const empty = add(a.world, 'Second', 700, 0);
    const third = add(empty.world, 'Third', 1500, 0);
    const after = step(third.world);
    expect(alive(after.world, third.id)).toBe(true);
  });
});
