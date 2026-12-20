import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { simWithRootBody } from '../testing/sim';
import { engineStatus } from '../world/advanceVessel';
import type { SimContext } from '../world/context';
import { spawnInFlight } from '../world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { stepWorld } from '../world/step';
import { assemble } from './assemble';
import { staged, vesselStats } from './deltaV';
import { drainOrder } from './feed';
import { nextStageToFire } from './staging';

/** Milestone 3, step 6: the engineer's figures for boosted and crossfed rockets, against the sim. */

const catalog = testCatalog();
const tuning = catalog.tuning;
const control = { minRadS2: tuning.turnAcceleration.minRadS2, maxRadS2: tuning.turnAcceleration.maxRadS2, warnFraction: tuning.thrustOffsetWarnFraction };

/** Empty space, with a physics range wide enough that dropped boosters never go on rails. */
const base = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
const space: SimContext = { ...base, catalog: { ...base.catalog, tuning: { ...tuning, physicsRangeM: 1e12 } } };

/** The ids of a part and everything attached beyond it. */
function beyond(blueprint: Blueprint, rootId: string): Set<string> {
  const ids = new Set([rootId]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const part of blueprint.parts) {
      if (!ids.has(part.id) && part.attachedTo && ids.has(part.attachedTo.instanceId)) {
        ids.add(part.id);
        grew = true;
      }
    }
  }
  return ids;
}

/**
 * Flies a design through all its stages in empty space at full throttle,
 * pressing the stage key by the panel's rule, and returns the speed gained
 * and the time spent burning between presses, for each stage that burned.
 */
function flyStages(design: Blueprint): { deltaVMS: number; burnS: number }[] {
  let world: WorldState = spawnInFlight(emptyWorld(), design, 'cradle', { r: { x: 0, y: 1e7 }, v: { x: 0, y: 0 } }, Math.PI / 2, space).world;
  world = { ...world, vessels: [{ ...activeVessel(world)!, sasMode: 'off' }] };
  world = stepWorld(world, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }], space).world;
  const speed = () => {
    const motion = activeVessel(world)!.motion;
    return motion.kind === 'physics' ? Math.hypot(motion.v.x, motion.v.y) : 0;
  };
  const stages: { deltaVMS: number; burnS: number }[] = [];
  let startSpeed = 0;
  let burnS = 0;
  // The engines this stage waits for, fixed when it starts burning.
  let waitFor: string[] | null = null;
  const press = (next: number | null): boolean => {
    if (burnS > 0) stages.push({ deltaVMS: speed() - startSpeed, burnS });
    if (next === null) return false;
    world = stepWorld(world, [{ type: 'stage' }], space).world;
    startSpeed = speed();
    burnS = 0;
    waitFor = null;
    return true;
  };
  for (let step = 0; step < 60 * 600; step += 1) {
    const vessel = activeVessel(world)!;
    const burning = engineStatus(vessel, assemble(vessel.blueprint, catalog)).burningEngines.map(({ engine }) => engine.part.instanceId);
    const next = nextStageToFire(vessel.blueprint, vessel.nextStage);
    if (waitFor === null) {
      if (burning.length === 0) {
        if (!press(next)) break;
        continue;
      }
      const dropped = new Set<string>();
      for (const part of vessel.blueprint.parts) {
        const def = catalog.parts[part.partId]!;
        if (part.stage === next && (def.decoupler || def.radialDecoupler)) for (const id of beyond(vessel.blueprint, part.id)) dropped.add(id);
      }
      const watched = burning.filter((id) => dropped.has(id));
      waitFor = watched.length > 0 ? watched : burning;
    }
    if (!waitFor.some((id) => burning.includes(id))) {
      if (!press(next)) break;
      continue;
    }
    world = stepWorld(world, [], space).world;
    burnS += 1 / 60;
  }
  return stages;
}

