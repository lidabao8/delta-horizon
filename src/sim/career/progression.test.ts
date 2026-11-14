import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import type { Command } from '../world/commands';
import type { SimEvent } from '../world/events';
import { flightReadouts } from '../world/readouts';
import { spawnOnPad } from '../world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { tickWorld } from '../world/warp';
import { designCost } from './costs';
import { launchRefusal, payForLaunch } from './launch';
import { newCareer } from './state';
import { situationValue } from './science';

/**
 * A career played from the first flight, as a careful new player might: each
 * rocket is one the research so far allows, flown in the real sim, and every
 * capsule that can come home is landed under its parachute and recovered.
 * It checks the economy works out: every launch is affordable when it comes,
 * and the research needed for Lumen is reachable from Cradle alone.
 */

const sim = testSim();
const catalog = sim.catalog;

const stack = (name: string, parts: [string, string, Record<string, number>?][]): Blueprint =>
  blueprintFromStack(
    name,
    parts.map(([id, partId, params]) => ({ id, partId, ...(params ? { params } : {}) })),
  );

/** The first rocket: everything the starting research allows. */
const sounder = stack('Sounder', [
  ['chute', 'parachute'],
  ['capsule', 'capsule'],
  ['tank', 'tank', { diameterM: 1, lengthM: 1.5 }],
  ['engine', 'engine-a'],
]);

/** With longer tanks: a hop into space. */
const spaceHopper = stack('Space hopper', [
  ['chute', 'parachute'],
  ['capsule', 'capsule'],
  ['tank', 'tank', { diameterM: 1.25, lengthM: 3 }],
  ['engine', 'engine-a'],
]);

/** Two stages for orbit, within the first launchpad: the starter rocket's upper half, with its lander engine at 50%. */
const orbiter = stack('Orbiter', [
  ['chute', 'parachute'],
  ['capsule', 'capsule'],
  ['lander-tank', 'tank', { diameterM: 1.25, lengthM: 2 }],
  ['lander-engine', 'engine-a', { thrustLimit: 0.5 }],
  ['decoupler', 'decoupler'],
  ['stage-tank', 'tank', { diameterM: 1.25, lengthM: 4 }],
  ['stage-engine', 'engine-a'],
]);

interface Flight {
  readonly world: WorldState;
  readonly events: SimEvent[];
  readonly log: string[];
}

/** Pays for and launches a design, failing the test if it is refused. */
function launch(world: WorldState, design: Blueprint): WorldState {
  const refusal = launchRefusal(world, design, sim);
  expect(refusal, `${design.name}: ${JSON.stringify(refusal)}`).toBeNull();
  return spawnOnPad(payForLaunch(world, design, sim), design, 'cradle', sim).world;
}

function flier(start: WorldState) {
  let world = start;
  const events: SimEvent[] = [];
  const tick = (commands: Command[] = []): void => {
    const result = tickWorld(world, commands, sim);
    world = result.world;
    events.push(...result.events);
  };
  const read = () => flightReadouts(activeVessel(world)!, world.timeS, sim);
  /** Falls back to Cradle with the parachute armed and SAS keeping the tail into the airflow, then recovers it. */
  const comeHome = (): void => {
    tick([{ type: 'setThrottle', value: 0 }]);
    // Stage until the parachute is armed (dropping anything left below the capsule).
    for (let i = 0; i < 4 && activeVessel(world) && read().parachute === 'stowed'; i += 1) tick([{ type: 'stage' }]);
    for (let i = 0; i < 60 * 60 * 40 && activeVessel(world) && !read().landed; i += 1) tick();
    const vessel = activeVessel(world);
    if (vessel && vessel.motion.kind === 'landed') tick([{ type: 'removeVessel', vesselId: vessel.id }]);
  };
  return { tick, read, comeHome, get world() { return world; }, events };
}

/** Straight up at full throttle until the engine is out, then home under the parachute. */
function hop(start: WorldState, design: Blueprint): Flight {
  const f = flier(launch(start, design));
  f.tick([{ type: 'setThrottle', value: 1 }, { type: 'stage' }]);
  let peakM = 0;
  for (let i = 0; i < 60 * 600 && activeVessel(f.world) && f.read().thrusting; i += 1) f.tick();
  for (let i = 0; i < 60 * 1200 && activeVessel(f.world) && f.read().verticalSpeedMS > 0; i += 1) {
    peakM = Math.max(peakM, f.read().altitudeM);
    f.tick();
  }
  f.comeHome();
  return { world: f.world, events: f.events, log: [`${design.name}: peak ${(peakM / 1000).toFixed(0)} km`] };
}

