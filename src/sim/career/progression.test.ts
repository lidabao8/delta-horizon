import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { Pilot } from '../testing/flights';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import type { SimEvent } from '../world/events';
import { emptyWorld, type WorldState } from '../world/state';
import { tickWorld } from '../world/warp';
import { designCost } from './costs';
import { assemble } from '../vessel/assemble';
import { vesselStats } from '../vessel/deltaV';
import { launchDesign, launchMassLimitKg, launchRefusal } from './launch';
import { newCareer } from './state';

/**
 * A career played from the first flight to standing on Lumen, as a careful
 * player might: each rocket is the biggest the launchpad takes, built only
 * from what has been researched, flown in the real sim by a scripted pilot.
 * Capsules that can come home land under their parachutes and are recovered.
 * It checks the economy works out: each upgrade is paid from funds earned,
 * each launch is affordable, and each step needs the one before.
 */

const sim = testSim();
const catalog = sim.catalog;

type Part = [id: string, partId: string, params?: Record<string, number>];
const stack = (name: string, parts: Part[]): Blueprint =>
  blueprintFromStack(name, parts.map(([id, partId, params]) => ({ id, partId, ...(params ? { params } : {}) })));
const capsule: Part[] = [
  ['chute', 'parachute'],
  ['capsule', 'capsule'],
];

/** The first launchpad (2.7 t): the starting tank, as long as it fits. */
const sounder = stack('Sounder', [...capsule, ['tank', 'tank', { diameterM: 1, lengthM: 1.25 }], ['engine', 'engine-a']]);
/** The second launchpad (4.5 t): one stage, a longer tank. */
const spaceHopper = stack('Space hopper', [...capsule, ['tank', 'tank', { diameterM: 1, lengthM: 3.3 }], ['engine', 'engine-a']]);
/** The third launchpad (9 t): two stages, the upper one keeping enough to come home. */
const orbiter = stack('Orbiter', [
  ...capsule,
  ['lander-tank', 'tank', { diameterM: 1.25, lengthM: 1.2 }],
  ['lander-engine', 'engine-a', { thrustLimit: 0.5 }],
  ['decoupler', 'decoupler'],
  ['stage-tank', 'tank', { diameterM: 1.25, lengthM: 3.7 }],
  ['stage-engine', 'engine-a'],
]);
/** The fourth launchpad (30 t): the starter rocket's stages on 1.25 m tanks, with the lander engine at `landerThrust`. */
const lumenRocket = (name: string, landerThrust: number): Blueprint =>
  stack(name, [
    ...capsule,
    ['lander-tank', 'tank', { diameterM: 1.25, lengthM: 2 }],
    ['lander-engine', 'engine-a', { thrustLimit: landerThrust }],
    ['decoupler-2', 'decoupler'],
    ['stage-2-tank', 'tank', { diameterM: 1.25, lengthM: 4 }],
    ['stage-2-engine', 'engine-a'],
    ['decoupler-1', 'decoupler'],
    ['stage-1-tank', 'tank', { diameterM: 1.25, lengthM: 10 }],
    ['stage-1-engine', 'engine-a'],
  ]);

/** Launches a design, failing the test if the career cannot. */
function launch(world: WorldState, design: Blueprint, log: string[]): Pilot {
  const refusal = launchRefusal(world, design, sim);
  const mass = designCost(design, catalog).massKg;
  expect(refusal, `${log.join('\n')}\n${design.name} (${(mass / 1000).toFixed(2)} t): ${JSON.stringify(refusal)}`).toBeNull();
  return new Pilot(launchDesign(world, design, 'cradle', sim), sim);
}

/** Falls back to Cradle with the parachute armed and SAS keeping the tail into the airflow, then recovers it. */
function comeHome(pilot: Pilot): void {
  pilot.tick([{ type: 'setThrottle', value: 0 }]);
  for (let i = 0; i < 4 && pilot.flying && pilot.read().parachute === 'stowed'; i += 1) pilot.tick([{ type: 'stage' }]);
  for (let i = 0; i < 60 * 60 * 40 && pilot.flying && !pilot.read().landed; i += 1) pilot.tick();
  if (pilot.flying && pilot.read().landed) pilot.tick([{ type: 'removeVessel', vesselId: pilot.vessel().id }]);
}