describe('the engineer’s figures against the sim', () => {
  it.each([
    ['boosters, no crossfeed', boosterRocket()],
    ['boosters with crossfeed', boosterRocket({ crossfeed: true })],
    ['boosters under a two-stage core', boosterRocket({ crossfeed: true, upperStage: true })],
  ])('gives the Δv and burn time that flying it gives: %s', (_name, design) => {
    const stats = vesselStats(staged(design, catalog), catalog, { gravityMS2: 9.81 });
    const flown = flyStages(design);
    expect(flown).toHaveLength(stats.stages.length);
    stats.stages.forEach((stage, index) => {
      expect(Math.abs(flown[index]!.deltaVMS - stage.vacuum.deltaVMS) / stage.vacuum.deltaVMS, `stage ${index + 1} Δv`).toBeLessThan(0.005);
      // The flight presses on the step after the burn ends: within a step of the panel's time.
      expect(Math.abs(flown[index]!.burnS - stage.burnTimeS), `stage ${index + 1} time`).toBeLessThan(2 / 60);
    });
  });

  it('gives a booster stage several engines and splits it where the boosters run dry', () => {
    const stats = vesselStats(staged(boosterRocket({ crossfeed: true }), catalog), catalog, { gravityMS2: 9.81 });
    expect(stats.stages).toHaveLength(2);
    expect(stats.stages[0]!.engineIds).toEqual(['engine', 'be-l', 'be-r']);
    expect(stats.stages[0]!.vacuum.thrustN).toBeCloseTo(1_200_000, 6);
    // The boosters' propellant is all the first stage burns; the core is full for the second.
    const boosterKg = 2 * Math.PI * 0.5 ** 2 * 3 * 1000;
    expect(stats.stages[0]!.propellantKg).toBeCloseTo(boosterKg, 6);
    expect(stats.stages[1]!.engineIds).toEqual(['engine']);
    expect(stats.stages[1]!.propellantKg).toBeCloseTo(Math.PI * 0.625 ** 2 * 4 * 1000, 6);
  });

  it('measures TWR against the chosen body', () => {
    const lumen = vesselStats(staged(starterRocket(), catalog), catalog, { gravityMS2: 1.6, seaLevelPressurePa: 0 });
    const lander = lumen.stages.at(-1)!;
    expect(lander.vacuum.twrAtIgnition).toBeCloseTo(lander.vacuum.thrustN / (lander.startMassKg * 1.6), 12);
    // No air on Lumen: its "sea level" is vacuum.
    expect(lander.seaLevel.deltaVMS).toBe(lander.vacuum.deltaVMS);
  });
});

describe('thrust that misses the centre of mass', () => {
  it('warns for a one-sided booster, and not for a mirrored pair', () => {
    const one = vesselStats(staged(boosterRocket({ sides: ['left'] }), catalog), catalog, { gravityMS2: 9.81, control });
    const pair = vesselStats(staged(boosterRocket(), catalog), catalog, { gravityMS2: 9.81, control });
    expect(one.stages[0]!.offCentre!.warning).toBe(true);
    expect(one.stages[0]!.offCentre!.torqueNm).toBeLessThan(0);
    expect(pair.stages[0]!.offCentre!.warning).toBe(false);
    expect(pair.stages[0]!.offCentre!.torqueNm).toBe(0);
    // Without the check asked for, there is none.
    expect(vesselStats(staged(boosterRocket(), catalog), catalog, { gravityMS2: 9.81 }).stages[0]!.offCentre).toBeNull();
  });

  it('puts the centre of thrust between the engines, weighted by thrust', () => {
    const one = vesselStats(staged(boosterRocket({ sides: ['left'] }), catalog), catalog, { gravityMS2: 9.81 });
    const boosterAcrossM = 0.625 + 0.25 + 0.5; // core tank's side, the 0.25 m radial decoupler, the booster's radius
    expect(one.stages[0]!.thrustAcrossM).toBeCloseTo(boosterAcrossM / 2, 12);
    expect(vesselStats(staged(boosterRocket(), catalog), catalog, { gravityMS2: 9.81 }).stages[0]!.thrustAcrossM).toBeCloseTo(0, 12);
  });
});

describe('the fuel flow view', () => {
  it('shows each engine’s drain order, soonest dropped first', () => {
    const assembly = assemble(staged(boosterRocket({ crossfeed: true }), catalog), catalog);
    expect(drainOrder(assembly, 'engine')).toEqual([['bt-l', 'bt-r'], ['core']]);
    expect(drainOrder(assembly, 'be-l')).toEqual([['bt-l']]);
    expect(drainOrder(assemble(staged(boosterRocket(), catalog), catalog), 'engine')).toEqual([['core']]);
    expect(drainOrder(assembly, 'capsule')).toEqual([]);
  });
});
