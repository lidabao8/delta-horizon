import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { emptyRecords, firstsReached, recordsBeaten, withFirstVisit, withSample } from '../world/records';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld, type WorldState } from '../world/state';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 31 (Milestone T): the first visits to the Twins, Lantern and the Maw, the closest approach to the Maw (in horizon
 * radii) and the largest clock gap, among the records. All optional; absent means none. The migration from 30 changes nothing, and
 * no vessel state changes (the clock still lives in `clockLagS`).
 */
const sim = testSim();
const catalog = sim.catalog;
const fixtureUrl = (name: string): URL => new URL(`./fixtures/${name}`, import.meta.url);
const V30 = 'save-v30-shielded-cruise.json';

/** A shielded probe cruising between the stars, its clock behind, with dust met, as a format 30 save could hold it. */
function cruiser(): WorldState {
  const blueprint = blueprintFromStack('Cruiser', [
    { id: 'core', partId: 'probe-core' },
    { id: 'shield', partId: 'whipple-shield' },
    { id: 'pack', partId: 'battery-pack' },
  ]);
  const spawned = spawnInFlight(emptyWorld(), blueprint, 'neighborhood', { r: { x: -4.1e15, y: 3.2e15 }, v: { x: -1.5e7, y: 1.1e7 } }, 2.5, sim).world;
  return {
    ...spawned,
    timeS: 2.2e7,
    vessels: spawned.vessels.map((vessel) => ({ ...vessel, clockLagS: 9_876.5, dust: { usedKg: { shield: 3.25 }, doseJM2: {}, pathM: 1.5e15 } })),
  };
}

describe('save format 31', () => {
  it('is the current format', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(31);
  });

  it('loads a version 30 save (a shielded probe between the stars) with no Milestone T records, and writes it back unchanged', () => {
    if (!existsSync(fixtureUrl(V30))) {
      // Made once from this code, before format 31 added anything a format 30 save could not hold.
      const records = { ...emptyRecords(), firstSailTrip: { starId: 'cinder', shipS: 3e7, homeS: 3.3e7 } };
      const file = JSON.parse(JSON.stringify(serializeSave({ world: cruiser(), revertToLaunch: null, revertToBuilder: null, records }, catalog)));
      writeFileSync(fixtureUrl(V30), `${JSON.stringify({ ...file, formatVersion: 30 }, null, 2)}\n`);
    }
    const raw = JSON.parse(readFileSync(fixtureUrl(V30), 'utf8')) as { formatVersion: number; world: unknown; records: unknown };
    expect(raw.formatVersion).toBe(30);
    const loaded = deserializeSave(raw, catalog, 'v30');
    expect(loaded.records?.firstMaw).toBeUndefined();
    expect(loaded.records?.closestMawRatio).toBeUndefined();
    expect(loaded.records?.largestClockGapS).toBeUndefined();
    const saved = JSON.parse(JSON.stringify(serializeSave(loaded, catalog)));
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(saved.world).toEqual(raw.world);
    expect(saved.records).toEqual(raw.records);
  });

  it('round-trips the Milestone T records exactly', () => {
    const records = {
      ...emptyRecords(),
      firstTwins: { shipS: 5.5e7, homeS: 6.3e7 },
      firstLantern: { shipS: 8.4e7, homeS: 1.12e8 },
      firstMaw: { shipS: 1.26e8, homeS: 3.9e8 },
      closestMawRatio: 1.0125,
      largestClockGapS: 2.64e8,
    };
    const again = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world: cruiser(), revertToLaunch: null, revertToBuilder: null, records }, catalog))), catalog, 'again');
    expect(again.records).toEqual(records);
  });

  it('refuses a closest approach of zero or less', () => {
    const file = JSON.parse(JSON.stringify(serializeSave({ world: cruiser(), revertToLaunch: null, revertToBuilder: null, records: emptyRecords() }, catalog)));
    file.records.closestMawRatio = 0;
    expect(() => deserializeSave(file, catalog, 'bad')).toThrow();
  });
});

describe('Milestone T records', () => {
  const sample = { bodyId: 'maw', altitudeM: 0, orbitalSpeedMS: 0, fromHomeM: 0, missionTimeS: null };

  it('keeps each first visit once, only on entering that sphere from another body, with real propellant', () => {
    const arrival = { fromBodyId: 'neighborhood', toBodyId: 'maw', homeS: 3.9e8, shipS: 1.26e8, infinitePropellant: false };
    const first = withFirstVisit(emptyRecords(), arrival);
    expect(first.firstMaw).toEqual({ shipS: 1.26e8, homeS: 3.9e8 });
    expect(withFirstVisit(first, { ...arrival, shipS: 1e7 })).toBe(first);
    expect(withFirstVisit(emptyRecords(), { ...arrival, infinitePropellant: true }).firstMaw).toBeUndefined();
    expect(withFirstVisit(emptyRecords(), { ...arrival, fromBodyId: null }).firstMaw).toBeUndefined();
    expect(withFirstVisit(emptyRecords(), { ...arrival, toBodyId: 'cinder' })).toEqual(emptyRecords());
    // Into the Twins means into Kindle's sphere; Spark's sphere (inside Kindle's) is not a new visit.
    expect(withFirstVisit(emptyRecords(), { ...arrival, toBodyId: 'kindle' }).firstTwins).toBeDefined();
    expect(withFirstVisit(emptyRecords(), { ...arrival, fromBodyId: 'kindle', toBodyId: 'spark' })).toEqual(emptyRecords());
    expect(firstsReached(emptyRecords(), first, String, (id) => id, (s) => `${s} s`)).toContain('First visit to the Maw: 126000000 s ship time, 390000000 s home time');
  });

  it('keeps the closest approach to the Maw and the largest clock gap, and names a beaten one', () => {
    const near = withSample(emptyRecords(), { ...sample, mawRatio: 3.5, clockGapS: 100 });
    expect(near.closestMawRatio).toBe(3.5);
    expect(near.largestClockGapS).toBe(100);
    expect(withSample(near, { ...sample, mawRatio: 4, clockGapS: 50 })).toBe(near);
    expect(withSample(near, { ...sample, mawRatio: null, clockGapS: null })).toBe(near);
    const nearer = withSample(near, { ...sample, mawRatio: 1.25, clockGapS: 9_000 });
    expect(nearer.closestMawRatio).toBe(1.25);
    expect(recordsBeaten(near, nearer, String)).toEqual(expect.arrayContaining([
      'Record: closest to the Maw, 1.250 horizon radii (was 3.500)',
      'Record: largest clock gap, 2.5 h behind home (was 2 min)',
    ]));
  });
});
