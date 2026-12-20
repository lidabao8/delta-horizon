import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { testCatalog, starterRocket } from '../testing/catalog';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';
import { findScenario } from '../world/scenarios';

/** Milestone 9: save format 15 (a vessel may carry charge; absent means full). */
const sim = testSim();
const catalog = testCatalog();
const fixture = (name: string): any => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));

const withoutDesign = ({ blueprint: _b, propellant: _p, ...rest }: any): any => rest;

describe('save format 15', () => {
  it('a format 14 save loads with every vessel at full charge and saves in the current format unchanged otherwise', () => {
    const raw = fixture('save-v14-orbit.json');
    expect(raw.formatVersion).toBe(14);
    const loaded = deserializeSave(raw, catalog, 'v14');
    for (const vessel of loaded.world.vessels) expect(vessel.chargeJ).toBeUndefined();
    const saved = serializeSave(loaded, catalog);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    // Later formats rescale old blueprints (design format 5, 0.8×) and clamp propellant to the new tanks (version 19); those
    // have their own tests. Everything else on each vessel is as saved.
    expect(JSON.stringify(saved.world.vessels.map(withoutDesign))).toBe(JSON.stringify(raw.world.vessels.map(withoutDesign)));
  });

  it('a vessel carrying charge saves and loads the same, bit for bit', () => {
    const world = findScenario('pad').build(sim, starterRocket());
    const low = { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, chargeJ: 12345.678 })) };
    const saved = serializeSave({ world: low, revertToLaunch: null, revertToBuilder: null }, catalog);
    const again = deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'low');
    expect(again.world.vessels[0]!.chargeJ).toBe(12345.678);
    expect(JSON.stringify(serializeSave(again, catalog))).toBe(JSON.stringify(saved));
  });
});
