import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/** Save format 23 (2026-12-05): the flip and burn program. A version 22 save loads with its program and vessels unchanged. */
const catalog = testSim().catalog;
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('save format 23', () => {
  it('is the current format or older', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(23);
  });

  it('loads a version 22 save with its burn program and vessels as they were', () => {
    const raw = fixture('save-v22-program.json') as { world: { vessels: unknown[] } };
    const loaded = deserializeSave(raw, catalog, 'v22');
    expect(loaded.world.vessels[0]!.burnProgram).toEqual({ kind: 'apoapsis', altitudeM: 2_000_000 });
    expect(JSON.parse(JSON.stringify(serializeSave(loaded, catalog).world.vessels))).toEqual(raw.world.vessels);
  });

  it('keeps a flip and burn, with and without a coast, through a save and load', () => {
    const base = deserializeSave(fixture('save-v22-program.json'), catalog, 'v22');
    const vessel = base.world.vessels[0]!;
    for (const burnProgram of [{ kind: 'flipBurn' as const, bodyId: 'rust' }, { kind: 'flipBurn' as const, bodyId: 'rust', cruiseMS: 40_000, coasting: true as const }]) {
      const saved = serializeSave({ ...base, world: { ...base.world, vessels: [{ ...vessel, burnProgram }] } }, catalog);
      expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
      expect(deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'again').world.vessels[0]!.burnProgram).toEqual(burnProgram);
    }
  });

  it('refuses a cruise speed that is not above zero', () => {
    const raw = JSON.parse(JSON.stringify(serializeSave(deserializeSave(fixture('save-v22-program.json'), catalog, 'v22'), catalog)));
    raw.world.vessels[0].burnProgram = { kind: 'flipBurn', bodyId: 'rust', cruiseMS: -5 };
    expect(() => deserializeSave(raw, catalog, 'bad')).toThrow();
  });

  it('refuses a flip and burn to a body the game does not have', () => {
    const raw = JSON.parse(JSON.stringify(serializeSave(deserializeSave(fixture('save-v22-program.json'), catalog, 'v22'), catalog)));
    raw.world.vessels[0].burnProgram = { kind: 'flipBurn', bodyId: 'nowhere' };
    expect(() => deserializeSave(raw, catalog, 'bad')).toThrow(/burnProgram\.bodyId/);
  });
});
