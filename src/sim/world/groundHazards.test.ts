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
  }, 30_000); // 21,600 s of 60 Hz physics: slow enough to pass 5 s when the whole suite runs at once.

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

  it('under rails warp on the day side, warp stops before the heat can destroy the vessel; the same at the night side runs on', () => {
    let world = standing(noon);
    const stops: SimEvent[] = [];
    const first = tickWorld(world, [{ type: 'setWarp', index: LAST }], sim);
    world = first.world;
    stops.push(...first.events);
    for (let tick = 0; tick < 2000 && activeVessel(world) && world.warpIndex > 0; tick += 1) {
      const result = tickWorld(world, [], sim);
      world = result.world;
      stops.push(...result.events);
    }
    expect(stops).toContainEqual(expect.objectContaining({ type: 'warpStopped', reason: 'heat' }));
    expect(stops.some((event) => event.type === 'destroyed')).toBe(false);
    expect(activeVessel(world)).toBeDefined();
    expect(world.warpIndex).toBe(0);
    // It stopped close to the limit: the Heat row is nearly full.
    expect(flightReadouts(activeVessel(world)!, world.timeS, sim).heatFraction).toBeGreaterThan(0.9);
    let night = standing(midnight);
    night = tickWorld(night, [{ type: 'setWarp', index: LAST }], sim).world;
    const nightEvents: SimEvent[] = [];
    for (let tick = 0; tick < 100; tick += 1) {
      const result = tickWorld(night, [], sim);
      night = result.world;
      nightEvents.push(...result.events);
    }
    expect(activeVessel(night)).toBeDefined();
    expect(nightEvents.some((event) => event.type === 'warpStopped')).toBe(false);
    // It runs on at rails warp. The fastest levels (10⁷ and 10⁸ ×, added for the stars) would step past a whole Ember day in a
    // tick, so warp holds at most 10⁶ × here, where it can still stop before noon's heat.
    expect(warpLevels(sim.catalog.tuning)[night.warpIndex]).toBeGreaterThanOrEqual(1_000_000);
  });

  it('a descent over noon ends the same way in physics and on rails: both meet the hot zone over noon, and warp stops at its edge', () => {
    // An orbit with a periapsis of 5 km and an apoapsis of 60 km, starting at the apoapsis above midnight, so the periapsis is over noon.
    const start = surfaceStateAt(ember, midnight, 0, 0);
    const apo = ember.radiusM + 60_000;
    const peri = ember.radiusM + 5_000;
    const a = (apo + peri) / 2;
    const vApo = Math.sqrt(ember.mu * (2 / apo - 1 / a));
    const up = { x: start.r.x / ember.radiusM, y: start.r.y / ember.radiusM };
    const state = { r: { x: up.x * apo, y: up.y * apo }, v: { x: up.y * vApo, y: -up.x * vApo } };
    const spawned = spawnInFlight(emptyWorld(), capsuleOnly(), 'ember', state, 0, sim).world;
    let rails = tickWorld(spawned, [{ type: 'setWarp', index: LAST }], sim);
    const railsEvents = [...rails.events];
    let railsWorld = rails.world;
    for (let tick = 0; tick < 3000 && railsWorld.warpIndex > 0; tick += 1) {
      rails = tickWorld(railsWorld, [], sim);
      railsWorld = rails.world;
      railsEvents.push(...rails.events);
    }
    expect(railsEvents).toContainEqual(expect.objectContaining({ type: 'warpStopped', reason: 'heat' }));
    const stoppedAt = flightReadouts(activeVessel(railsWorld)!, railsWorld.timeS, sim).altitudeM;
    expect(stoppedAt).toBeGreaterThan(19_000);
    expect(stoppedAt).toBeLessThan(60_000);
    // The same orbit flown in physics heats the vessel only from the same place: nothing before the zone's edge, something after.
    let world = spawned;
    let firstHeatAltitudeM = Infinity;
    for (let i = 0; i < 60 * 3000 && activeVessel(world) && firstHeatAltitudeM === Infinity; i += 1) {
      world = stepWorld(world, [], sim).world;
      const vessel = activeVessel(world);
      if (vessel?.heat) firstHeatAltitudeM = flightReadouts(vessel, world.timeS, sim).altitudeM;
    }
    expect(firstHeatAltitudeM).toBeLessThanOrEqual(20_000);
    expect(firstHeatAltitudeM).toBeGreaterThan(19_000 - 1500);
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
  it('no longer crushes anything on Vesper (2026-12-13): the starter rocket stands on its ground', () => {
    const rocket = spawnLanded(emptyWorld(), starterRocket(), 'vesper', 0, sim).world;
    const { world, events } = run(rocket, 600);
    expect(events.filter((event) => (event.type === 'destroyed' || event.type === 'partLost') && event.cause === 'pressure')).toEqual([]);
    expect(activeVessel(world)).toBeDefined();
  });

  it('a gas giant still crushes: a vessel sinking below Tempest’s cloud tops loses its tanks once the air passes 400 kPa', () => {
    const tempest = getBody(sim.bodies, 'tempest');
    const state = surfaceStateAt(tempest, 0, 0, 2_000);
    const start = spawnInFlight(emptyWorld(), starterRocket(), 'tempest', { r: state.r, v: { x: 0, y: 0 } }, Math.atan2(state.r.y, state.r.x), sim, false).world;
    let world = start;
    let hit: SimEvent | undefined;
    for (let i = 0; i < 60 * 900 && activeVessel(world) && !hit; i += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      hit = result.events.find((event) => (event.type === 'partLost' || event.type === 'destroyed') && event.cause === 'pressure');
    }
    expect(hit).toBeDefined();
    if (hit?.type === 'partLost') expect(hit.partId).toBeDefined();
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
    // (Vesper no longer crushes at all; kept as a check that nothing else destroys a vessel standing there.)
    const off = { ...world, rules: { ...world.rules, structureFailure: false } };
    expect(run(off, 600).events.filter((event) => event.type === 'destroyed')).toEqual([]);
  });
});
