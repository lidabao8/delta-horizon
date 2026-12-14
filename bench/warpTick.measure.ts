import { it } from 'vitest';
import { parseBlueprint, type Blueprint } from '../src/sim/data/blueprintSchema';
import { starterRocket } from '../src/sim/testing/catalog';
import { testSim } from '../src/sim/testing/sim';
import { designIssues } from '../src/sim/vessel/blueprint';
import type { Command } from '../src/sim/world/commands';
import type { SimContext } from '../src/sim/world/context';
import { findScenario } from '../src/sim/world/scenarios';
import { spawnInFlight, spawnOnPad } from '../src/sim/world/spawn';
import { toRails } from '../src/sim/world/rails';
import { activeVessel, emptyWorld, type WorldState } from '../src/sim/world/state';
import { tickWorld, warpLevels } from '../src/sim/world/warp';

/**
 * Milestone 4 step B4: what one loop tick costs at physics warp of 1, 4, 8
 * and 16 steps per tick, on busy scenes, with step B5's checks after every
 * step above 4×. Reports the median, 99th percentile and worst tick in
 * milliseconds. A frame at 60 Hz has 16.7 ms for everything (sim, drawing,
 * HUD); the sim's share should leave most of it free.
 */

const sim: SimContext = testSim();
const LEVEL_INDEX: Record<number, number> = { 1: 0, 4: 3, 8: 4, 16: 5 };

/** A booster rocket of about thirty parts: a two-stage core with four stacked tanks and two pairs of boosters with stacked tanks. */
function thirtyPartRocket(): Blueprint {
  const parts: Record<string, unknown>[] = [
    { id: 'capsule', partId: 'capsule', attachedTo: null },
    { id: 'upper-tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
    { id: 'upper-engine', partId: 'engine-a', params: { thrustLimit: 0.5 }, attachedTo: { instanceId: 'upper-tank', node: 'bottom' } },
    { id: 'decoupler', partId: 'decoupler', attachedTo: { instanceId: 'upper-engine', node: 'bottom' } },
  ];
  let above = 'decoupler';
  for (let i = 0; i < 4; i += 1) {
    parts.push({ id: `core-${i}`, partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: above, node: 'bottom' } });
    above = `core-${i}`;
  }
  parts.push({ id: 'engine', partId: 'engine-a', attachedTo: { instanceId: above, node: 'bottom' } });
  for (const [pair, coreTank, alongM] of [['a', 'core-0', 0.2], ['b', 'core-2', 1.5]] as const) {
    for (const [s, o, side] of [['l', 'r', 'left'], ['r', 'l', 'right']] as const) {
      const id = (name: string, x = s) => `${pair}${name}-${x}`;
      parts.push(
        { id: id('rd'), partId: 'radial-decoupler', mirror: id('rd', o), attachedTo: { instanceId: coreTank, node: side, alongM } },
        { id: id('t1'), partId: 'tank', mirror: id('t1', o), params: { diameterM: 1, lengthM: 1 }, attachedTo: { instanceId: id('rd'), node: side } },
        { id: id('t2'), partId: 'tank', mirror: id('t2', o), params: { diameterM: 1, lengthM: 1 }, attachedTo: { instanceId: id('t1'), node: 'bottom' } },
        { id: id('e'), partId: 'engine-a', mirror: id('e', o), attachedTo: { instanceId: id('t2'), node: 'bottom' } },
        { id: id('nc'), partId: 'nose-cone', mirror: id('nc', o), attachedTo: { instanceId: id('t1'), node: 'top' } },
      );
    }
  }
  return parseBlueprint({ formatVersion: 2, name: 'Thirty parts', parts }, 'bench');
}

/** Ticks a world with the given commands on the first tick. */
function fly(world: WorldState, ticks: number, first: Command[] = [], each: (world: WorldState) => Command[] = () => []): WorldState {
  let current = world;
  for (let tick = 0; tick < ticks; tick += 1) current = tickWorld(current, [...(tick === 0 ? first : []), ...each(current)], sim).world;
  return current;
}

