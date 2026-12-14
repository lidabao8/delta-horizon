import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { capsuleOnly, testSim } from '../testing/sim';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld } from '../world/state';
import { toRails } from '../world/rails';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 28 (Milestone R): a vessel's `clockLagS`, how far its own clock is behind home time. Optional; absent means 0.
 * The migration from 27 changes nothing.
 */
const sim = testSim();
const catalog = sim.catalog;
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('save format 28', () => {
  it('is the current format', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(28);
  });

  it('loads a version 27 save (a pod coasting between the stars at 10⁸×) and writes it back unchanged but for the version', () => {
    const raw = fixture('save-v27-neighborhood.json') as { formatVersion: number; world: unknown };
    expect(raw.formatVersion).toBe(27);
    const loaded = deserializeSave(raw, catalog, 'v27');
    expect(loaded.world.vessels[0]!.clockLagS).toBeUndefined();
    const saved = JSON.parse(JSON.stringify(serializeSave(loaded, catalog)));
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(saved.world).toEqual(raw.world);
  });

  it('round-trips a ship clock that is behind, bit for bit', () => {
    const spawned = spawnInFlight(emptyWorld(), capsuleOnly(), 'neighborhood', { r: { x: 1.3e15, y: 9.7e14 }, v: { x: 1.5e8, y: 0 } }, 0, sim).world;
    const world = { ...spawned, timeS: 3.1e7, vessels: spawned.vessels.map((vessel) => ({ ...toRails(vessel, 3.1e7), clockLagS: 4_211_334.123456789 })) };
    const again = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, catalog))), catalog, 'again');
    expect(again.world).toEqual(world);
    expect(again.world.vessels[0]!.clockLagS).toBe(4_211_334.123456789);
  });

  it('refuses a clock that is ahead of home time', () => {
    const raw = fixture('save-v27-neighborhood.json') as { formatVersion: number; world: { vessels: Record<string, unknown>[] } };
    const bad = { ...raw, formatVersion: 28, world: { ...raw.world, vessels: [{ ...raw.world.vessels[0]!, clockLagS: -1 }] } };
    expect(() => deserializeSave(bad, catalog, 'bad')).toThrow();
  });
});
