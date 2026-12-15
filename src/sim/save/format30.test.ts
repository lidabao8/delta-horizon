import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { emptyRecords, firstsReached, withDriveArrival, withStarArrival } from '../world/records';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld, type WorldState } from '../world/state';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 30 (Milestone I): a vessel's `dust` (shield ablator used, front-part dose, path flown through dust) and `laserLit`,
 * and the first ramjet and sail trips among the records. All optional; absent means no dust met, no light on the sails and no such
 * trips. The migration from 29 changes nothing.
 */
const sim = testSim();
const catalog = sim.catalog;
const fixtureUrl = (name: string): URL => new URL(`./fixtures/${name}`, import.meta.url);
const V29 = 'save-v29-ramjet-cruise.json';

/** A shielded ramjet ship cruising between the stars, its ramjet on, as a format 29 save could hold it (no dust yet). */
function ramjetShip(): WorldState {
  const blueprint = blueprintFromStack('Scoop', [
    { id: 'core', partId: 'probe-core' },
    { id: 'shield', partId: 'whipple-shield' },
    { id: 'pack', partId: 'battery-pack' },
    { id: 'ramjet', partId: 'bussard-ramjet' },
  ]);
  const spawned = spawnInFlight(emptyWorld(), blueprint, 'neighborhood', { r: { x: 2.1e14, y: 1.6e14 }, v: { x: 1.2e7, y: 9e6 } }, 0.6435, sim).world;
  return { ...spawned, timeS: 3.3e6, vessels: spawned.vessels.map((vessel) => ({ ...vessel, clockLagS: 812.5, machines: { ramjet: true as const } })) };
}

describe('save format 30', () => {
  it('is the current format', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(30);
  });

  it('loads a version 29 save (a ramjet ship cruising between the stars) with no dust and no light, and writes it back unchanged', () => {
    if (!existsSync(fixtureUrl(V29))) {
      // Made once from this code, before format 30 added anything a format 29 save could not hold.
      const file = JSON.parse(JSON.stringify(serializeSave({ world: ramjetShip(), revertToLaunch: null, revertToBuilder: null, records: { ...emptyRecords(), antimatterMadeKg: 1e-9 } }, catalog)));
      writeFileSync(fixtureUrl(V29), `${JSON.stringify({ ...file, formatVersion: 29 }, null, 2)}\n`);
    }
    const raw = JSON.parse(readFileSync(fixtureUrl(V29), 'utf8')) as { formatVersion: number; world: unknown; records: unknown };
    expect(raw.formatVersion).toBe(29);
    const loaded = deserializeSave(raw, catalog, 'v29');
    expect(loaded.world.vessels[0]!.dust).toBeUndefined();
    expect(loaded.world.vessels[0]!.laserLit).toBeUndefined();
    expect(loaded.records?.firstRamjetTrip).toBeUndefined();
    const saved = JSON.parse(JSON.stringify(serializeSave(loaded, catalog)));
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(saved.world).toEqual(raw.world);
    expect(saved.records).toEqual(raw.records);
  });

  it('round-trips a worn shield, a lit sail and the drive trip records exactly', () => {
    const base = ramjetShip();
    const world = { ...base, vessels: base.vessels.map((vessel) => ({ ...vessel, dust: { usedKg: { shield: 12.375 }, doseJM2: { core: 4.5e5 }, pathM: 9.25e14 }, laserLit: true as const })) };
    const arrival = { fromStarId: null, toStarId: 'cinder', homeStarId: 'halcyon', homeS: 4.4e7, shipS: 4.1e7, infinitePropellant: false };
    let records = withStarArrival(emptyRecords(), arrival);
    records = withDriveArrival(records, { ...arrival, ramjet: true, sail: false });
    const again = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null, records }, catalog))), catalog, 'again');
    expect(again.world).toEqual(world);
    expect(again.records).toEqual(records);
  });

  it('refuses a negative dust dose', () => {
    const base = ramjetShip();
    const file = JSON.parse(JSON.stringify(serializeSave({ world: base, revertToLaunch: null, revertToBuilder: null }, catalog)));
    file.world.vessels[0].dust = { usedKg: {}, doseJM2: { core: -1 }, pathM: 0 };
    expect(() => deserializeSave(file, catalog, 'bad')).toThrow();
  });
});

describe('drive trip records (Milestone I)', () => {
  it('keeps the first ramjet trip and the first sail trip, each once, only for a real star trip', () => {
    const base = { fromStarId: 'halcyon', toStarId: 'cinder', homeStarId: 'halcyon', homeS: 4.4e7, shipS: 4.1e7, infinitePropellant: false };
    expect(withDriveArrival(emptyRecords(), { ...base, ramjet: true, sail: true, infinitePropellant: true }).firstRamjetTrip).toBeUndefined();
    expect(withDriveArrival(emptyRecords(), { ...base, ramjet: false, sail: false })).toEqual(emptyRecords());
    const ramjet = withDriveArrival(emptyRecords(), { ...base, ramjet: true, sail: false });
    expect(ramjet.firstRamjetTrip).toEqual({ starId: 'cinder', shipS: 4.1e7, homeS: 4.4e7 });
    expect(ramjet.firstSailTrip).toBeUndefined();
    expect(withDriveArrival(ramjet, { ...base, shipS: 1e7, ramjet: true, sail: false })).toBe(ramjet);
    const both = withDriveArrival(ramjet, { ...base, toStarId: 'cinder', shipS: 3e7, ramjet: false, sail: true });
    expect(both.firstSailTrip?.shipS).toBe(3e7);
    expect(firstsReached(emptyRecords(), both, String, (id) => id, (s) => `${s} s`)).toContain('First sail trip to another star: cinder, 30000000 s ship time');
  });
});
