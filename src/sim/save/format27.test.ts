import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { capsuleOnly, testSim } from '../testing/sim';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld } from '../world/state';
import { toRails } from '../world/rails';
import { deserializeSave, SAVE_FORMAT_VERSION, savedWarp, serializeSave, warpIndexFor } from './game';

/**
 * Save format 27 (Milestone N): a vessel may be in the Neighborhood (the space between the stars) or in Cinder's system, and the
 * warp may be a deep level (10⁷× or 10⁸×, saved as a rails level by its factor). The migration from 26 changes nothing.
 */
const sim = testSim();
const catalog = sim.catalog;
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const tuning = catalog.tuning;
const deepIndex = (factor: number): number => tuning.physicsWarpLevels.length + tuning.railsWarpLevels.length + tuning.deepSpaceWarpLevels.indexOf(factor);

describe('save format 27', () => {
  it('is the current format', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(27);
  });

  it('loads a version 26 save (a probe on rails at Rust, 10⁵× warp) and writes it back unchanged but for the version', () => {
    const raw = fixture('save-v26-rust.json') as { formatVersion: number; world: { warp: unknown; vessels: unknown[]; timeS: number } };
    expect(raw.formatVersion).toBe(26);
    const loaded = deserializeSave(raw, catalog, 'v26');
    expect(loaded.world.vessels[0]!.bodyId).toBe('rust');
    const saved = JSON.parse(JSON.stringify(serializeSave(loaded, catalog)));
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(saved.world).toEqual(raw.world);
  });

  it('keeps every deep warp level by its factor, as a rails level, after the ordinary ones', () => {
    for (const factor of [1e7, 1e8]) {
      const index = deepIndex(factor);
      expect(index).toBe(tuning.physicsWarpLevels.length + tuning.railsWarpLevels.length + (factor === 1e7 ? 0 : 1));
      expect(savedWarp(index, tuning)).toEqual({ kind: 'rails', factor });
      expect(warpIndexFor({ kind: 'rails', factor }, tuning)).toBe(index);
    }
    // The ordinary levels keep their indices.
    expect(warpIndexFor({ kind: 'rails', factor: 1e6 }, tuning)).toBe(tuning.physicsWarpLevels.length + tuning.railsWarpLevels.length - 1);
  });

  it('round-trips a vessel coasting between the stars at 10⁸× warp, bit for bit', () => {
    const spawned = spawnInFlight(emptyWorld(), capsuleOnly(), 'neighborhood', { r: { x: 1.3e15, y: 9.7e14 }, v: { x: 1.6e6, y: 1.2e6 } }, 4.2e7, sim).world;
    const world = { ...spawned, warpIndex: deepIndex(1e8), vessels: spawned.vessels.map((vessel) => toRails(vessel, spawned.timeS)) };
    const again = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, catalog))), catalog, 'again');
    expect(again.world).toEqual(world);
    expect(again.world.vessels[0]!.bodyId).toBe('neighborhood');
  });
});
