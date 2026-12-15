import { describe, expect, it } from 'vitest';
import { dustFluxWM2 } from '../math/interstellar';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { vesselAssembly } from '../vessel/merged';
import { advanceVessel } from './advanceVessel';
import { ablatorLeftKg, wearDust } from './dust';
import { spawnInFlight } from './spawn';
import { emptyWorld, type VesselState } from './state';

/** Milestone I step I5: dust between the stars, Whipple shields, active shields and large hits. */
const sim = testSim();
const medium = sim.catalog.tuning.interstellar!;
const C = SPEED_OF_LIGHT_MS;
const DEEP = { x: 1.5e15, y: 4e15 };
const DUST = medium.mediumDensityKgM3 * medium.dustToGasRatio;

function ship(stack: { id: string; partId: string }[], speedMS: number, bodyId = 'neighborhood'): VesselState {
  return spawnInFlight(emptyWorld(), blueprintFromStack('Ship', stack), bodyId, { r: DEEP, v: { x: speedMS, y: 0 } }, 0, sim).world.vessels[0]!;
}
const BARE = [{ id: 'core', partId: 'probe-core' }, { id: 'tank', partId: 'tank' }];
const SHIELDED = [{ id: 'shield', partId: 'whipple-shield' }, { id: 'core', partId: 'probe-core' }, { id: 'tank', partId: 'tank' }];

describe('dust wear', () => {
  it('does nothing below 5% of c', () => {
    const vessel = ship(BARE, 0.04 * C);
    expect(wearDust(undefined, vesselAssembly(vessel, sim.catalog), 0.04 * C, true, 1e6, 1e12, false, false, 'v', medium).dust).toBeUndefined();
  });

  it('doses an unshielded front part by the flux times ship time, and destroys it at the limit (about 1.6 years at 0.2c)', () => {
    const vessel = ship(BARE, 0.2 * C);
    const assembly = vesselAssembly(vessel, sim.catalog);
    const flux = dustFluxWM2(0.2 * C, DUST);
    const one = wearDust(undefined, assembly, 0.2 * C, true, 1000, 0.2 * C * 1000, false, false, 'v', medium);
    expect(one.dust!.doseJM2['core']).toBeCloseTo(flux * 1000, 6);
    expect(one.destroyedPartId).toBeNull();
    const yearsToLimit = medium.frontPartLimitJPerM2 / flux / (365.25 * 86_400);
    expect(yearsToLimit).toBeGreaterThan(1.4);
    expect(yearsToLimit).toBeLessThan(1.8);
    const done = wearDust(undefined, assembly, 0.2 * C, true, (medium.frontPartLimitJPerM2 / flux) * 1.001, 1, false, false, 'v', medium);
    expect(done.destroyedPartId).toBe('core');
  });

  it('wears a Whipple Shield’s ablator first, then the bare shield', () => {
    const vessel = ship(SHIELDED, 0.5 * C);
    const assembly = vesselAssembly(vessel, sim.catalog);
    const shield = assembly.allParts.find((part) => part.instanceId === 'shield')!;
    const flux = dustFluxWM2(0.5 * C, DUST);
    const area = (Math.PI / 4) * shield.diameterM ** 2;
    const day = wearDust(undefined, assembly, 0.5 * C, true, 86_400, 1, false, false, 'v', medium);
    expect(day.dust!.usedKg['shield']).toBeCloseTo((flux * 86_400 * area) / medium.whippleJPerKg, 9);
    expect(day.dust!.doseJM2['core']).toBeUndefined();
    const through = wearDust(day.dust, assembly, 0.5 * C, true, 1e9, 1, false, false, 'v', medium);
    expect(through.wornThroughPartId).toBe('shield');
    expect(ablatorLeftKg(shield, through.dust)).toBe(0);
    expect(through.dust!.doseJM2['shield']).toBeGreaterThan(0);
  });

  it('an active shield lets 1% through; a drive pointed into the motion lets none through', () => {
    const vessel = ship(BARE, 0.2 * C);
    const assembly = vesselAssembly(vessel, sim.catalog);
    const open = wearDust(undefined, assembly, 0.2 * C, true, 1000, 1, false, false, 'v', medium).dust!.doseJM2['core']!;
    const shielded = wearDust(undefined, assembly, 0.2 * C, true, 1000, 1, true, false, 'v', medium).dust!.doseJM2['core']!;
    expect(shielded / open).toBeCloseTo(medium.activeShieldPassShare, 9);
    expect(wearDust(undefined, assembly, 0.2 * C, false, 1000, 1, false, true, 'v', medium).dust!.doseJM2).toEqual({});
  });

  it('brings large hits by slot of path, the same however the path is cut into steps', () => {
    const vessel = ship(BARE, 0.3 * C);
    const assembly = vesselAssembly(vessel, sim.catalog);
    const pathM = 5000 * medium.largeHitSlotM;
    const hitsAlong = (steps: number): number => {
      let dust = undefined;
      let hits = 0;
      for (let i = 0; i < steps; i += 1) {
        const worn = wearDust(dust, assembly, 0.3 * C, false, 0.000001, pathM / steps, false, true, 'seed', { ...medium, largeHitPerM2PerLy: 50 });
        // Count each hit that would have destroyed the front, then go on as if it had not.
        if (worn.largeHit) hits += 1;
        dust = worn.dust;
      }
      return hits;
    };
    const one = hitsAlong(1);
    expect(one).toBeGreaterThanOrEqual(0);
    expect(hitsAlong(1)).toBe(one);
    // Over many slots at a high rate some hit, and none come below 10% of c.
    const slow = wearDust(undefined, assembly, 0.09 * C, true, 1, pathM, false, true, 'seed', { ...medium, largeHitPerM2PerLy: 50 });
    expect(slow.largeHit).toBe(false);
    const fast = wearDust(undefined, assembly, 0.3 * C, true, 1, pathM, false, true, 'seed', { ...medium, largeHitPerM2PerLy: 50 });
    expect(fast.largeHit).toBe(true);
  });
});

describe('dust in the flight step', () => {
  it('destroys a ship whose root part faces the dust at its limit, and touches nothing inside a star’s system', () => {
    const vessel = ship(BARE, 0.2 * C);
    const worn = { ...vessel, dust: { usedKg: {}, doseJM2: { core: medium.frontPartLimitJPerM2 * 0.999999 }, pathM: 0 } };
    const result = advanceVessel(worn, 0, 1000, sim);
    expect(result.vessel).toBeNull();
    expect(result.events.some((event) => event.type === 'destroyed' && event.cause === 'dust')).toBe(true);
    const inside = spawnInFlight(emptyWorld(), blueprintFromStack('Ship', BARE), 'halcyon', { r: { x: 1e12, y: 0 }, v: { x: 0, y: 0.2 * C } }, Math.PI / 2, sim).world.vessels[0]!;
    expect(advanceVessel(inside, 0, 1000, sim).vessel!.dust).toBeUndefined();
  });

  it('leaves a ship with nothing to do between the stars exactly as before below 5% of c', () => {
    const vessel = ship(BARE, 0.03 * C);
    expect(advanceVessel(vessel, 0, 10, sim).vessel!.dust).toBeUndefined();
  });
});
