import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { deltaVBudget } from './budget';
import { starterRocket, testCatalog } from '../testing/catalog';
import { staged, vesselStats } from './deltaV';

const sim = testSim();

describe('the Δv budget', () => {
  const legs = deltaVBudget(sim.bodies);
  const leg = (id: string) => legs.find((candidate) => candidate.id === id)!;

  it('matches hand-worked figures', () => {
    // v_circ at 740 km from Cradle's centre: sqrt(4.0182e12 / 7.4e5) = 2330 m/s; plus the ascent allowance.
    expect(leg('cradleOrbit').legMS).toBeCloseTo(2330.3 + 1050, 0);
    // Hohmann 740 km -> 11,500 km about Cradle.
    // (The map's transfer helper shows about 865 m/s for the same burn.)
    expect(leg('lumenFlyby').legMS).toBeGreaterThan(850);
    expect(leg('lumenFlyby').legMS).toBeLessThan(880);
    // Landing from orbit on Lumen: its surface circular speed, sqrt(5.184e10 / 1.8e5) = 536.7 m/s.
    expect(leg('lumenLanding').legMS).toBeCloseTo(536.66, 1);
  });

  it('adds up, in order, and the return stands alone', () => {
    expect(legs.map((candidate) => candidate.id)).toEqual(['cradleOrbit', 'lumenFlyby', 'lumenOrbit', 'lumenLanding', 'return']);
    expect(leg('lumenLanding').cumulativeMS).toBeCloseTo(leg('cradleOrbit').legMS + leg('lumenFlyby').legMS + leg('lumenOrbit').legMS + leg('lumenLanding').legMS, 9);
    expect(leg('return').cumulativeMS).toBe(leg('return').legMS);
  });

  it('the starter rocket, which lands on Lumen in mission.test.ts, has the Δv the budget asks for with room to spare', () => {
    const stats = vesselStats(staged(starterRocket(), testCatalog()), testCatalog(), { gravityMS2: 9.81, seaLevelPressurePa: 0 });
    const spare = stats.totalVacuumDeltaVMS - leg('lumenLanding').cumulativeMS;
    // The scripted flight lands with about 900 m/s to spare; the budget is generous by a few hundred, never short.
    expect(spare).toBeGreaterThan(0);
    expect(spare).toBeLessThan(2500);
  });
});
