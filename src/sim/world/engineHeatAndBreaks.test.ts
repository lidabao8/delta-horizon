import { describe, expect, it } from 'vitest';
import { testSim, singleStageRocket } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { findScenario } from './scenarios';
import { stepPhysics } from './step';
import { tickWorld } from './warp';
import { assemble } from '../vessel/assemble';
import { structurePreview } from '../vessel/structurePreview';
import { getBody } from '../bodies/system';
import { STANDARD_RULES } from '../career/rules';
import type { WorldState } from './state';

const sim = testSim();

const burn = (engineHeat: boolean): WorldState => {
  let world = findScenario('pad').build(sim, singleStageRocket());
  world = { ...world, rules: { ...STANDARD_RULES, engineHeat } };
  world = tickWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
  for (let i = 0; i < 300; i += 1) world = stepPhysics(world, sim).world;
  return world;
};

describe('engine heat is a game rule (Milestone 10)', () => {
  it('a burning engine warms its own part when the rule is on', () => {
    // Warmer than the air alone makes it (the rule off). Compared, not a fixed figure: a heavier engine warms more slowly.
    const heat = burn(true).vessels[0]!.heat;
    expect(heat?.tempsK['engine']).toBeGreaterThan((burn(false).vessels[0]!.heat?.tempsK['engine'] ?? 0) + 0.5);
  });

  it('and leaves it as cold as the air alone makes it when it is off', () => {
    expect(burn(false).vessels[0]!.heat?.tempsK['engine'] ?? 0).toBeLessThan(251);
  });
});

describe('a break keeps the capsule side as the vessel', () => {
  it('when the first-placed part is a tank above the capsule, a break between them leaves the capsule flying and the tank as debris', () => {
    const weak = { ...sim, catalog: { ...sim.catalog, tuning: { ...sim.catalog.tuning, structure: { ...sim.catalog.tuning.structure!, jointNPerM2: 2000 } } } };
    const design = blueprintFromStack('Tank first', [
      { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 } },
      { id: 'capsule', partId: 'capsule' },
      { id: 'tank2', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
      { id: 'engine', partId: 'engine-a' },
    ]);
    let world = findScenario('pad').build(weak, design);
    world = tickWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], weak).world;
    for (let i = 0; i < 30 && world.vessels.length < 2; i += 1) world = stepPhysics(world, weak).world;
    expect(world.vessels.length).toBeGreaterThanOrEqual(2);
    const flown = world.vessels.find((vessel) => !vessel.isDebris)!;
    expect(flown.id).toBe('vessel-1');
    expect(flown.blueprint.parts.some((part) => part.partId === 'capsule')).toBe(true);
  });
});

describe('the structural preview', () => {
  it('counts only the first stage and names parts', () => {
    const body = getBody(sim.bodies, sim.bodies.homeId);
    const staged = blueprintFromStack('Two stage', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'upper', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 } },
      { id: 'upperEngine', partId: 'engine-v' },
      { id: 'd', partId: 'decoupler' },
      { id: 'lower', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
      { id: 'lowerEngine', partId: 'engine-a' },
    ]);
    const preview = structurePreview(assemble(staged, sim.catalog), body, sim.catalog.tuning)!;
    expect(preview.worstJoint).toMatch(/[A-Z]/);
    expect(preview.worstJoint).not.toMatch(/upper|lower/);
  });
});
