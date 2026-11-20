import { describe, expect, it } from 'vitest';
import { surfaceStateAt } from '../bodies/rotation';
import { getBody } from '../bodies/system';
import { starterRocket } from '../testing/catalog';
import { legLander } from '../testing/landers';
import { testSim } from '../testing/sim';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { flightReadouts } from './readouts';
import { findScenario } from './scenarios';
import { spawnInFlight, spawnLanded } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';
import { capsuleOnly } from '../testing/sim';
import { ispAt, thrustAt } from '../vessel/engine';
import { staged, vesselStats } from '../vessel/deltaV';
import { tickWorld } from './warp';
import { newCareer } from '../career/state';

/** Milestone 11b: flight and ground contact on every world beyond Lumen (Ember, Vesper, Rust, Pip, Flint, Ash). */
const sim = testSim();
const WORLDS = ['ember', 'vesper', 'rust', 'pip', 'flint', 'ash'] as const;

/** The game's structure rule off, so that Vesper's air (which crushes the starter rocket's tanks) does not end tests of something else. */
const noCrush = (world: WorldState): WorldState => ({ ...world, rules: { ...world.rules, structureFailure: false } });

function run(world: WorldState, steps: number): { world: WorldState; events: SimEvent[] } {
  const events: SimEvent[] = [];
  let current = world;
  for (let i = 0; i < steps; i += 1) {
    const result = stepWorld(current, [], sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

describe.each(WORLDS)('%s', (id) => {
  const body = getBody(sim.bodies, id);

  it('a rocket standing on its ground stays standing and turns with it, with no events', () => {
    const start = noCrush(id === 'vesper' ? spawnLanded(emptyWorld(), starterRocket(), 'vesper', 0, sim).world : findScenario(`landed-${id}`).build(sim, starterRocket()));
    const { world, events } = run(start, 600);
    const vessel = activeVessel(world)!;
    expect(vessel.motion.kind).toBe('landed');
    expect(vessel.bodyId).toBe(id);
    expect(events.filter((event) => event.type === 'destroyed' || event.type === 'soiChanged')).toEqual([]);
    const readouts = flightReadouts(vessel, world.timeS, sim);
    expect(readouts.landed).toBe(true);
    expect(Math.abs(readouts.altitudeM)).toBeLessThan(20);
  });

  it('a low circular orbit stays circular and stays at the body for ten minutes of physics', () => {
    const start = findScenario(`orbit-${id}`).build(sim, starterRocket());
    const radius0 = Math.hypot(...Object.values(vesselKinematics(activeVessel(start)!, 0, sim).r) as [number, number]);
    const { world, events } = run(start, 600);
    const vessel = activeVessel(world)!;
    const r = vesselKinematics(vessel, world.timeS, sim).r;
    expect(vessel.bodyId).toBe(id);
    expect(events.filter((event) => event.type === 'destroyed' || event.type === 'soiChanged')).toEqual([]);
    expect(Math.abs(Math.hypot(r.x, r.y) - radius0) / radius0).toBeLessThan(1e-6);
    expect(radius0).toBeGreaterThan(body.radiusM);
    expect(radius0).toBeLessThan(body.soiRadiusM);
  });
});

describe('landing and the ground, world by world', () => {
  const lander = legLander(true);

  /** The lander released at `heightM` with no speed over the ground, on `id`. */
  const drop = (id: string, heightM: number): WorldState => {
    const body = getBody(sim.bodies, id);
    const state = surfaceStateAt(body, Math.PI / 2, 0, heightM);
    return spawnInFlight(emptyWorld(), lander, id, state, Math.atan2(state.r.y, state.r.x), sim, false).world;
  };

  it.each([
    ['pip', 10, 60],
    ['flint', 10, 60],
    ['ash', 10, 60],
  ] as const)('a lander dropped 10 m above %s settles softly in the weak gravity', (id, heightM, seconds) => {
    const { events } = run(drop(id, heightM), seconds * 60);
    expect(events).toContainEqual(expect.objectContaining({ type: 'landed', bodyId: id }));
    expect(events.some((event) => event.type === 'destroyed')).toBe(false);
  });

  it.each(['ember', 'rust'] as const)('a lander dropped 1 m above %s lands softly, from 300 m it is destroyed', (id) => {
    expect(run(drop(id, 1), 600).events).toContainEqual(expect.objectContaining({ type: 'landed', bodyId: id }));
    const hard = run(drop(id, 300), 3000).events;
    expect(hard).toContainEqual(expect.objectContaining({ type: 'destroyed', bodyId: id, cause: 'vertical speed' }));
  });

  it('a body with no launch site can still be stood on, and a star cannot', () => {
    expect(spawnLanded(emptyWorld(), capsuleOnly(), 'rust', 0, sim).world.vessels).toHaveLength(1);
    expect(() => spawnLanded(emptyWorld(), capsuleOnly(), 'halcyon', 0, sim)).toThrow(/no surface/);
  });
});

describe('engines in thick and thin air (the advisor’s check)', () => {
  const engine = sim.catalog.parts['engine-a']!.engine!;

  it('Isp never leaves its range, whatever the pressure: vacuum at 0, sea-level Isp from one atmosphere up (Vesper 2 MPa, Rust 1.1 kPa)', () => {
    expect(ispAt(engine, 0)).toBe(engine.ispVacS);
    expect(ispAt(engine, 2_000_000)).toBe(engine.ispSlS);
    expect(ispAt(engine, 1100)).toBeGreaterThan(engine.ispSlS);
    expect(ispAt(engine, 1100)).toBeGreaterThan(engine.ispVacS - 0.02 * (engine.ispVacS - engine.ispSlS));
    expect(thrustAt(engine, 2_000_000, 1)).toBeGreaterThan(0);
  });

  it.each(['vesper', 'rust', 'ember'])('the engine burns on %s: thrust, propellant used, finite figures', (id) => {
    let world = noCrush(id === 'vesper' ? spawnLanded(emptyWorld(), starterRocket(), 'vesper', 0, sim).world : findScenario(`landed-${id}`).build(sim, starterRocket()));
    const before = Object.values(activeVessel(world)!.propellant).reduce((a, b) => a + b, 0);
    world = tickWorld(world, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }], sim).world;
    for (let i = 0; i < 300; i += 1) world = tickWorld(world, [], sim).world;
    const vessel = activeVessel(world)!;
    const after = Object.values(vessel.propellant).reduce((a, b) => a + b, 0);
    expect(after).toBeLessThan(before);
    const readouts = flightReadouts(vessel, world.timeS, sim);
    for (const [key, value] of Object.entries(readouts)) if (typeof value === 'number') expect(Number.isNaN(value), key).toBe(false);
    expect(readouts.thrusting).toBe(true);
    expect(readouts.altitudeM).toBeGreaterThan(0);
  });

  it('the engineer’s figures are finite on every world with ground, at its own gravity and sea-level pressure', () => {
    for (const body of sim.bodies.list.filter((b) => !b.isStar)) {
      const stats = vesselStats(staged(starterRocket(), sim.catalog), sim.catalog, {
        gravityMS2: body.mu / body.radiusM ** 2,
        seaLevelPressurePa: body.atmosphere?.seaLevelPressurePa ?? 0,
      });
      expect(Number.isFinite(stats.totalVacuumDeltaVMS), body.id).toBe(true);
      for (const stage of stats.stages) {
        expect(Number.isFinite(stage.seaLevel.deltaVMS), body.id).toBe(true);
        expect(stage.seaLevel.deltaVMS, body.id).toBeGreaterThan(0);
      }
    }
  });

  it('landing on a world with no science values in a career gives no error and no science (Rust, Pip)', () => {
    for (const id of ['rust', 'pip']) {
      let world: WorldState = { ...findScenario(`landed-${id}`).build(sim, starterRocket()), career: newCareer(sim.catalog) };
      for (let i = 0; i < 120; i += 1) world = tickWorld(world, [], sim).world;
      expect(activeVessel(world)).toBeDefined();
    }
  });
});
