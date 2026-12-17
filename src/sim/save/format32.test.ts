import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allowed } from '../career/tech';
import { rulesFor } from '../career/rules';
import { newCareer } from '../career/state';
import { testSim } from '../testing/sim';
import { emptyRecords } from '../world/records';
import { emptyWorld, type WorldState } from '../world/state';
import { deserializeSave, FUSION_SPLIT_GRANTS, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 32 (Milestone X): the Fusion node split into four and star targets behind Stellar cartography. A career that
 * researched `fusion` gets Fusion reactors, Droplet radiators, Zero boil-off cryo and Stellar cartography, so every part it could
 * build before (the Cryo-Cooler, the Fusion Power Plant) and every target it could choose stay. Nothing else changes.
 */
const sim = testSim();
const catalog = sim.catalog;
const fixtureUrl = (name: string): URL => new URL(`./fixtures/${name}`, import.meta.url);
const V31 = 'save-v31-science-fusion.json';

/** The node ids of format 31's tree up to and including Fusion, plus Antimatter physics: a Science game ready for antimatter. */
const V31_RESEARCHED = [
  'start', 'basics', 'staging', 'tankage', 'sas', 'heavyTankage', 'navigation', 'solidMotors', 'heatShields', 'deepThrottle',
  'vacuumEngine', 'landerEngine', 'sideBoosters', 'landingLegs', 'docking', 'instruments', 'fields', 'surfaceScience', 'probes',
  'solarPower', 'dishes', 'relays', 'attitude', 'heavyLift', 'electric', 'advancedSolar', 'rtgPower', 'nuclear', 'fission',
  'aerobraking', 'fusion', 'launchpad2', 'launchpad3', 'antimatter-physics',
];

function scienceGame(researched: string[]): WorldState {
  return { ...emptyWorld(), career: { ...newCareer(catalog), science: 1234.5, researched }, rules: rulesFor('standard', catalog, true) };
}

const saveOf = (world: WorldState): Record<string, unknown> =>
  JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null, records: emptyRecords() }, catalog))) as Record<string, unknown>;

describe('save format 32', () => {
  it('is the current format', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(32);
  });

  it('loads a version 31 Science game that researched Fusion and Antimatter physics with the whole Fusion era and Stellar cartography', () => {
    if (!existsSync(fixtureUrl(V31))) {
      // Made once from this code: format 31 could hold exactly this career (every id existed then).
      writeFileSync(fixtureUrl(V31), `${JSON.stringify({ ...saveOf(scienceGame(V31_RESEARCHED)), formatVersion: 31 }, null, 2)}\n`);
    }
    const raw = JSON.parse(readFileSync(fixtureUrl(V31), 'utf8')) as { formatVersion: number; world: { career: { researched: string[] } } };
    expect(raw.formatVersion).toBe(31);
    expect(raw.world.career.researched).not.toContain('fusion-reactors');
    const loaded = deserializeSave(raw, catalog, 'v31');
    const career = loaded.world.career!;
    expect(career.researched).toEqual([...V31_RESEARCHED, ...FUSION_SPLIT_GRANTS]);
    expect(career.science).toBe(1234.5);
    const rules = allowed(career, catalog);
    for (const part of ['fusion-drive', 'fusion-torch', 'cryo-tank', 'cryo-cooler', 'fusion-power-plant', 'penning-trap-1', 'accelerator-ring-1', 'droplet-radiator']) {
      expect(rules.parts?.has(part), part).toBe(true);
    }
    expect(rules.starTargets).toBe(true);
    // Written back, it is the same game with only the granted nodes added.
    const saved = JSON.parse(JSON.stringify(serializeSave(loaded, catalog))) as { formatVersion: number; world: Record<string, unknown> };
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(saved.world).toEqual({ ...raw.world, career: { ...raw.world.career, researched: [...V31_RESEARCHED, ...FUSION_SPLIT_GRANTS] } });
  });

  it('gives nothing to a version 31 game that had not researched Fusion, or that already has the new nodes', () => {
    const early = { ...saveOf(scienceGame(['start', 'basics', 'nuclear'])), formatVersion: 31 };
    expect(deserializeSave(early, catalog, 'early').world.career!.researched).toEqual(['start', 'basics', 'nuclear']);
    const sandbox = { ...saveOf({ ...emptyWorld() }), formatVersion: 31 };
    expect(deserializeSave(sandbox, catalog, 'sandbox').world.career).toBeNull();
    const already = { ...saveOf(scienceGame(['start', 'fusion', 'fusion-reactors'])), formatVersion: 31 };
    expect(deserializeSave(already, catalog, 'already').world.career!.researched).toEqual(['start', 'fusion', 'fusion-reactors', 'droplet-radiators', 'zero-boiloff-cryo', 'stellar-cartography']);
  });

  it('round-trips a format 32 career exactly', () => {
    const world = scienceGame([...V31_RESEARCHED, 'deep-space-network']);
    const again = deserializeSave(saveOf(world), catalog, 'again');
    expect(again.world.career).toEqual(world.career);
  });
});
