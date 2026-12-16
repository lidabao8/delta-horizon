import { describe, expect, it } from 'vitest';
import { G0_MS2 } from '../constants';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket, stack } from '../testing/designs';
import { simWithRootBody } from '../testing/sim';
import { spawnInFlight } from '../world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { stepWorld } from '../world/step';
import type { SimEvent } from '../world/events';
import { assemble, fullPropellant, type Assembly } from './assemble';
import { feedPlan, fireableEngines, tankDropStage } from './feed';
import { massProps } from './massProps';
import { autoStage, feedingTanks } from './staging';

/** Milestone 3, step 3: several engines, feed pools, crossfeed and drain order. */

const catalog = testCatalog();
const ids = (parts: readonly { instanceId: string }[]) => parts.map((part) => part.instanceId);
const staged = (blueprint: Blueprint): Assembly => assemble(autoStage(blueprint, catalog), catalog);
const tiersOf = (assembly: Assembly, propellant = fullPropellant(assembly)) =>
  Object.fromEntries(feedPlan(assembly, propellant).engines.map((engine) => [engine.part.instanceId, ids(engine.tier)]));

describe('the feed plan', () => {
  it('gives a stack one engine drawing on the tanks above it up to the decoupler, in the old order', () => {
    const threeTanks = stack('Three', [
      ['capsule', 'capsule'],
      ['upper', 'tank', { diameterM: 1.25, lengthM: 1 }],
      ['upper-engine', 'engine-a'],
      ['decoupler', 'decoupler'],
      ['a', 'tank', { diameterM: 1.25, lengthM: 1 }],
      ['b', 'tank', { diameterM: 1, lengthM: 2 }],
      ['c', 'tank', { diameterM: 1.25, lengthM: 1.5 }],
      ['engine', 'engine-a'],
    ]);
    for (const blueprint of [starterRocket(), threeTanks]) {
      const assembly = staged(blueprint);
      // 2026-12-16: every engine can fire, the ones above a decoupler too (their exhaust heats it); the bottom one is among them.
      expect(fireableEngines(assembly).map((engine) => engine.part.instanceId)).toContain(assembly.core.at(-1)!.instanceId);
      const plan = feedPlan(assembly, fullPropellant(assembly));
      // One pool per stage's engine now; the bottom engine's pool is the tanks above it up to the decoupler.
      const bottom = plan.engines.find((engine) => engine.part.instanceId === assembly.core.at(-1)!.instanceId)!;
      expect(ids(plan.pools[bottom.pool!]!.tanks)).toEqual(ids(feedingTanks(assembly)));
    }
    expect(ids(feedingTanks(staged(threeTanks)))).toEqual(['c', 'b', 'a']);
  });

  it('without crossfeed, each booster engine draws on its own tank and the core on the core', () => {
    const assembly = staged(boosterRocket());
    expect(tiersOf(assembly)).toEqual({ engine: ['core'], 'be-l': ['bt-l'], 'be-r': ['bt-r'] });
    expect(feedPlan(assembly, fullPropellant(assembly)).pools).toHaveLength(3);
  });

  it('with crossfeed, every engine draws on the boosters first, as one pool; then the core on its own', () => {
    const assembly = staged(boosterRocket({ crossfeed: true }));
    expect(tankDropStage(assembly, 'bt-l')).toBe(1);
    expect(tankDropStage(assembly, 'core')).toBe(Infinity);
    expect(tiersOf(assembly)).toEqual({ engine: ['bt-l', 'bt-r'], 'be-l': ['bt-l'], 'be-r': ['bt-r'] });
    const plan = feedPlan(assembly, fullPropellant(assembly));
    expect(plan.pools).toHaveLength(1);
    expect(plan.engines.map((engine) => engine.pool)).toEqual([0, 0, 0]);
    // Once the boosters are dry, the core engine moves on to the core tank; the booster engines have nothing.
    const dry = { ...fullPropellant(assembly), 'bt-l': 0, 'bt-r': 0 };
    expect(tiersOf(assembly, dry)).toEqual({ engine: ['core'], 'be-l': [], 'be-r': [] });
  });

  it('drains the boosters first under a two-stage core too: side rings drop before the core’s first decoupler', () => {
    const blueprint = autoStage(boosterRocket({ crossfeed: true, upperStage: true }), catalog);
    const stage = (id: string) => blueprint.parts.find((part) => part.id === id)!.stage;
    expect([stage('engine'), stage('be-l'), stage('be-r')]).toEqual([0, 0, 0]);
    expect([stage('rd-l'), stage('rd-r')]).toEqual([1, 1]);
    expect([stage('decoupler'), stage('upper-engine')]).toEqual([2, 2]);
    const assembly = assemble(blueprint, catalog);
    expect(tankDropStage(assembly, 'core')).toBe(2);
    expect(tiersOf(assembly)['engine']).toEqual(['bt-l', 'bt-r']);
    // 2026-12-16: the upper stage's engine has the decoupler below it, and can fire anyway (into it).
    expect(fireableEngines(assembly).map((engine) => engine.part.instanceId)).toEqual(['upper-engine', 'engine', 'be-l', 'be-r']);
  });

  it('lets crossfeed flow inward only: a booster engine never reaches the core', () => {
    const assembly = staged(boosterRocket({ crossfeed: true }));
    const reach = (id: string) => ids(fireableEngines(assembly).find((engine) => engine.part.instanceId === id)!.reach);
    expect(reach('be-l')).toEqual(['bt-l']);
    expect(reach('engine')).toEqual(['core', 'bt-l', 'bt-r']);
  });
});

