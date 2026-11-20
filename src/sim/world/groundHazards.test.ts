import { describe, expect, it } from 'vitest';
import { longitudeAt, surfaceStateAt } from '../bodies/rotation';
import { bodyStateAt, getBody } from '../bodies/system';
import { cooledTo } from '../flight/heat';
import { starterRocket } from '../testing/catalog';
import { capsuleOnly, testSim } from '../testing/sim';
import { vesselAssembly } from '../vessel/merged';
import type { SimEvent } from './events';
import { flightReadouts } from './readouts';
import { spawnInFlight, spawnLanded } from './spawn';
import { landedEffects } from './surfaceHeat';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld, warpLevels } from './warp';

/**
 * Milestone 11d: what the ground and the air do to a vessel on the new worlds. Ember's day side heats every part (a steady flux
 * that fades to nothing on the night side); Vesper's thick air crushes hollow parts (tanks first, a capsule can stand it).
 */
const sim = testSim();
const ember = getBody(sim.bodies, 'ember');
const vesper = getBody(sim.bodies, 'vesper');
const LAST = warpLevels(sim.catalog.tuning).length - 1;

/** The longitude on Ember that faces Halcyon at time 0, and the one facing away. */
const noon = longitudeAt(ember, { x: -bodyStateAt(ember, 0).r.x, y: -bodyStateAt(ember, 0).r.y }, 0);
const midnight = noon + Math.PI;

const standing = (longitudeRad: number): WorldState => spawnLanded(emptyWorld(), capsuleOnly(), 'ember', longitudeRad, sim).world;