/** Straight up at full throttle until the engine is out, then home. */
function hop(pilot: Pilot): string {
  pilot.tick([{ type: 'setThrottle', value: 1 }, { type: 'stage' }]);
  let peakM = 0;
  for (let i = 0; i < 60 * 600 && pilot.flying && pilot.read().thrusting; i += 1) pilot.tick();
  for (let i = 0; i < 60 * 3000 && pilot.flying && pilot.read().verticalSpeedMS > 0; i += 1) {
    peakM = Math.max(peakM, pilot.read().altitudeM);
    pilot.tick();
  }
  comeHome(pilot);
  return `peak ${(peakM / 1000).toFixed(0)} km`;
}

/** To orbit, a lap, then a retrograde burn and home. */
function orbitAndReturn(pilot: Pilot): string {
  // A light rocket needs a longer push east than the heavy Lumen rocket.
  pilot.flyToOrbit(200);
  const orbit = pilot.read();
  const text = `orbit ${((orbit.periapsisAltitudeM ?? 0) / 1000).toFixed(0)} × ${((orbit.apoapsisAltitudeM ?? 0) / 1000).toFixed(0)} km`;
  for (let i = 0; i < 60 * 600; i += 1) pilot.tick();
  pilot.tick([{ type: 'setSasMode', mode: 'retrograde' }]);
  for (let i = 0; i < 60 * 30; i += 1) pilot.tick();
  pilot.tick([{ type: 'setThrottle', value: 1 }]);
  for (let i = 0; i < 60 * 300 && pilot.flying && (pilot.read().periapsisAltitudeM ?? 0) > 30_000; i += 1) {
    pilot.tick(pilot.read().stagePropellantKg <= 0 ? [{ type: 'stage' }] : []);
  }
  pilot.tick([{ type: 'setSasMode', mode: 'retrograde' }, { type: 'setVelocityReference', reference: 'surface' }]);
  comeHome(pilot);
  return text;
}

/** Out to Lumen and low past it (below 50 km, to record low space there), then the flight is ended. */
function flyby(pilot: Pilot): string {
  pilot.flyToOrbit(100);
  pilot.transferToLumen();
  pilot.arriveAtLumen(30_000);
  pilot.descendTo(40_000);
  const text = `flyby low point ${((pilot.read().periapsisAltitudeM ?? NaN) / 1000).toFixed(0)} km, ${pilot.propellantLeft()}`;
  if (pilot.flying) pilot.tick([{ type: 'removeVessel', vesselId: pilot.vessel().id }]);
  return text;
}

/** Out to Lumen and down onto it. */
function landing(pilot: Pilot): string {
  pilot.flyToOrbit(100);
  pilot.transferToLumen();
  pilot.arriveAtLumen(30_000);
  pilot.descendTo(150_000);
  pilot.landUnderPower();
  return pilot.flying ? `landed with ${pilot.propellantLeft()}` : 'lost on the way down';
}

