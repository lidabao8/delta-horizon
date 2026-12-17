import { describe, expect, it } from 'vitest';
import { testCatalog } from '../testing/catalog';
import { assemble } from '../vessel/assemble';
import { blueprintFromStack } from '../vessel/blueprint';
import { cooledTo, fullAblatorKg, heatFluxWm2, leadingParts, maxTempK, partCoolingTimeS, stepHeat } from './heat';

const catalog = testCatalog();
const tuning = catalog.tuning.heat!;
const withShield = assemble(blueprintFromStack('S', [{ id: 'shield', partId: 'heat-shield' }, { id: 'chute', partId: 'parachute' }, { id: 'capsule', partId: 'capsule' }]), catalog);
const bare = assemble(blueprintFromStack('B', [{ id: 'chute', partId: 'parachute' }, { id: 'capsule', partId: 'capsule' }]), catalog);

describe('heat flux', () => {
  it('is k·√ρ·v³ times the extra power of speed, and zero in vacuum', () => {
    const flux = heatFluxWm2(tuning, 0.01, 2500);
    expect(flux).toBeCloseTo(tuning.fluxCoefficient * 0.1 * 2500 ** 3, 3);
    expect(heatFluxWm2(tuning, 0, 3000)).toBe(0);
    // Faster is far hotter: the fast return from Lumen against an orbital one.
    expect(heatFluxWm2(tuning, 0.006, 2700) / heatFluxWm2(tuning, 0.006, 2070)).toBeGreaterThan(3);
  });
});

describe('the part the air meets', () => {
  it('is the top going nose-first and the bottom going tail-first', () => {
    expect(leadingParts(bare, true).map((part) => part.instanceId)).toEqual(['chute']);
    expect(leadingParts(bare, false).map((part) => part.instanceId)).toEqual(['capsule']);
  });
});

describe('stepping heat', () => {
  it('leaves a cold vessel untouched (the same state back: nothing allocated)', () => {
    expect(stepHeat(undefined, 10, 1 / 60, leadingParts(bare, true), 0, bare, tuning).heat).toBeUndefined();
  });

  it('warms the leading part by flux × area × dt over its heat capacity', () => {
    const lead = leadingParts(bare, true);
    const flux = 1e6;
    const { heat } = stepHeat(undefined, 1, 1, lead, flux, bare, tuning);
    const chute = lead[0]!;
    const expected = tuning.equilibriumK + (flux * (Math.PI / 4) * chute.diameterM ** 2) / (chute.dryMassKg * tuning.specificHeatJKgK);
    expect(heat!.tempsK['chute']).toBeCloseTo(expected, 6);
    expect(heat!.tempsK['capsule']).toBeUndefined();
  });

  it('loses the first part over its limit, but no sooner than the fastest burn however hot the air', () => {
    const lead = leadingParts(bare, true);
    const fastest = tuning.fastestBurnS!;
    const early = stepHeat(undefined, fastest - 0.5, fastest - 0.5, lead, 1e12, bare, tuning);
    expect(early.failedPartId).toBeNull();
    const result = stepHeat(early.heat, fastest + 0.5, 1, lead, 1e12, bare, tuning);
    expect(result.failedPartId).toBe('chute');
    expect(result.peakFraction).toBeGreaterThan(1);
  });

  it('a shield loses its ablator no faster than the fastest burn', () => {
    const lead = leadingParts(withShield, true);
    const full = fullAblatorKg(lead[0]!);
    const { heat } = stepHeat(undefined, 1, 1, lead, 1e12, withShield, tuning);
    expect(heat!.ablatorKg['shield']).toBeCloseTo(full * (1 - 1 / tuning.fastestBurnS!), 9);
  });

  it('a heat shield spends its ablator and stays cool until it is gone', () => {
    const lead = leadingParts(withShield, true);
    const shield = lead[0]!;
    expect(lead.map((part) => part.instanceId)).toEqual(['shield']);
    const full = fullAblatorKg(shield);
    expect(full).toBeGreaterThan(0);
    const first = stepHeat(undefined, 1, 1, lead, 1e7, withShield, tuning);
    expect(first.heat!.tempsK['shield']).toBeUndefined();
    expect(first.heat!.ablatorKg['shield']).toBeLessThan(full);
    expect(first.failedPartId).toBeNull();
    // Burn it all: then the shield itself heats, and over its limit it is lost.
    let heat = first.heat;
    let failed: string | null = null;
    for (let t = 2; t < 400 && failed === null; t += 1) {
      const next = stepHeat(heat, t, 1, lead, 1e7 * 20, withShield, tuning);
      heat = next.heat;
      failed = next.failedPartId;
    }
    expect(heat!.ablatorKg['shield']).toBe(0);
    expect(failed).toBe('shield');
    expect(maxTempK(shield, tuning)).toBe(2400);
  });

  it('cooling in closed form is the same in one long step as in many short ones (a rails warp catch-up)', () => {
    const lead = leadingParts(bare, true);
    const hot = stepHeat(undefined, 0, 1, lead, 2e5, bare, tuning).heat!;
    const oneStep = stepHeat(hot, 150, 0, [], 0, bare, tuning).heat;
    let many = hot;
    for (let t = 1; t <= 150; t += 1) many = stepHeat(many, t, 0, [], 0, bare, tuning).heat ?? many;
    const a = oneStep?.tempsK['chute'] ?? tuning.equilibriumK;
    const b = many.tempsK['chute'] ?? tuning.equilibriumK;
    expect(a).toBeCloseTo(b, 6);
    // And it is back at equilibrium, forgotten, after enough time.
    expect(stepHeat(hot, 1e6, 0, [], 0, bare, tuning).heat).toBeUndefined();
  });

  it('the readout and the step cool a hot part the same way, to any later time (cooledTo)', () => {
    const lead = leadingParts(bare, true);
    const hot = stepHeat(undefined, 0, 1, lead, 2e5, bare, tuning).heat!;
    const later = stepHeat(hot, 90, 0, [], 0, bare, tuning).heat!;
    expect(cooledTo(hot, 90, tuning)['chute']).toBe(later.tempsK['chute']);
  });
});

/** 2026-12-17 (the user: leftover heat should "cool much faster"). */
describe('cooling of leftover heat', () => {
  it('a part nothing heats sheds most of its heat in a few minutes', () => {
    const hot = { timeS: 0, tempsK: { chute: 1000 }, ablatorKg: {} };
    const later = stepHeat(hot, 180, 0, [], 0, bare, tuning).heat!;
    const left = (later.tempsK['chute']! - tuning.equilibriumK) / (1000 - tuning.equilibriumK);
    expect(left).toBeLessThan(0.1);
  });

  it('a part under steady heating cools at the old, slow rate, so heat hazards are as before', () => {
    expect(partCoolingTimeS(tuning, 1)).toBeCloseTo(tuning.coolingTimeS, 3);
    expect(partCoolingTimeS(tuning, 0)).toBe(tuning.idleCoolingTimeS);
  });

  it('the cooling rate changes smoothly with the heating, with no step', () => {
    let last = 1 / partCoolingTimeS(tuning, 0);
    for (let rate = 0.0005; rate <= 0.3; rate += 0.0005) {
      const now = 1 / partCoolingTimeS(tuning, rate);
      expect(Math.abs(now - last)).toBeLessThan((1 / tuning.idleCoolingTimeS!) * 0.03);
      last = now;
    }
  });
});
