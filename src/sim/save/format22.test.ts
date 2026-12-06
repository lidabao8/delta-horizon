import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/** Save format 22 (2026-12-05): a vessel's burn program. Optional; a version 21 save loads with no program and nothing else changed. */
const catalog = testSim().catalog;
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('save format 22', () => {
  it('is at least the current format', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(22);
  });

  it('loads a version 21 save with no burn program and its vessels as they were', () => {
    const raw = fixture('save-v21-fusion.json') as { world: { vessels: unknown[] } };
    const loaded = deserializeSave(raw, catalog, 'v21');
    expect(loaded.world.vessels[0]!.burnProgram).toBeUndefined();
    expect(loaded.world.vessels[0]!.fusion).toEqual({ engine: { status: 'hot', litAtS: 12.5, share: 1 } });
    expect(JSON.stringify(serializeSave(loaded, catalog).world.vessels)).toBe(JSON.stringify(raw.world.vessels));
  });

  it('keeps every kind of program through a save and load', () => {
    const base = deserializeSave(fixture('save-v21-fusion.json'), catalog, 'v21');
    const vessel = base.world.vessels[0]!;
    const programs = [
      { kind: 'node' as const },
      { kind: 'apoapsis' as const, altitudeM: 2_000_000 },
      { kind: 'apoapsis' as const, altitudeM: 0, escape: true as const },
      { kind: 'periapsis' as const, altitudeM: -5_000 },
      { kind: 'circularize' as const },
      { kind: 'deltaV' as const, side: 'retrograde' as const, leftMS: 123.25 },
    ];
    for (const burnProgram of programs) {
      const contents = { ...base, world: { ...base.world, vessels: [{ ...vessel, burnProgram }] } };
      const saved = serializeSave(contents, catalog);
      expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
      const loaded = deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'again');
      expect(loaded.world.vessels[0]!.burnProgram).toEqual(burnProgram);
    }
  });

  it('refuses a program of an unknown kind', () => {
    const raw = JSON.parse(JSON.stringify(serializeSave(deserializeSave(fixture('save-v21-fusion.json'), catalog, 'v21'), catalog)));
    raw.world.vessels[0].burnProgram = { kind: 'hover' };
    expect(() => deserializeSave(raw, catalog, 'bad')).toThrow();
  });
});