describe('burning several engines', () => {
  const noGravity = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
  const isp = 320;
  /** What one Engine A burns in one step (kg). */
  const stepFlowKg = 400_000 / (isp * G0_MS2) / 60;

  /** A rocket floating in empty space, nose up (+y), its first stage lit and the throttle full. */
  function floating(blueprint: Blueprint): WorldState {
    let world = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: 0, y: 1e7 }, v: { x: 0, y: 0 } }, Math.PI / 2, noGravity, true).world;
    world = { ...world, vessels: [{ ...activeVessel(world)!, sasMode: 'off' }] };
    return stepWorld(world, [{ type: 'setThrottle', value: 1 }], noGravity).world;
  }

  /** Burns until every engine is out (or `until` says stop), returning the events. */
  function burn(world: WorldState, until: (world: WorldState) => boolean = () => false): { world: WorldState; events: SimEvent[] } {
    const events: SimEvent[] = [];
    for (let step = 0; step < 60 * 400; step += 1) {
      const result = stepWorld(world, [], noGravity);
      world = result.world;
      events.push(...result.events);
      const vessel = activeVessel(world)!;
      if (until(world) || Object.values(vessel.propellant).every((kg) => kg === 0)) break;
    }
    return { world, events };
  }

  const speedOf = (world: WorldState) => {
    const motion = activeVessel(world)!.motion;
    return motion.kind === 'physics' ? Math.hypot(motion.v.x, motion.v.y) : NaN;
  };

  it.each([false, true])('reaches the rocket-equation Δv with three engines (crossfeed %s)', (crossfeed) => {
    const blueprint = boosterRocket({ crossfeed });
    const start = floating(blueprint);
    const assembly = assemble(activeVessel(start)!.blueprint, catalog);
    const m0 = massProps(assembly, fullPropellant(assembly)).massKg;
    const mf = massProps(assembly, {}).massKg;
    const { world } = burn(start);
    // Every engine is Engine A, so in vacuum one Isp covers the whole burn, whichever tanks feed whom.
    const expected = isp * G0_MS2 * Math.log(m0 / mf);
    expect(Math.abs(speedOf(world) - expected) / expected).toBeLessThan(1e-6);
  });

  it('with crossfeed, the core tank is still full when the boosters run dry', () => {
    const { world, events } = burn(floating(boosterRocket({ crossfeed: true })), (w) => activeVessel(w)!.propellant['bt-l'] === 0);
    const vessel = activeVessel(world)!;
    expect(vessel.propellant['bt-r']).toBe(0);
    // Full until the boosters ran dry; the core engine went on to it only for the rest of that step.
    const coreFull = fullPropellant(assemble(vessel.blueprint, catalog))['core']!;
    expect(coreFull - vessel.propellant['core']!).toBeGreaterThan(0);
    expect(coreFull - vessel.propellant['core']!).toBeLessThan(stepFlowKg);
    // The two booster engines go out together; the core engine carries on, on its own tank.
    const outs = events.filter((event) => event.type === 'engineBurnout');
    expect(outs).toHaveLength(1);
    expect([...(outs[0] as { engineIds: readonly string[] }).engineIds].sort()).toEqual(['be-l', 'be-r']);
  });

  it('without crossfeed, each engine empties only its own tank', () => {
    const { world } = burn(floating(boosterRocket()), (w) => activeVessel(w)!.propellant['bt-l'] === 0);
    const vessel = activeVessel(world)!;
    const full = fullPropellant(assemble(vessel.blueprint, catalog));
    expect(vessel.propellant['bt-r']).toBe(0);
    // The core engine burned as long as the boosters did (to within the step they ran dry in), at the same flow,
    // from the core tank alone.
    expect(full['core']! - full['bt-l']! - vessel.propellant['core']!).toBeGreaterThanOrEqual(0);
    expect(full['core']! - full['bt-l']! - vessel.propellant['core']!).toBeLessThan(stepFlowKg);
  });

  it('splits a step where one pool runs dry, conserving propellant', () => {
    const start = floating(boosterRocket());
    const flow = 400_000 / (isp * G0_MS2);
    // Leave the boosters a third of a step's worth.
    const third = (flow / 60) / 3;
    const vessel = activeVessel(start)!;
    const world = { ...start, vessels: [{ ...vessel, propellant: { ...vessel.propellant, 'bt-l': third, 'bt-r': third } }] };
    const { world: after, events } = { ...stepWorld(world, [], noGravity) };
    const next = activeVessel(after)!;
    expect(next.propellant['bt-l']).toBe(0);
    expect(next.propellant['bt-r']).toBe(0);
    expect((vessel.propellant['core']! - next.propellant['core']!) / (flow / 60)).toBeCloseTo(1, 9);
    // Both booster engines go out at the same instant: one event names them both.
    expect(events.filter((event) => event.type === 'engineBurnout')).toHaveLength(1);
    expect((events.find((event) => event.type === 'engineBurnout') as { timeS: number }).timeS - world.timeS).toBeCloseTo(1 / 180, 9);
  });

  it('a mirrored pair does not turn the vessel at all', () => {
    let world = floating(boosterRocket({ crossfeed: true }));
    for (let step = 0; step < 60 * 30; step += 1) {
      world = stepWorld(world, [], noGravity).world;
      const vessel = activeVessel(world)!;
      expect(vessel.angularRateRadS).toBe(0);
      expect(vessel.angleRad).toBe(Math.PI / 2);
    }
  });

  it('a booster on the left alone swings the nose to the right, at the hand-worked rate', () => {
    const start = floating(boosterRocket({ sides: ['left'] }));
    const vessel = activeVessel(start)!;
    const assembly = assemble(vessel.blueprint, catalog);
    const props = massProps(assembly, vessel.propellant);
    const booster = assembly.allParts.find((part) => part.instanceId === 'be-l')!;
    // Both engines push 400 kN in vacuum: the booster's line is to the left of the centre of mass, the core's to the right.
    const torqueNm = -400_000 * (booster.acrossM - props.comAcrossM) - 400_000 * (0 - props.comAcrossM);
    const expected = torqueNm / props.inertiaKgM2;
    expect(expected).toBeLessThan(0);
    // `floating` has already burned one step; the next one adds the same turn rate again.
    const after = activeVessel(stepWorld(start, [], noGravity).world)!;
    expect((after.angularRateRadS - vessel.angularRateRadS) / (1 / 60) / expected).toBeCloseTo(1, 2);
    expect(after.angleRad).toBeLessThan(Math.PI / 2);
  });
});
