import { describe, expect, it } from 'vitest';
import { starterRocket, testCatalog } from '../sim/testing/catalog';
import { assemble } from '../sim/vessel/assemble';
import { vesselStats } from '../sim/vessel/deltaV';
import { engineerSummary } from './engineerPanel';
import { formatClock, formatMass, formatSpeed } from './format';

describe("the engineer's panel", () => {
  const stats = vesselStats(assemble(starterRocket(), testCatalog()), { gravityMS2: 9.81 });
  const summary = engineerSummary(stats);

  it('shows exactly the figures the Δv calculation gives for the same blueprint', () => {
    expect(summary.rows).toHaveLength(stats.stages.length);
    stats.stages.forEach((stage, index) => {
      const row = summary.rows[index]!;
      expect(row.stage).toBe(String(stage.stageNumber));
      expect(row.deltaVVacuum).toBe(formatSpeed(stage.vacuum.deltaVMS));
      expect(row.deltaVSeaLevel).toBe(formatSpeed(stage.seaLevel.deltaVMS));
      expect(row.twrVacuum).toBe(stage.vacuum.twrAtIgnition.toFixed(2));
      expect(row.twrSeaLevel).toBe(stage.seaLevel.twrAtIgnition.toFixed(2));
      expect(row.burnTime).toBe(formatClock(stage.burnTimeS).slice(3));
    });
    expect(summary.totalMass).toBe(formatMass(stats.totalMassKg));
    expect(summary.totalDeltaVVacuum).toBe(formatSpeed(stats.totalVacuumDeltaVMS));
    expect(summary.totalDeltaVSeaLevel).toBe(formatSpeed(stats.totalSeaLevelDeltaVMS));
  });

  it('reads sensibly for the starter rocket', () => {
    expect(summary.rows.map((row) => row.stage)).toEqual(['1', '2', '3']);
    expect(summary.rows[0]!.twrSeaLevel).toBe('1.43');
    expect(summary.rows[2]!.thrustLimit).toBe('10%');
    expect(summary.totalMass).toBe('25.02 t');
    expect(summary.rows[0]!.deltaVVacuum).toMatch(/^2,1\d\d m\/s$/);
  });
});
