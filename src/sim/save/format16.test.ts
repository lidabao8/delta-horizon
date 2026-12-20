import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { starterRocket, testCatalog } from '../testing/catalog';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';
import { findScenario } from '../world/scenarios';
import { emptyRecords, withLanding } from '../world/records';

/** Milestone UX: save format 16 (optional sandbox cheats, planted flags, lights, records beside the world). */
const sim = testSim();
const catalog = testCatalog();
const fixture = (name: string): any => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));

const withoutDesign = ({ blueprint: _b, propellant: _p, ...rest }: any): any => rest;

describe('save format 16', () => {
  it('a format 15 save loads with no flags, lights off, no cheats and no records, and saves in the current format otherwise unchanged', () => {
    const raw = fixture('save-v15-orbit.json');
    expect(raw.formatVersion).toBe(15);
    const loaded = deserializeSave(raw, catalog, 'v15');
    expect(loaded.world.flags).toBeUndefined();
    expect(loaded.world.rules.infinitePropellant).toBeUndefined();
    for (const vessel of loaded.world.vessels) expect(vessel.lightsOn).toBeUndefined();
    expect(loaded.records).toBeUndefined();
    const saved = serializeSave(loaded, catalog);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    // Later formats rescale old blueprints (design format 5, 0.8×) and clamp propellant to the new tanks (version 19); those
    // have their own tests. Everything else in the world is as saved.
    const plain = (world: any): any => ({ ...world, vessels: world.vessels.map(withoutDesign) });
    expect(JSON.stringify(plain(saved.world))).toBe(JSON.stringify(plain(raw.world)));
  });

  it('flags, lights, cheats and records save and load the same, bit for bit', () => {
    const world = findScenario('pad').build(sim, starterRocket());
    const marked = {
      ...world,
      rules: { ...world.rules, infinitePropellant: true as const, noCrashDamage: true as const },
      flags: [{ bodyId: 'lumen', longitudeRad: 1.25, name: 'First on Lumen', timeS: 4321.5 }],
      vessels: world.vessels.map((vessel) => ({ ...vessel, lightsOn: true as const })),
    };
    const records = withLanding({ ...emptyRecords(), highestM: { cradle: 123456.5 } }, 'lumen');
    const saved = serializeSave({ world: marked, revertToLaunch: null, revertToBuilder: null, records }, catalog);
    const again = deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'marked');
    expect(again.world.flags).toEqual(marked.flags);
    expect(again.world.rules.noCrashDamage).toBe(true);
    expect(again.world.vessels[0]!.lightsOn).toBe(true);
    expect(again.records).toEqual(records);
    expect(JSON.stringify(serializeSave(again, catalog))).toBe(JSON.stringify(saved));
  });
});
