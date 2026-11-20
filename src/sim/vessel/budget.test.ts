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
    expect(legs.map((candidate) => candidate.id)).toEqual([
      'cradleOrbit', 'lumenFlyby', 'lumenOrbit', 'lumenLanding', 'return',
      'emberTransfer', 'emberOrbit', 'emberLanding', 'vesperTransfer', 'vesperOrbit', 'vesperLanding', 'rustTransfer', 'rustOrbit', 'rustLanding',
    ]);
    expect(leg('lumenLanding').cumulativeMS).toBeCloseTo(leg('cradleOrbit').legMS + leg('lumenFlyby').legMS + leg('lumenOrbit').legMS + leg('lumenLanding').legMS, 9);
    expect(leg('return').cumulativeMS).toBe(leg('return').legMS);
  });

  it('the planets: figures worked by hand (Rust transfer about 1.1 km/s from the parking orbit, capture about 640 m/s)', () => {
    // Departure from 740 km: v_inf about 925 m/s, so sqrt(925² + 2μ/r) − v_circ.
    expect(leg('rustTransfer').legMS).toBeGreaterThan(1050);
    expect(leg('rustTransfer').legMS).toBeLessThan(1150);
    expect(leg('rustOrbit').legMS).toBeGreaterThan(550);
    expect(leg('rustOrbit').legMS).toBeLessThan(750);
    // Rust landing from orbit: the circular speed at its surface, sqrt(4.3e11 / 3.4e5) = 1,125 m/s.
    expect(leg('rustLanding').legMS).toBeCloseTo(1124.6, 0);
    // Vesper lands on air and a parachute; Ember on its engine alone.
    expect(leg('vesperLanding').legMS).toBe(0);
    expect(leg('emberLanding').legMS).toBeCloseTo(Math.sqrt(2.1e11 / 2.4e5), 0);
    expect(leg('rustLanding').cumulativeMS).toBeCloseTo(leg('cradleOrbit').legMS + leg('rustTransfer').legMS + leg('rustOrbit').legMS + leg('rustLanding').legMS, 9);
  });

  it('the starter rocket reaches Rust and Vesper, but not Ember (its budget is by the engineer’s figures, a hand check)', () => {
    const stats = vesselStats(staged(starterRocket(), testCatalog()), testCatalog(), { gravityMS2: 9.81, seaLevelPressurePa: 0 });
    expect(stats.totalVacuumDeltaVMS).toBeGreaterThan(leg('rustLanding').cumulativeMS);
    expect(stats.totalVacuumDeltaVMS).toBeGreaterThan(leg('vesperLanding').cumulativeMS);
    expect(stats.totalVacuumDeltaVMS).toBeLessThan(leg('emberLanding').cumulativeMS);
  });

  it('the starter rocket, which lands on Lumen in mission.test.ts, has the Δv the budget asks for with room to spare', () => {
    const stats = vesselStats(staged(starterRocket(), testCatalog()), testCatalog(), { gravityMS2: 9.81, seaLevelPressurePa: 0 });
    const spare = stats.totalVacuumDeltaVMS - leg('lumenLanding').cumulativeMS;
    // The scripted flight lands with about 900 m/s to spare; the budget is generous by a few hundred, never short.
    expect(spare).toBeGreaterThan(0);
    expect(spare).toBeLessThan(2500);
  });
});
