import { scienceList } from './experiments';
import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { Pilot } from '../testing/flights';
import { testSim } from '../testing/sim';
import { boosterRocket, capsuleParts, lumenRocket, orbiter, sounder, spaceHopper, stack } from '../testing/designs';
import { legLander } from '../testing/landers';
import type { SimEvent } from '../world/events';
import { emptyWorld, type WorldState } from '../world/state';
import { tickWorld, warpLevels } from '../world/warp';
import { designCost } from './costs';
import { staged, vesselStats } from '../vessel/deltaV';
import { launchDesign, launchMassLimitKg, launchRefusal } from './launch';
import { newCareer } from './state';
import { researchBlocker } from './tech';
import { G0_MS2 } from '../constants';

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
    // Row for row, the table in docs/archive/milestone-2.md: funds to the nearest ₣100 and science after each flight.
    const rows = log
      .filter((line) => /^(Sounder|Space hopper|Orbiter|Lumen flyby|Lumen lander) /.test(line))
      .map((line) => {
        const [, funds, science] = /: ₣(\d+), ([\d.]+) science/.exec(line)!;
        return [Math.round(Number(funds) / 100) / 10, Number(science)];
      });
    expect(rows, log.join('\n')).toEqual([
      [30.1, 20],
      [45.5, 70],
      [48.6, 55],
      [25, 102],
      [80.1, 182],
    ]);
  }, 600_000);

  it('leaves the last milestone, returning from Lumen, within reach of the 30 t launchpad (by Δv budget, not flown)', () => {
    // Booster, a vacuum-engine transfer stage, a descent stage, and an ascent stage on the lander engine that brings the capsule home.
    const tank = (d: number, l: number) => ({ diameterM: d, lengthM: l });
    const returner = stack('Lumen return', [
      // The fast return from Lumen burns an unprotected capsule: a heat shield goes in front (Milestone 10).
      ['shield', 'heat-shield'],
      ...capsuleParts,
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
    const stats = vesselStats(staged(returner, catalog), catalog, { gravityMS2: 9.81 });
    // About 3.4 km/s to orbit, 0.9 to Lumen, 1.0 to capture and land, 0.65 back up to orbit and 0.35 home: 6.3 km/s, plus 15%.
    expect(stats.totalVacuumDeltaVMS).toBeGreaterThan(6_300 * 1.15);
    // The ascent stage alone can lift off Lumen and head home: over 1 km/s, with thrust to spare in Lumen's gravity.
    const ascent = stats.stages.at(-1)!;
    expect(ascent.vacuum.deltaVMS).toBeGreaterThan(1_000 * 1.5);
    const lumen = sim.bodies.bodies['lumen']!;
    expect(ascent.vacuum.thrustN / (ascent.startMassKg * (lumen.mu / lumen.radiusM ** 2))).toBeGreaterThan(3);
  });

  /** The whole Lumen return, flown by the scripted pilot, with or without a heat shield in front of the capsule (Milestone 10). */
  const flyLumenReturn = (shield: boolean): { pilot: Pilot; summary: () => string } => {
    const tank = (d: number, l: number) => ({ diameterM: d, lengthM: l });
    const returner = stack('Lumen return', [
      // The fast return from Lumen burns an unprotected capsule: a heat shield goes in front (Milestone 10).
      ...(shield ? [['shield', 'heat-shield'] as [string, string]] : []),
      ...capsuleParts,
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
    pilot.headHome(24_000);
    comeHome(pilot);
    return { pilot, summary };
  };

  it('flies the Lumen return: lands, lifts off, comes home under the parachute, and earns the last milestone', () => {
    const { pilot, summary } = flyLumenReturn(true);
    const reached = pilot.events.flatMap((event) => (event.type === 'milestoneReached' ? [event.milestone] : []));
    expect(reached, summary()).toContain('returnFromLumen');
    expect(pilot.events.some((event) => event.type === 'destroyed'), summary()).toBe(false);
  }, 600_000);

  it('the same return without a heat shield burns up in Cradle\'s air (Milestone 10: a Lumen return needs one)', () => {
    const { pilot, summary } = flyLumenReturn(false);
    const lost = pilot.events.filter((event) => event.type === 'destroyed');
    expect(lost.map((event) => (event.type === 'destroyed' ? event.cause : '')), summary()).toEqual(['heat']);
    const reached = pilot.events.flatMap((event) => (event.type === 'milestoneReached' ? [event.milestone] : []));
    expect(reached).not.toContain('returnFromLumen');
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

/**
 * Milestone 3b: the Side boosters and Landing legs nodes. The scripted career
 * above buys neither, so it is unchanged; these checks say what the new nodes
 * can and cannot open early.
 */
describe('the new parts in a career (Milestone 3b)', () => {
  /** Every node a node needs, itself included, with their total cost in science. */
  const costWithPrerequisites = (nodeId: string): number => {
    const seen = new Set<string>();
    const visit = (id: string): void => {
      if (seen.has(id)) return;
      seen.add(id);
      for (const required of catalog.tech.find((node) => node.id === id)!.requires) visit(required);
    };
    visit(nodeId);
    return [...seen].reduce((sum, id) => sum + catalog.tech.find((node) => node.id === id)!.costScience, 0);
  };

  /** All the science a career can earn before any flight to Lumen: Cradle's situations and the milestones that need no Lumen. */
  const cradleScience = (): number => {
    // Milestone KS: the capsule's crew reports stand in for the old automatic situation science.
    const bands = scienceList({ scienceCollected: {} }, catalog).filter((row) => row.bodyId === 'cradle' && row.experimentId === 'crewReport').reduce((sum, row) => sum + row.cap, 0);
    const milestones = (['reach10km', 'reachSpace', 'orbit', 'returnFromSpace'] as const).reduce(
      (sum, id) => sum + catalog.career.milestones[id].science,
      0,
    );
    return bands + milestones;
  };

  it('need a first orbit and a Lumen flyby, and cost science', () => {
    const boosters = catalog.tech.find((node) => node.id === 'sideBoosters')!;
    const legs = catalog.tech.find((node) => node.id === 'landingLegs')!;
    // Milestone 12t merged Struts and fairings into Side boosters; the beams and panels (2026-12-19) came with the strut.
    expect(boosters.unlocks.parts).toEqual(['radial-decoupler', 'nose-cone', 'strut', 'fairing', 'truss', 'girder', 'box-frame', 'pipe', 'hull-panel', 'foil-panel']);
    expect(legs.unlocks.parts).toEqual(['landing-leg']);
    expect(boosters.costScience).toBeGreaterThan(0);
    expect(legs.costScience).toBeGreaterThan(0);
    const beforeOrbit = { ...newCareer(catalog), science: 1000, researched: catalog.tech.map((node) => node.id).filter((id) => id !== 'sideBoosters' && id !== 'landingLegs'), milestones: ['reach10km', 'reachSpace', 'returnFromSpace'] as ('reach10km' | 'reachSpace' | 'returnFromSpace')[] };
    expect(researchBlocker(beforeOrbit, 'sideBoosters', catalog)).toMatch(/First orbit/);
    expect(researchBlocker({ ...beforeOrbit, researched: ['basics', 'staging', 'sas', 'deepThrottle'] }, 'landingLegs', catalog)).toMatch(/Lander engine/);
  });

  it('cannot help reach Lumen the first time: Side boosters and what it needs cost more science than Cradle gives', () => {
    // 105 science from Cradle; staging, wider and heavy tanks and Side boosters cost 145.
    expect(cradleScience()).toBe(105);
    expect(costWithPrerequisites('sideBoosters')).toBeGreaterThan(cradleScience());
    // Landing legs need the lander engine, which needs a Lumen flyby.
    expect(costWithPrerequisites('landingLegs')).toBeGreaterThan(cradleScience());
  });

  it('refuses a design with a part not yet researched, in the builder’s checks and at launch', () => {
    const booster = boosterRocket();
    const legsDesign = legLander(true);
    const career = { ...newCareer(catalog), funds: 1e6, launchpadLevel: 3, researched: catalog.tech.map((node) => node.id).filter((id) => id !== 'sideBoosters' && id !== 'landingLegs') };
    const world: WorldState = { ...emptyWorld(), career };
    const refusal = launchRefusal(world, booster, sim);
    expect(refusal?.kind).toBe('locked');
    expect(refusal?.kind === 'locked' && refusal.issues.join(' ')).toMatch(/Radial Decoupler is not researched yet \(Side boosters\)/);
    expect(launchRefusal(world, legsDesign, sim)?.kind).toBe('locked');
    const researched = { ...world, career: { ...career, researched: catalog.tech.map((node) => node.id) } };
    expect(launchRefusal(researched, booster, sim)).toBeNull();
    expect(launchRefusal(researched, legsDesign, sim)).toBeNull();
  });

  /**
   * The 9 t launchpad and a Lumen flyby, by Δv budget: about 3.4 km/s to
   * orbit and 0.9 to Lumen (as in the Lumen-return check), plus the same 15%.
   * Vacuum Δv from the rocket equation, with masses and Isp from the
   * catalog. Engine-less drop tanks are computed segment by segment here (the
   * engineer's panel presses a stage that drops no engine only when every
   * engine is dry, so it would carry the tanks to core burnout).
   */
  const FLYBY_NEED_MS = (3_400 + 900) * 1.15;
  const LIMIT_KG = catalog.career.launchpad[2]!.massLimitKg;
  const part = (id: string) => catalog.parts[id]!;
  const capsuleKg = part('capsule').dryMassKg;
  const decouplerKg = part('decoupler').dryMassKg;
  const radialKg = part('radial-decoupler').dryMassKg;
  const tankDry = part('tank').tank!.dryMassFraction;
  const engines = (['engine-a', 'engine-v'] as const).map((id) => ({ id, massKg: part(id).dryMassKg, ispS: part(id).engine!.ispVacS }));
  const engineA = engines[0]!;
  const dv = (ispS: number, m0: number, m1: number): number => ispS * G0_MS2 * Math.log(m0 / m1);
  const STEP_KG = 25;
  const steps = (maxKg: number): number[] => Array.from({ length: Math.floor(maxKg / STEP_KG) + 1 }, (_, i) => i * STEP_KG);
  /** An optional upper stage above a stack decoupler: none, or each engine with each amount of propellant. */
  const uppers = [{ massKg: 0, deltaV: () => 0, label: 'none' }, ...engines.flatMap((engine) => steps(6000).map((kg) => ({
    massKg: engine.massKg + (1 + tankDry) * kg + decouplerKg,
    deltaV: () => dv(engine.ispS, capsuleKg + engine.massKg + (1 + tankDry) * kg, capsuleKg + engine.massKg + tankDry * kg),
    label: `${engine.id} ${kg} kg`,
  })))];

  /** The best two-stage stack (an Engine A first stage below any upper stage) that the 9 t launchpad takes. */
  function bestStack(): { deltaVMS: number; label: string } {
    let best = { deltaVMS: 0, label: '' };
    for (const upper of uppers) {
      const firstKg = (LIMIT_KG - capsuleKg - upper.massKg - engineA.massKg) / (1 + tankDry);
      if (firstKg <= 0) continue;
      const deltaVMS = dv(engineA.ispS, LIMIT_KG, LIMIT_KG - firstKg) + upper.deltaV();
      if (deltaVMS > best.deltaVMS) best = { deltaVMS, label: `first stage ${firstKg.toFixed(0)} kg, upper ${upper.label}` };
    }
    return best;
  }

  /**
   * The best boosted rocket: an Engine A core with one or two mirrored pairs
   * of side tanks on radial decouplers (the second pair hung on the first),
   * with or without an Engine A on each, crossfeed on (the side tanks drain
   * first, the outer pair before the inner), and any upper stage.
   */
  function bestBoosted(): { deltaVMS: number; label: string } {
    let best = { deltaVMS: 0, label: '' };
    for (const upper of uppers.filter((_, i) => i % 4 === 0)) {
      for (const pairs of [1, 2]) {
        for (const withEngines of [false, true]) {
          const sideKg = radialKg + (withEngines ? engineA.massKg : 0);
          for (const tankKg of steps(3000).filter((kg) => kg > 0)) {
            const coreKg = (LIMIT_KG - capsuleKg - upper.massKg - engineA.massKg - pairs * 2 * (sideKg + (1 + tankDry) * tankKg)) / (1 + tankDry);
            if (coreKg <= 0) continue;
            let massKg = LIMIT_KG;
            let deltaVMS = 0;
            for (let pair = 0; pair < pairs; pair += 1) {
              deltaVMS += dv(engineA.ispS, massKg, massKg - 2 * tankKg);
              massKg -= 2 * tankKg + 2 * (sideKg + tankDry * tankKg);
            }
            deltaVMS += dv(engineA.ispS, massKg, massKg - coreKg) + upper.deltaV();
            if (deltaVMS > best.deltaVMS) best = { deltaVMS, label: `${pairs} pair(s) of ${tankKg} kg tanks${withEngines ? ' with engines' : ''}, core ${coreKg.toFixed(0)} kg, upper ${upper.label}` };
          }
        }
      }
    }
    return best;
  }

  it('the 9 t launchpad: boosters do not newly make a Lumen flyby possible (by Δv budget)', () => {
    const stack = bestStack();
    const boosted = bestBoosted();
    console.log(`9 t, need ${FLYBY_NEED_MS.toFixed(0)} m/s: best stack ${stack.deltaVMS.toFixed(0)} m/s (${stack.label}); best boosted ${boosted.deltaVMS.toFixed(0)} m/s (${boosted.label})`);
    // Whatever boosters reach, a stack reaches too: they open nothing a stack did not. (They come within 1% of it.)
    expect(boosted.deltaVMS >= FLYBY_NEED_MS && stack.deltaVMS < FLYBY_NEED_MS).toBe(false);
    expect(boosted.deltaVMS).toBeLessThan(stack.deltaVMS * 1.01);
  });

  /**
   * The user's decision (2026-11-14), after Milestone 3b found that a 9 t
   * stack with a Vacuum Engine upper stage could reach a Lumen flyby: the
   * vacuum engine also needs the Stability system, so with everything it
   * needs it costs more science than Cradle gives (110 against 105). The
   * flyby on the 9 t launchpad needs the vacuum engine: a stack with Engine A
   * upper stage runs dry in the transfer burn.
   */
  // Changed 2026-12-04 (the science-balance proposal): Cradle pays more (about 119 science), so the vacuum engine and what it needs
  // (103) are now affordable from Cradle alone. This is meant: it removes the early stall.
  it('the 9 t launchpad can now afford the vacuum engine from Cradle science alone', () => {
    expect(bestStack().deltaVMS).toBeGreaterThan(FLYBY_NEED_MS); // with the vacuum engine, the Δv is there
    expect(catalog.tech.find((node) => node.id === 'vacuumEngine')!.requires).toContain('sas');
    expect(costWithPrerequisites('vacuumEngine')).toBeLessThanOrEqual(cradleScience());
  });

  it('the 9 t launchpad cannot reach Lumen first: without the vacuum engine, the best Engine A stack runs dry on the way', () => {
    const length = (kg: number): number => kg / part('tank').tank!.propellantDensityKgM3 / (Math.PI * 0.625 ** 2);
    const rocket = stack('9 t, Engine A only', [
      ['capsule', 'capsule'],
      ['upper-tank', 'tank', { diameterM: 1.25, lengthM: length(3150) }],
      ['upper-engine', 'engine-a'],
      ['decoupler', 'decoupler'],
      ['first-tank', 'tank', { diameterM: 1.25, lengthM: length(2900) }],
      ['first-engine', 'engine-a'],
    ]);
    const career = {
      ...newCareer(catalog),
      funds: 30_000,
      researched: ['basics', 'staging', 'tankage', 'sas', 'navigation'],
      milestones: ['reach10km', 'reachSpace', 'returnFromSpace', 'orbit'] as ('reach10km' | 'reachSpace' | 'returnFromSpace' | 'orbit')[],
      launchpadLevel: 2,
    };
    const topWarp = warpLevels(catalog.tuning).length - 1;
    for (const kick of [150, 200]) {
      const pilot = launch({ ...emptyWorld(), career }, rocket, []);
      pilot.flyToOrbit(kick);
      if (pilot.flying && (pilot.read().periapsisAltitudeM ?? 0) > 60_000) {
        pilot.transferToLumen();
        for (let i = 0; i < 20_000 && pilot.flying && pilot.read().bodyName !== 'Lumen'; i += 1) pilot.tick(i === 0 ? [{ type: 'setWarp', index: topWarp }] : []);
      }
      const reached = pilot.events.flatMap((event) => (event.type === 'milestoneReached' ? [event.milestone] : []));
      expect(reached, `push ${kick}: ${pilot.log.join(' | ')}`).not.toContain('lumenFlyby');
    }
  }, 600_000);
});
