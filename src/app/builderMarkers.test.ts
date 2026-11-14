import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../sim/data/blueprintSchema';
import { starterRocket } from '../sim/testing/catalog';
import { boosterRocket } from '../sim/testing/designs';
import { testSim } from '../sim/testing/sim';
import { assemble } from '../sim/vessel/assemble';
import { staged, vesselStats } from '../sim/vessel/deltaV';
import { builderMarkers, markedStage } from './builderMarkers';

const sim = testSim();
const tuning = sim.catalog.tuning;
const statsOf = (blueprint: Blueprint) =>
  vesselStats(staged(blueprint, sim.catalog), sim.catalog, {
    gravityMS2: 9.80665,
    control: { minRadS2: tuning.turnAcceleration.minRadS2, maxRadS2: tuning.turnAcceleration.maxRadS2, warnFraction: tuning.thrustOffsetWarnFraction },
  });

describe('the builder’s centre-of-thrust marker', () => {
  it('marks the first stage until another is chosen', () => {
    const stats = statsOf(starterRocket());
    expect(markedStage(stats, null)).toBe(stats.stages[0]);
    const last = stats.stages.at(-1)!;
    expect(markedStage(stats, last.stage)).toBe(last);
  });

  it('moves to the chosen stage’s engines', () => {
    const blueprint = starterRocket();
    const assembly = assemble(blueprint, sim.catalog);
    const stats = statsOf(blueprint);
    const lander = stats.stages.at(-1)!;
    const landerEngine = assembly.allParts.find((part) => part.instanceId === lander.engineId)!;
    expect(builderMarkers(assembly, stats, lander.stage).thrust?.at.y).toBe(landerEngine.bottomM);
    expect(builderMarkers(assembly, stats, null).thrust?.at.y).toBeCloseTo(0, 9);
  });

  it('follows the chosen stage’s off-centre warning: a lopsided first stage warns, the core stage after it does not', () => {
    const blueprint = boosterRocket({ sides: ['left'] });
    const assembly = assemble(blueprint, sim.catalog);
    const stats = statsOf(blueprint);
    const first = markedStage(stats, null)!;
    expect(first.engineIds).toContain('be-l');
    expect(builderMarkers(assembly, stats, null).thrust?.warning).toBe(true);
    // After the booster drops, the core engine alone burns on the axis.
    const coreStage = stats.stages.find((stage) => !stage.engineIds.includes('be-l'))!;
    const marker = builderMarkers(assembly, stats, coreStage.stage).thrust!;
    expect(marker.warning).toBe(false);
    expect(marker.at.x).toBeCloseTo(-0, 12);
  });

  it('shows no marker for a chosen stage that burns nothing', () => {
    const stats = statsOf(starterRocket());
    expect(markedStage(stats, 99)).toBeNull();
  });
});
