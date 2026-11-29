import { describe, expect, it } from 'vitest';
import { starterRocket } from '../../sim/testing/catalog';
import { testSim } from '../../sim/testing/sim';
import { remainingStats } from '../../sim/world/flightPlanning';
import { spawnOnPad } from '../../sim/world/spawn';
import { activeVessel, emptyWorld } from '../../sim/world/state';
import { stepWorld } from '../../sim/world/step';
import { stackGroups } from './stagingStack';

describe('the staging stack', () => {
  const sim = testSim();

  it('lists every stage still to fire, with the Δv the engineer works out for it', () => {
    const world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    const vessel = activeVessel(world)!;
    const stats = remainingStats(vessel, 0, sim);
    const groups = stackGroups({ vessel, catalog: sim.catalog, stats, here: false, stageFuel: 1, heat: {} });
    expect(groups.length).toBeGreaterThan(1);
    expect(groups[0]!.next).toBe(true);
    // Labels count down to 0 for the last group, as KSP numbers its stages.
    expect(groups.map((g) => g.label)).toEqual(groups.map((_, i) => groups.length - 1 - i));
    const engineStages = groups.filter((g) => g.deltaVMS !== null);
    for (const group of engineStages) {
      const figures = stats.stages.find((s) => s.stage === group.stage)!;
      expect(group.deltaVMS).toBe(figures.vacuum.deltaVMS);
      expect(group.burnS).toBe(figures.burnTimeS);
    }
    expect(engineStages.reduce((sum, g) => sum + g.deltaVMS!, 0)).toBeCloseTo(stats.totalVacuumDeltaVMS, 6);
  });

  it('keeps a lit engine in the burning group with its fuel bar after the press', () => {
    let world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    world = stepWorld(world, [{ type: 'stage' }], sim).world;
    const vessel = activeVessel(world)!;
    const groups = stackGroups({ vessel, catalog: sim.catalog, stats: remainingStats(vessel, 0, sim), here: false, stageFuel: 0.5, heat: {} });
    const burning = groups.find((g) => g.burning)!;
    const engine = burning.icons.find((i) => i.icon === 'engine' || i.icon === 'solid')!;
    expect(engine.fuel).toBe(0.5);
    expect(groups.find((g) => g.next)?.burning).toBe(false);
  });
});