/** The scenes measured, each prepared to the moment worth timing. */
function scenes(): { name: string; world: WorldState }[] {
  const rocket = thirtyPartRocket();
  const issues = designIssues(rocket, sim.catalog);
  if (issues.length > 0) throw new Error(`The thirty-part rocket is not a valid design: ${issues.join('; ')}`);
  // Lit and climbing; the first press drops nothing, the boosters' tanks run dry, the next press drops a pair.
  let boosted = fly(spawnOnPad(emptyWorld(), rocket, 'cradle', sim).world, 1, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }]);
  boosted = fly(boosted, 60 * 25);
  boosted = fly(boosted, 1, [{ type: 'stage' }]);
  boosted = fly(boosted, 60 * 2);
  // Engines may not burn above 4× (step B5): coast with the throttle closed, the dropped boosters still near.
  boosted = fly(boosted, 1, [{ type: 'setThrottle', value: 0 }]);
  return [
    { name: 'Many flights (crowd)', world: findScenario('crowd').build(sim, starterRocket()) },
    { name: `${rocket.parts.length}-part booster rocket in the air, boosters dropped nearby (${boosted.vessels.length} vessels)`, world: boosted },
    { name: 'Parachute descent', world: fly(findScenario('falling').build(sim, starterRocket()), 1, [{ type: 'stage' }, { type: 'stage' }, { type: 'stage' }]) },
  ];
}

