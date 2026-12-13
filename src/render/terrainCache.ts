import { terrainHeightM } from '../sim/bodies/terrain';
import type { Body } from '../sim/bodies/system';

/**
 * 2026-12-13 speed pass: the terrain's height at each facet corner, remembered. A world's outline asks for the same corners
 * many times a frame (every layer, the seas, the biomes, the night) and again every frame, and the terrain never changes, so
 * each height is worked out once: the very same numbers, from the sim's own `terrainHeightM`. Drawing only.
 */

/** Remembered heights per body, dropped when they grow past this many (a long flight round the world at close zoom). */
const MAX_ENTRIES = 250_000;

const caches = new WeakMap<Body, { heights: Map<number, number>; heightAt: (longitudeRad: number) => number }>();

/** The body's terrain height at a body-fixed longitude (m), as `terrainHeightM`, remembered per longitude. */
export function cachedTerrainHeight(body: Body): (longitudeRad: number) => number {
  let cache = caches.get(body);
  if (!cache) {
    const heights = new Map<number, number>();
    const heightAt = (longitudeRad: number): number => {
      let h = heights.get(longitudeRad);
      if (h === undefined) {
        if (heights.size >= MAX_ENTRIES) heights.clear();
        h = terrainHeightM(body, longitudeRad);
        heights.set(longitudeRad, h);
      }
      return h;
    };
    cache = { heights, heightAt };
    caches.set(body, cache);
  }
  return cache.heightAt;
}
