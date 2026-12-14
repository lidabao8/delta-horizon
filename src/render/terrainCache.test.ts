import { describe, expect, it } from 'vitest';
import { cachedTerrainHeight } from './terrainCache';
import { terrainHeightM } from '../sim/bodies/terrain';
import { getBody } from '../sim/bodies/system';
import { testSim } from '../sim/testing/sim';

describe('cachedTerrainHeight (2026-12-13 speed pass)', () => {
  it('gives the very same heights as the sim, asked once or many times', () => {
    const sim = testSim();
    for (const id of ['cradle', 'lumen']) {
      const body = getBody(sim.bodies, id);
      const heightAt = cachedTerrainHeight(body);
      expect(cachedTerrainHeight(body)).toBe(heightAt);
      for (let i = 0; i < 2000; i += 1) {
        const lon = (i * 2 * Math.PI) / 2000;
        expect(heightAt(lon)).toBe(terrainHeightM(body, lon));
        expect(heightAt(lon)).toBe(terrainHeightM(body, lon));
      }
    }
  });
});
