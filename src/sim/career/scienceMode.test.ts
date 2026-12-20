import { describe, expect, it } from 'vitest';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { applyCommand } from '../world/commands';
import { emptyWorld, type WorldState } from '../world/state';
import { launchDesign, launchMassLimitKg, launchRefusal, upgradeLaunchpad } from './launch';
import { rulesFor } from './rules';
import { newCareer } from './state';
import { payMilestones } from './update';

const sim = testSim();
const catalog = sim.catalog;

/** Pays one milestone to the world's career, as a flight reaching it would. */
const payMilestonesForTest = (world: WorldState, id: Parameters<typeof payMilestones>[1][number], simContext: typeof sim): WorldState => ({
  ...world,
  career: payMilestones(world.career!, [id], 'vessel-1', 0, simContext, world.rules).career,
});

const scienceWorld = (): WorldState => ({ ...emptyWorld(), career: newCareer(catalog), rules: rulesFor('standard', catalog, true) });

describe('Science mode (8f)', () => {
  it('has no money: a launch is free and refused only for mass or research', () => {
    const world = { ...scienceWorld(), career: { ...scienceWorld().career!, funds: 0 } };
    expect(launchRefusal(world, starterRocket(), sim)?.kind).not.toBe('tooExpensive');
    const flown = launchDesign(world, starterRocket(), sim.bodies.homeId, sim);
    expect(flown.career!.funds).toBe(0);
    expect(flown.vessels[0]!.fundedShare).toBe(1);
  });

  it('the launchpad cannot be bought; its limit comes from the launchpad research branch, the last node unlimited (2026-12-01)', () => {
    const world = scienceWorld();
    expect(upgradeLaunchpad({ ...world, career: { ...world.career!, funds: 1e9 } }, sim).career!.launchpadLevel).toBe(world.career!.launchpadLevel);
    expect(launchMassLimitKg(world.career, sim)).toBe(30_000);
    const chain = ['launchpad2', 'launchpad3', 'launchpad4'];
    let last = launchMassLimitKg(world.career, sim);
    const researched = [...world.career!.researched];
    for (const id of chain) {
      researched.push(id);
      const limit = launchMassLimitKg({ ...world.career!, researched }, sim);
      expect(limit).toBeGreaterThan(last);
      last = limit;
    }
    expect(launchMassLimitKg({ ...world.career!, researched: [...researched, 'launchpad5'] }, sim)).toBe(Infinity);
  });

  it('a Career game with the same milestone still pays funds and does not move the launchpad', () => {
    const world: WorldState = { ...emptyWorld(), career: newCareer(catalog) };
    const next = payMilestonesForTest(world, 'reachSpace', sim);
    expect(next.career!.funds).toBeGreaterThan(world.career!.funds);
    expect(next.career!.launchpadLevel).toBe(0);
  });

  it('research still costs science', () => {
    // Liquid engines (15 science) come first since 2026-12-01.
    const world = { ...scienceWorld(), career: { ...scienceWorld().career!, science: 100 } };
    const after = applyCommand(world, { type: 'research', techId: 'basics' }, sim).world;
    expect(after.career!.researched).toContain('basics');
    expect(after.career!.science).toBe(85);
  });
});