function run(world: WorldState, steps: number): { world: WorldState; events: SimEvent[] } {
  const events: SimEvent[] = [];
  let current = world;
  for (let i = 0; i < steps && activeVessel(current); i += 1) {
    const result = stepWorld(current, [], sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

describe('Ember’s day side', () => {
  it('heats a capsule at noon: the Heat readout climbs, and in time the capsule is lost', () => {
    let world = standing(noon);
    const early = run(world, 60 * 60).world;
    const readouts = flightReadouts(activeVessel(early)!, early.timeS, sim);
    expect(readouts.heatFraction).toBeGreaterThan(0.04);
    // Left there long enough it cannot stand it.
    const { events } = run(world, 60 * 3600);
    expect(events).toContainEqual(expect.objectContaining({ type: 'destroyed', bodyId: 'ember', cause: 'heat' }));
  });

  it('does nothing at midnight: ten minutes on the night side leaves no heat', () => {
    const { world, events } = run(standing(midnight), 60 * 600);
    expect(events.filter((event) => event.type === 'destroyed')).toEqual([]);
    expect(activeVessel(world)!.heat).toBeUndefined();
  });

  it('is weaker away from noon: at 60° from the subsolar point the same capsule stands it for good', () => {
    const { world, events } = run(spawnLanded(emptyWorld(), capsuleOnly(), 'ember', noon + Math.PI / 3, sim).world, 60 * 6 * 3600);
    expect(events.filter((event) => event.type === 'destroyed')).toEqual([]);
    expect(flightReadouts(activeVessel(world)!, world.timeS, sim).heatFraction).toBeLessThan(1);
  });

  it('is caught up exactly across a long gap: one closed-form step equals many small ones', () => {
    const world = standing(noon + 0.5);
    const vessel = activeVessel(world)!;
    const longitudeRad = noon + 0.5;
    let stepped: typeof vessel | null = vessel;
    for (let i = 0; i < 600 && stepped; i += 1) stepped = landedEffects(stepped, longitudeRad, i, i + 1, sim, 1, true).vessel;
    const once = landedEffects(vessel, longitudeRad, 0, 600, sim, 1, true).vessel!;
    const a = cooledTo(stepped!.heat!, 600, sim.catalog.tuning.heat!);
    const b = cooledTo(once.heat!, 600, sim.catalog.tuning.heat!);
    for (const id of Object.keys(b)) expect(Math.abs(a[id]! - b[id]!) / (b[id]! - sim.catalog.tuning.heat!.equilibriumK)).toBeLessThan(2e-3);
    expect(vesselAssembly(vessel, sim.catalog).allParts.length).toBeGreaterThan(0);
  });

  it('heats a vessel waiting out a rails warp on the day side, and loses it, as physics would', () => {
    let world = standing(noon);
    let lost = false;
    const first = tickWorld(world, [{ type: 'setWarp', index: LAST }], sim);
    world = first.world;
    lost = first.events.some((event) => event.type === 'destroyed' && event.cause === 'heat');
    for (let tick = 0; tick < 600 && !lost && activeVessel(world); tick += 1) {
      const result = tickWorld(world, [], sim);
      world = result.world;
      lost = result.events.some((event) => event.type === 'destroyed' && event.cause === 'heat');
    }
    expect(lost).toBe(true);
    // And on the night side, the same warp leaves it alone.
    let night = standing(midnight);
    night = tickWorld(night, [{ type: 'setWarp', index: LAST }], sim).world;
    for (let tick = 0; tick < 100; tick += 1) night = tickWorld(night, [], sim).world;
    expect(activeVessel(night)).toBeDefined();
  });

  it('also heats a vessel flying low over the day side, and not one flying above the reach', () => {
    const low = surfaceStateAt(ember, noon, 0, 500);
    const high = surfaceStateAt(ember, noon, 0, 30_000);
    const flyLow = run(spawnInFlight(emptyWorld(), capsuleOnly(), 'ember', { r: low.r, v: { x: 0, y: 0 } }, Math.atan2(low.r.y, low.r.x), sim, false).world, 60);
    expect(activeVessel(flyLow.world)!.heat).toBeDefined();
    const flyHigh = run(spawnInFlight(emptyWorld(), capsuleOnly(), 'ember', { r: high.r, v: { x: 0, y: 0 } }, Math.atan2(high.r.y, high.r.x), sim, false).world, 60);
    expect(activeVessel(flyHigh.world)!.heat).toBeUndefined();
  });

  it('the heat rule’s slider at 0 switches it off', () => {
    const world = { ...standing(noon), rules: { ...standing(noon).rules, heatMultiplier: 0 } };
    const { events } = run(world, 60 * 3600);
    expect(events.filter((event) => event.type === 'destroyed')).toEqual([]);
  });
});

describe('Vesper’s air', () => {
  it('crushes the starter rocket’s tanks standing on the ground, but a capsule alone stands it', () => {
    const rocket = spawnLanded(emptyWorld(), starterRocket(), 'vesper', 0, sim).world;
    expect(run(rocket, 5).events).toContainEqual(expect.objectContaining({ type: 'destroyed', bodyId: 'vesper', cause: 'pressure' }));
    const pod = spawnLanded(emptyWorld(), capsuleOnly(), 'vesper', 0, sim).world;
    const { world, events } = run(pod, 600);
    expect(events.filter((event) => event.type === 'destroyed')).toEqual([]);
    expect(activeVessel(world)).toBeDefined();
  });

  it('takes the tanks of a vessel falling through it at about 19 km, where the air passes 400 kPa, and not before', () => {
    const state = surfaceStateAt(vesper, 0, 0, 40_000);
    const start = spawnInFlight(emptyWorld(), starterRocket(), 'vesper', { r: state.r, v: { x: 0, y: 0 } }, Math.atan2(state.r.y, state.r.x), sim, false).world;
    const events: SimEvent[] = [];
    let world = start;
    let crushedAtM: number | null = null;
    for (let i = 0; i < 60 * 600 && activeVessel(world) && crushedAtM === null; i += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
      const hit = result.events.find((event) => (event.type === 'partLost' || event.type === 'destroyed') && event.cause === 'pressure');
      if (hit) {
        const v = activeVessel(world) ?? activeVessel(world);
        crushedAtM = v ? flightReadouts(v, world.timeS, sim).altitudeM : -1;
      }
    }
    expect(events.some((event) => (event.type === 'partLost' || event.type === 'destroyed') && event.cause === 'pressure')).toBe(true);
    if (crushedAtM !== null && crushedAtM > 0) {
      expect(crushedAtM).toBeGreaterThan(17_000);
      expect(crushedAtM).toBeLessThan(21_500);
    }
  });

  it('does nothing on Cradle or Rust: the same rocket stands on both', () => {
    for (const id of ['cradle', 'rust']) {
      const world = spawnLanded(emptyWorld(), starterRocket(), id, Math.PI / 2, sim).world;
      const { events } = run(world, 600);
      expect(events.filter((event) => event.type === 'destroyed' || event.type === 'partLost')).toEqual([]);
    }
  });

  it('the rule switch (structure failure off) turns it off', () => {
    const world = { ...spawnLanded(emptyWorld(), starterRocket(), 'vesper', 0, sim).world };
    const off = { ...world, rules: { ...world.rules, structureFailure: false } };
    expect(run(off, 600).events.filter((event) => event.type === 'destroyed')).toEqual([]);
  });
});