const percentile = (sorted: readonly number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;

it('measures what a warp tick costs', () => {
  const rows: Record<string, string | number>[] = [];
  for (const scene of scenes()) {
    for (const steps of [1, 4, 8, 16]) {
      // Warm up, then time each tick.
      // The level is set again before every tick, so the measurement stays at it even where the B5 rules would
      // drop to 4× (the parachute scene, near the ground); the per-step checks are timed with it.
      const at = (world: WorldState): WorldState => ({ ...world, warpIndex: LEVEL_INDEX[steps]! });
      let world: WorldState = at(scene.world);
      for (let i = 0; i < 30; i += 1) world = tickWorld(at(world), [], sim).world;
      const times: number[] = [];
      for (let i = 0; i < 300 && activeVessel(world); i += 1) {
        const ready = at(world);
        const start = performance.now();
        world = tickWorld(ready, [], sim).world;
        times.push(performance.now() - start);
      }
      const sorted = [...times].sort((a, b) => a - b);
      rows.push({
        scene: scene.name,
        'steps per tick': steps,
        ticks: times.length,
        'median ms': Number(percentile(sorted, 0.5).toFixed(3)),
        'p99 ms': Number(percentile(sorted, 0.99).toFixed(3)),
        'worst ms': Number(sorted[sorted.length - 1]!.toFixed(3)),
        'per step µs': Number(((percentile(sorted, 0.5) / steps) * 1000).toFixed(1)),
      });
    }
  }
  console.table(rows);
});

/**
 * Milestone N step N4: a tick at the deep warp levels (10⁷×, 10⁸×), with the flown vessel coasting between the stars and fleets
 * left at home: every vessel of the crowd, rendezvous, relay and transfer scenes, on rails. Budget: under 5 ms a tick.
 */
it('measures a deep warp tick between the stars', () => {
  const rows: Record<string, string | number>[] = [];
  let fleet: WorldState = emptyWorld();
  for (const id of ['crowd', 'rendezvous', 'relay-pair', 'transfer', 'transfer-rust', 'low-orbit', 'probe-sun']) {
    const world = findScenario(id).build(sim, starterRocket());
    fleet = { ...fleet, vessels: [...fleet.vessels, ...world.vessels.map((vessel, index) => ({ ...vessel, id: `${id}-${index}` }))] };
  }
  const away = spawnInFlight(fleet, starterRocket(), 'neighborhood', { r: { x: 2.2e12, y: 1e11 }, v: { x: 1.6e6, y: 1.2e6 } }, 0, sim).world;
  const railed: WorldState = { ...away, vessels: away.vessels.map((vessel) => toRails(vessel, away.timeS)) };
  for (const factor of [1e7, 1e8]) {
    const index = warpLevels(sim.catalog.tuning).indexOf(factor);
    let world = tickWorld(railed, [{ type: 'setWarp', index }], sim).world;
    if (world.warpIndex !== index) throw new Error('the deep level was not offered');
    for (let i = 0; i < 30; i += 1) world = tickWorld(world, [], sim).world;
    const times: number[] = [];
    const startS = world.timeS;
    for (let i = 0; i < 300; i += 1) {
      const start = performance.now();
      world = tickWorld(world, [], sim).world;
      times.push(performance.now() - start);
    }
    const sorted = [...times].sort((a, b) => a - b);
    rows.push({
      scene: `${world.vessels.length} vessels, the flown one between the stars`,
      factor,
      'median ms': Number(percentile(sorted, 0.5).toFixed(3)),
      'p99 ms': Number(percentile(sorted, 0.99).toFixed(3)),
      'worst ms': Number(sorted[sorted.length - 1]!.toFixed(3)),
      'share of full span': Number(((world.timeS - startS) / ((300 * factor) / 60)).toFixed(4)),
    });
  }
  console.table(rows);
});

/**
 * Milestone R step R6: a burn-warp tick between the stars at 10⁷× and 10⁸×, a fusion torch burning prograde from 0.02c. With
 * infinite propellant the steps are up to a day long; with a real tank the 1%-of-mass rule shortens them (and the tick then
 * covers less time than asked) and the torch, burning 13 kg/s, runs dry within a few ticks. Budget: under 5 ms a tick.
 */
it('measures a burn warp tick between the stars', () => {
  const rows: Record<string, string | number>[] = [];
  const blueprint = parseBlueprint(
    {
      formatVersion: 2,
      name: 'Torch',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'tank', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'engine', partId: 'fusion-torch', attachedTo: { instanceId: 'tank', node: 'bottom' } },
        ...Array.from({ length: 10 }, (_, index) => ({ id: `radiator-${index}`, partId: 'radiator', attachedTo: { instanceId: 'tank', node: index % 2 === 0 ? 'left' : 'right', alongM: 0.4 + Math.floor(index / 2) * 0.8 } })),
      ],
    },
    'bench',
  );
  const levels = warpLevels(sim.catalog.tuning);
  for (const infinite of [true, false]) {
    for (const index of [levels.length - 2, levels.length - 1]) {
      let world = spawnInFlight(emptyWorld(), blueprint, 'neighborhood', { r: { x: 1.5e15, y: 4e15 }, v: { x: 0.02 * 299_792_458, y: 0 } }, 0, sim).world;
      const vessel = world.vessels[0]!;
      const panels = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`radiator-${i}`, { out: true, atS: -1000 }]));
      world = { ...world, rules: { ...world.rules, ...(infinite ? { infinitePropellant: true as const } : {}) }, vessels: [{ ...vessel, panels, fusion: { engine: { status: 'hot' as const, litAtS: -1000, share: 1 } } }] };
      world = fly(world, 1, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }, { type: 'setSasMode', mode: 'prograde' } as Command]);
      const times: number[] = [];
      let covered = 0;
      // The first tick sets the level; a tick is timed while the torch burn-warps at it.
      for (let i = 0; i < 200 && (i === 0 || (world.warpIndex === index && activeVessel(world)?.motion.kind === 'physics')); i += 1) {
        const before = world.timeS;
        const start = performance.now();
        world = tickWorld(world, i === 0 ? [{ type: 'setWarp', index }] : [], sim).world;
        times.push(performance.now() - start);
        covered += world.timeS - before;
      }
      const sorted = [...times].sort((a, b) => a - b);
      const flown = activeVessel(world);
      const speed = flown && flown.motion.kind === 'physics' ? Math.hypot(flown.motion.v.x, flown.motion.v.y) / 299_792_458 : NaN;
      rows.push({
        propellant: infinite ? 'infinite' : 'real',
        'warp ×': levels[index]!,
        ticks: times.length,
        'median ms': Number((percentile(sorted, 0.5) ?? NaN).toFixed(3)),
        'p99 ms': Number((percentile(sorted, 0.99) ?? NaN).toFixed(3)),
        'worst ms': Number((sorted[sorted.length - 1] ?? NaN).toFixed(3)),
        'home days a tick': Number((covered / Math.max(times.length, 1) / 86_400).toFixed(3)),
        'end speed (c)': Number(speed.toFixed(4)),
      });
    }
  }
  console.table(rows);
});