describe('a career, played from the first flight', () => {
  it('reaches Lumen through hops, orbit and a flyby, paying for each step from what the last one earned', () => {
    let world: WorldState = { ...emptyWorld(), career: newCareer(catalog) };
    const log: string[] = [];
    const ledger = (label: string): void => {
      const career = world.career!;
      log.push(`${label}: ₣${Math.round(career.funds)}, ${career.science.toFixed(1)} science, pad ${(launchMassLimitKg(career, sim) / 1000).toFixed(1)} t`);
    };
    const fly = (design: Blueprint, how: (pilot: Pilot) => string): SimEvent[] => {
      const pilot = launch(world, design, log);
      const text = how(pilot);
      world = pilot.world;
      const milestones = pilot.events.flatMap((event) => (event.type === 'milestoneReached' ? [event.milestone] : []));
      ledger(`${design.name} (${text}; ${milestones.join(', ') || 'no milestones'})`);
      return pilot.events;
    };
    const research = (...ids: string[]): void => {
      for (const id of ids) {
        const before = world.career!;
        world = tickWorld(world, [{ type: 'research', techId: id }], sim).world;
        expect(world.career!.researched, `${log.join('\n')}\nresearch ${id} with ${before.science.toFixed(1)} science`).toContain(id);
      }
      ledger(`researched ${ids.join(', ')}`);
    };
    const upgradePad = (): void => {
      const before = world.career!.launchpadLevel;
      world = tickWorld(world, [{ type: 'upgradeLaunchpad' }], sim).world;
      expect(world.career!.launchpadLevel, `${log.join('\n')}\nlaunchpad upgrade from level ${before}`).toBe(before + 1);
      ledger('upgraded the launchpad');
    };
    const crashed = (events: SimEvent[]): boolean => events.some((event) => event.type === 'destroyed' && !event.isDebris);

    ledger('start');
    expect(crashed(fly(sounder, hop)), log.join('\n')).toBe(false);
    research('staging');
    upgradePad();
    expect(crashed(fly(spaceHopper, hop)), log.join('\n')).toBe(false);
    research('sas', 'tankage');
    upgradePad();
    expect(crashed(fly(orbiter, orbitAndReturn)), log.join('\n')).toBe(false);
    expect(world.career!.milestones, log.join('\n')).toEqual(expect.arrayContaining(['reach10km', 'reachSpace', 'returnFromSpace', 'orbit']));
    research('navigation');
    upgradePad();
    expect(crashed(fly(lumenRocket('Lumen flyby', 0.5), flyby)), log.join('\n')).toBe(false);
    expect(world.career!.milestones, log.join('\n')).toContain('lumenFlyby');
    research('deepThrottle');
    const landed = fly(lumenRocket('Lumen lander', 0.1), landing);
    console.log(log.join('\n'));
    expect(crashed(landed), log.join('\n')).toBe(false);
    expect(world.career!.milestones, log.join('\n')).toContain('lumenLanding');
  }, 600_000);

  it('leaves the last milestone, returning from Lumen, within reach of the 30 t launchpad (by Δv budget, not flown)', () => {
    // Booster, a vacuum-engine transfer stage, a descent stage, and an ascent stage on the lander engine that brings the capsule home.
    const tank = (d: number, l: number) => ({ diameterM: d, lengthM: l });
    const returner = stack('Lumen return', [
      ...capsule,
      ['ascent-tank', 'tank', tank(1.25, 1.2)],
      ['ascent-engine', 'engine-l'],
      ['d3', 'decoupler'],
      ['descent-tank', 'tank', tank(1.25, 1.4)],
      ['descent-engine', 'engine-a', { thrustLimit: 0.15 }],
      ['d2', 'decoupler'],
      ['transfer-tank', 'tank', tank(1.25, 2.0)],
      ['transfer-engine', 'engine-v'],
      ['d1', 'decoupler'],
      ['booster-tank', 'tank', tank(2.5, 3.4)],
      ['booster-engine', 'engine-a'],
    ]);
    const everything = { ...newCareer(catalog), researched: catalog.tech.map((node) => node.id), launchpadLevel: 3, funds: 1e6 };
    expect(launchRefusal({ ...emptyWorld(), career: everything }, returner, sim)).toBeNull();
    const stats = vesselStats(assemble(returner, catalog), { gravityMS2: 9.81 });
    // About 3.4 km/s to orbit, 0.9 to Lumen, 1.0 to capture and land, 0.65 back up to orbit and 0.35 home: 6.3 km/s, plus 15%.
    expect(stats.totalVacuumDeltaVMS).toBeGreaterThan(6_300 * 1.15);
    // The ascent stage alone can lift off Lumen and head home: over 1 km/s, with thrust to spare in Lumen's gravity.
    const ascent = stats.stages.at(-1)!;
    expect(ascent.vacuum.deltaVMS).toBeGreaterThan(1_000 * 1.5);
    const lumen = sim.bodies.bodies['lumen']!;
    expect(ascent.vacuum.thrustN / (ascent.startMassKg * (lumen.mu / lumen.radiusM ** 2))).toBeGreaterThan(3);
  });

  it('flies the Lumen return: lands, lifts off, comes home under the parachute, and earns the last milestone', () => {
    const tank = (d: number, l: number) => ({ diameterM: d, lengthM: l });
    const returner = stack('Lumen return', [
      ...capsule,
      ['ascent-tank', 'tank', tank(1.25, 1.2)],
      ['ascent-engine', 'engine-l'],
      ['d3', 'decoupler'],
      ['descent-tank', 'tank', tank(1.25, 1.4)],
      ['descent-engine', 'engine-a', { thrustLimit: 0.15 }],
      ['d2', 'decoupler'],
      ['transfer-tank', 'tank', tank(1.25, 2.0)],
      ['transfer-engine', 'engine-v'],
      ['d1', 'decoupler'],
      ['booster-tank', 'tank', tank(2.5, 3.4)],
      ['booster-engine', 'engine-a'],
    ]);
    const career = { ...newCareer(catalog), researched: catalog.tech.map((node) => node.id), launchpadLevel: 3, funds: 1e6 };
    const pilot = launch({ ...emptyWorld(), career }, returner, []);
    pilot.flyToOrbit(100);
    pilot.transferToLumen();
    pilot.arriveAtLumen(30_000);
    pilot.descendTo(150_000);
    pilot.landUnderPower();
    const summary = (): string => pilot.log.join('\n');
    expect(pilot.flying && pilot.read().landed && pilot.read().bodyName === 'Lumen', summary()).toBe(true);
    pilot.log.push(`landed on Lumen: ${pilot.propellantLeft()}`);
    // Drop the descent stage on the ground and climb to a low orbit on the ascent stage.
    pilot.flyToOrbit(40, { apoapsisM: 30_000, periapsisM: 20_000, kickAboveM: 500 });
    expect(pilot.flying && (pilot.read().periapsisAltitudeM ?? 0) > 15_000, summary()).toBe(true);
    pilot.headHome(40_000);
    comeHome(pilot);
    const reached = pilot.events.flatMap((event) => (event.type === 'milestoneReached' ? [event.milestone] : []));
    console.log(summary());
    expect(reached, summary()).toContain('returnFromLumen');
  }, 600_000);

  it('cannot skip a launchpad: the most the 2.7 t pad takes does not reach space, at full or half thrust', () => {
    const career = { ...newCareer(catalog), funds: 1e6 };
    const world: WorldState = { ...emptyWorld(), career };
    for (const thrustLimit of [1, 0.5]) {
      const allOut = stack('All out', [['capsule', 'capsule'], ['tank', 'tank', { diameterM: 1, lengthM: 1.38 }], ['engine', 'engine-a', { thrustLimit }]]);
      expect(designCost(allOut, catalog).massKg).toBeLessThanOrEqual(launchMassLimitKg(career, sim));
      const pilot = launch(world, allOut, []);
      pilot.tick([{ type: 'setThrottle', value: 1 }, { type: 'stage' }]);
      let peakM = 0;
      for (let i = 0; i < 60 * 900 && pilot.flying; i += 1) {
        peakM = Math.max(peakM, pilot.read().altitudeM);
        if (!pilot.read().thrusting && pilot.read().verticalSpeedMS < 0) break;
        pilot.tick();
      }
      expect(peakM, `thrust limit ${thrustLimit}`).toBeLessThan(catalog.bodies['cradle']!.atmosphere!.topAltitudeM);
    }
  }, 600_000);

  it('cannot skip a launchpad: the most the 4.5 t pad takes does not reach orbit, however it is flown', () => {
    // No parachute and the longest tank that fits: everything for one stage.
    const allOut = stack('All out', [['capsule', 'capsule'], ['tank', 'tank', { diameterM: 1, lengthM: 3.45 }], ['engine', 'engine-a']]);
    const career = { ...newCareer(catalog), researched: ['basics', 'staging', 'sas'], launchpadLevel: 1, funds: 1e6 };
    const world: WorldState = { ...emptyWorld(), career };
    expect(designCost(allOut, catalog).massKg).toBeLessThanOrEqual(launchMassLimitKg(career, sim));
    for (const kick of [100, 200, 300, 450]) {
      const pilot = launch(world, allOut, []);
      pilot.flyToOrbit(kick);
      const lowPointM = pilot.flying ? (pilot.read().periapsisAltitudeM ?? -Infinity) : -Infinity;
      expect(lowPointM, `push ${kick}: ${pilot.log.join(' | ')}`).toBeLessThan(70_000);
    }
  }, 600_000);

  it('cannot skip ahead: before orbit, deep throttling and navigation stay locked, and Lumen needs a bigger launchpad', () => {
    const career = { ...newCareer(catalog), science: 1000, researched: ['basics', 'staging', 'sas', 'tankage'] };
    const world: WorldState = { ...emptyWorld(), career };
    expect(tickWorld(world, [{ type: 'research', techId: 'deepThrottle' }], sim).world.career!.researched).not.toContain('deepThrottle');
    expect(tickWorld(world, [{ type: 'research', techId: 'navigation' }], sim).world.career!.researched).not.toContain('navigation');
    // The third launchpad cannot take a Lumen rocket.
    const thirdPad: WorldState = { ...world, career: { ...career, launchpadLevel: 2, funds: 1e6 } };
    expect(launchRefusal(thirdPad, lumenRocket('Too big', 0.5), sim)?.kind).toBe('tooHeavy');
  });
});
