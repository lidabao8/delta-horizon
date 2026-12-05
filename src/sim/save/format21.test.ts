import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { emptyRecords, withFastestTrip } from '../world/records';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 21 (Milestone F): a vessel's fusion engine states, the fastest trips to the gas giants among the records, and the
 * "fusion tanks start" rule. All optional; a version 20 save loads with cold engines, no trips and the mode's default.
 */
const catalog = testSim().catalog;
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('save format 21', () => {
  it('is at least the current format', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(21);
  });

  it('loads a version 20 fusion ship with its engines cold and nothing else changed', () => {
    const raw = fixture('save-v20-fusion.json') as { world: { vessels: unknown[] } };
    const loaded = deserializeSave(raw, catalog, 'v20');
    const vessel = loaded.world.vessels[0]!;
    expect(vessel.fusion).toBeUndefined();
    expect(loaded.world.rules.fusionTanksFull).toBeUndefined();
    expect(loaded.records).toBeUndefined();
    expect(JSON.stringify(serializeSave(loaded, catalog).world.vessels)).toBe(JSON.stringify(raw.world.vessels));
  });

  it('keeps hot and refused engines, trip records and the rule through a save and load, bit for bit', () => {
    const base = deserializeSave(fixture('save-v20-fusion.json'), catalog, 'v20');
    const vessel = base.world.vessels[0]!;
    const contents = {
      ...base,
      world: {
        ...base.world,
        rules: { ...base.world.rules, fusionTanksFull: false },
        vessels: [{ ...vessel, fusion: { engine: { status: 'hot' as const, litAtS: 12.5, share: 0.25 }, other: { status: 'refused' as const, reason: 'charge' as const } } }],
      },
      records: withFastestTrip(emptyRecords(), 'tempest', 86_400 * 12.5),
    };
    const saved = serializeSave(contents, catalog);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    const loaded = deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'again');
    expect(loaded.world.vessels[0]!.fusion).toEqual(contents.world.vessels[0]!.fusion);
    expect(loaded.world.rules.fusionTanksFull).toBe(false);
    expect(loaded.records?.fastestTripS).toEqual({ tempest: 86_400 * 12.5 });
    expect(JSON.stringify(serializeSave(loaded, catalog))).toBe(JSON.stringify(saved));
  });

  it('refuses an engine state that is not one of the two', () => {
    const raw = JSON.parse(JSON.stringify(serializeSave(deserializeSave(fixture('save-v20-fusion.json'), catalog, 'v20'), catalog)));
    raw.world.vessels[0].fusion = { engine: { status: 'warm' } };
    expect(() => deserializeSave(raw, catalog, 'bad')).toThrow();
  });
});