/** To orbit as in mission.test.ts, a lap, then a retrograde burn and home under the parachute. */
function orbitAndReturn(start: WorldState, design: Blueprint, kickSteps = 100): Flight {
  const f = flier(launch(start, design));
  const log: string[] = [];
  f.tick([{ type: 'stage' }, { type: 'setThrottle', value: 1 }]);
  while (f.read().altitudeM < 1000) f.tick();
  f.tick([{ type: 'setSteer', value: -1 }]);
  for (let i = 0; i < kickSteps; i += 1) f.tick();
  f.tick([{ type: 'setSteer', value: 0 }]);
  for (let i = 0; i < 240; i += 1) f.tick();
  f.tick([{ type: 'setSasMode', mode: 'prograde' }]);
  for (let i = 0; i < 60 * 600 && (f.read().apoapsisAltitudeM ?? 0) < 85_000; i += 1) {
    f.tick(f.read().stagePropellantKg <= 0 ? [{ type: 'stage' }] : []);
  }
  f.tick([{ type: 'setThrottle', value: 0 }]);
  for (let i = 0; i < 60 * 1200 && (f.read().timeToApoapsisS ?? 0) > 12; i += 1) f.tick();
  f.tick([{ type: 'setThrottle', value: 1 }]);
  for (let i = 0; i < 60 * 300 && (f.read().periapsisAltitudeM ?? -1) < 75_000; i += 1) {
    f.tick(f.read().stagePropellantKg <= 0 ? [{ type: 'stage' }] : []);
  }
  f.tick([{ type: 'setThrottle', value: 0 }]);
  const inOrbit = f.read();
  log.push(`${design.name}: orbit ${((inOrbit.periapsisAltitudeM ?? 0) / 1000).toFixed(0)} × ${((inOrbit.apoapsisAltitudeM ?? 0) / 1000).toFixed(0)} km, ${inOrbit.stagePropellantKg.toFixed(0)} kg left in the stage`);
  // A lap, then turn round and lower the low point into the air.
  for (let i = 0; i < 60 * 600; i += 1) f.tick();
  f.tick([{ type: 'setSasMode', mode: 'retrograde' }]);
  for (let i = 0; i < 60 * 30; i += 1) f.tick();
  f.tick([{ type: 'setThrottle', value: 1 }]);
  for (let i = 0; i < 60 * 300 && (f.read().periapsisAltitudeM ?? 0) > 30_000; i += 1) {
    f.tick(f.read().stagePropellantKg <= 0 ? [{ type: 'stage' }] : []);
  }
  f.tick([{ type: 'setThrottle', value: 0 }, { type: 'setSasMode', mode: 'retrograde' }, { type: 'setVelocityReference', reference: 'surface' }]);
  f.comeHome();
  return { world: f.world, events: f.events, log };
}

const research = (world: WorldState, ...ids: string[]): WorldState => {
  let next = world;
  for (const id of ids) {
    const result = tickWorld(next, [{ type: 'research', techId: id }], sim).world;
    expect(result.career!.researched, `research ${id} with ${next.career!.science.toFixed(1)} science`).toContain(id);
    next = result;
  }
  return next;
};

const ledger = (world: WorldState, label: string): string =>
  `${label}: ₣${Math.round(world.career!.funds)}, ${world.career!.science.toFixed(1)} science`;

describe('a career, played from the first flight', () => {
  it('can afford every flight, and reaches the research for Lumen from Cradle alone', () => {
    let world: WorldState = { ...emptyWorld(), career: newCareer(catalog) };
    const log: string[] = [ledger(world, 'start')];
    const lost = (flight: Flight): boolean =>
      flight.events.some((event) => event.type === 'destroyed' && !event.isDebris);
    const fly = (flight: Flight): void => {
      world = flight.world;
      log.push(...flight.log, ledger(world, `  after (${flight.events.filter((e) => e.type === 'milestoneReached').map((e) => (e.type === 'milestoneReached' ? e.milestone : '')).join(', ') || 'no milestones'})`));
      expect(lost(flight), log.join('\n')).toBe(false);
    };

    fly(hop(world, sounder));
    world = research(world, 'staging', 'tankage');
    log.push(ledger(world, 'researched staging, longer tanks'));
    fly(hop(world, spaceHopper));
    world = research(world, 'sas');
    log.push(ledger(world, 'researched stability system'));
    fly(orbitAndReturn(world, orbiter));

    // Cradle's science pays for the research to fly to Lumen (heavy tanks, maneuver nodes), but not for
    // deep throttling as well: landing on Lumen needs the science of a flyby first.
    const cost = (id: string): number => catalog.tech.find((node) => node.id === id)!.costScience;
    const toLumen = cost('heavyTankage') + cost('navigation');
    const lumenRocket = designCost(starterRocket(), catalog).totalFunds;
    const fundsNeeded = catalog.career.launchpad[1]!.costFunds + lumenRocket;
    log.push(`Lumen needs ${toLumen} science (and ${cost('deepThrottle')} more to land) and ₣${Math.round(fundsNeeded)}`);
    const summary = log.join('\n');
    console.log(summary);

    expect(world.career!.milestones, summary).toEqual(expect.arrayContaining(['reach10km', 'reachSpace', 'returnFromSpace', 'orbit']));
    expect(world.career!.science, summary).toBeGreaterThanOrEqual(toLumen);
    expect(world.career!.science, summary).toBeLessThan(toLumen + cost('deepThrottle'));
    expect(world.career!.funds, summary).toBeGreaterThanOrEqual(fundsNeeded);
    // A flyby (Lumen high and low space, transmitted, and the milestone) then pays for deep throttling.
    const flyby =
      (situationValue('lumen:highSpace', catalog) + situationValue('lumen:lowSpace', catalog)) * catalog.career.science.transmitFraction +
      catalog.career.milestones.lumenFlyby.science;
    expect(world.career!.science - toLumen + flyby, summary).toBeGreaterThanOrEqual(cost('deepThrottle'));
  }, 240_000);
});
