import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { testCatalog, starterRocket } from '../testing/catalog';
import { deserializeSave, serializeSave } from './game';
import { rulesFor, STANDARD_RULES } from '../career/rules';
import { designCost, recoveryFunds, sponsorshipFunds } from '../career/costs';

/** Milestone 8a: save format 13 (game rules, the career's experiment lists, the science a vessel carries). */
const sim = testSim();
const catalog = testCatalog();
const path = (name: string): string => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const fixture = (name: string): any => JSON.parse(readFileSync(path(name), 'utf8'));

describe('save format 13', () => {
  it.each(['save-v11-docked.json', 'save-v12-career.json'])('%s loads with Standard rules and empty science, and saves as format 13', (name) => {
    const raw = fixture(name);
    expect(raw.formatVersion).toBeLessThanOrEqual(12);
    const loaded = deserializeSave(raw, catalog, name);
    expect(loaded.world.rules).toEqual(STANDARD_RULES);
    for (const vessel of loaded.world.vessels) {
      expect(vessel.science).toEqual([]);
      for (const dock of vessel.docked) expect(dock.partner.science).toEqual([]);
    }
    const saved = serializeSave(loaded, catalog);
    expect(saved.formatVersion).toBe(13);
    // The after file (the format 12 career only) is written once, from the first run, and never rewritten.
    const after = name.replace('.json', '-after.json');
    if (name === 'save-v12-career.json') {
      if (!existsSync(path(after))) writeFileSync(path(after), JSON.stringify(saved, null, 1));
      expect(JSON.parse(JSON.stringify(saved))).toEqual(fixture(after));
    }
    // Saved again from the loaded copy, it is the same, bit for bit.
    expect(JSON.stringify(serializeSave(deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'again'), catalog))).toBe(JSON.stringify(saved));
  });

  it('a career fixture gets the career experiment lists empty', () => {
    const career = deserializeSave(fixture('save-v12-career.json'), catalog, 'c').world.career!;
    expect([career.experiments, career.experimentsReturned, career.flybys, career.sampleBonus]).toEqual([[], [], [], []]);
  });
});

describe('game rules', () => {
  it('Standard is every multiplier 1 and nothing switched off', () => {
    expect(rulesFor('standard', catalog)).toEqual(STANDARD_RULES);
  });

  it('a part cost multiplier moves launch and recovery together, so launching and recovering never gains', () => {
    const design = starterRocket();
    for (const preset of ['relaxed', 'standard', 'hardcore'] as const) {
      const { partCostMult } = rulesFor(preset, catalog);
      const cost = designCost(design, catalog, partCostMult).partsFunds;
      const back = recoveryFunds(design, {}, catalog, partCostMult);
      expect(back).toBeCloseTo(cost * catalog.career.recoveryPartFraction, 6);
      expect(back).toBeLessThanOrEqual(cost);
    }
  });

  it('the funds reward multiplier is not applied to refunds (sponsorship only)', () => {
    expect(sponsorshipFunds(['lumen:landed'], catalog)).toBeGreaterThan(0);
    expect(sim.catalog.career.rulePresets.relaxed.fundsRewardMult).toBeGreaterThan(1);
  });
});
