import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { testCatalog, starterRocket } from '../testing/catalog';
import { deserializeSave, serializeSave } from './game';
import { rulesFor, STANDARD_RULES } from '../career/rules';
import { findScenario } from '../world/scenarios';

/** Milestone 10: save format 14 (the rules' heat multiplier and structure switch; a vessel's heat). */
const sim = testSim();
const catalog = testCatalog();
const fixture = (name: string): any => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));

describe('save format 14', () => {
  it.each(['save-v12-career.json', 'save-v11-docked.json'])('%s loads with Standard heat rules and saves as format 14', (name) => {
    const loaded = deserializeSave(fixture(name), catalog, name);
    expect(loaded.world.rules).toEqual(STANDARD_RULES);
    expect(loaded.world.rules.heatMultiplier).toBe(1);
    expect(loaded.world.rules.structureFailure).toBe(true);
    for (const vessel of loaded.world.vessels) expect(vessel.heat).toBeUndefined();
    expect(serializeSave(loaded, catalog).formatVersion).toBe(14);
  });

  it('a vessel carrying heat saves and loads the same, bit for bit', () => {
    const world = findScenario('pad').build(sim, starterRocket());
    const hot = { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, heat: { timeS: 12.5, tempsK: { capsule: 640.25 }, ablatorKg: { shield: 31.5 } } })) };
    const saved = serializeSave({ world: hot, revertToLaunch: null, revertToBuilder: null }, catalog);
    const again = deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'hot');
    expect(again.world.vessels[0]!.heat).toEqual({ timeS: 12.5, tempsK: { capsule: 640.25 }, ablatorKg: { shield: 31.5 } });
    expect(JSON.stringify(serializeSave(again, catalog))).toBe(JSON.stringify(saved));
  });

  it('every preset sets a heat multiplier from 0 to 2', () => {
    for (const preset of ['relaxed', 'standard', 'hardcore'] as const) {
      const { heatMultiplier } = rulesFor(preset, catalog);
      expect(heatMultiplier).toBeGreaterThanOrEqual(0);
      expect(heatMultiplier).toBeLessThanOrEqual(2);
    }
    expect(rulesFor('standard', catalog)).toEqual(STANDARD_RULES);
  });
});
