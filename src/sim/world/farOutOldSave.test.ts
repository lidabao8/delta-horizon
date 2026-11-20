import { describe, expect, it } from 'vitest';
import { capsuleOnly, testSim } from '../testing/sim';
import type { SimEvent } from './events';
import { toRails } from './rails';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

/**
 * Milestone 11a: before Halcyon, Cradle's sphere of influence was infinite, so
 * an old save may hold a vessel farther than 93,000 km from Cradle. It must be
 * handed on or carried on without being lost: moving outward or inward, in
 * physics or on rails.
 */
const sim = testSim();
const TOP = warpLevels(sim.catalog.tuning).length - 1;
const FAR = 2.0e8;

describe('a vessel beyond Cradle’s sphere in an old save', () => {
  it.each([
    ['outward', 1],
    ['inward', -1],
  ])('moving %s, in physics', (_name, sign) => {
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: FAR, y: 0 }, v: { x: sign * 400, y: 200 } }, 0, sim).world;
    const events: SimEvent[] = [];
    for (let i = 0; i < 300; i += 1) {
      const result = tickWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(activeVessel(world)).toBeDefined();
    expect(events.filter((e) => e.type === 'destroyed')).toEqual([]);
    const body = activeVessel(world)!.bodyId;
    expect(['cradle', 'halcyon']).toContain(body);
    if (sign === 1) expect(body).toBe('halcyon');
  });

  it.each([
    ['outward', 1],
    ['inward', -1],
  ])('moving %s, on rails at the top warp level', (_name, sign) => {
    const start = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: FAR, y: 0 }, v: { x: sign * 400, y: 200 } }, 0, sim).world;
    const vessel = toRails(activeVessel(start)!, 0);
    let world: WorldState = { ...start, vessels: [vessel] };
    world = tickWorld(world, [{ type: 'setWarp', index: TOP }], sim).world;
    const events: SimEvent[] = [];
    for (let i = 0; i < 2000; i += 1) {
      const result = tickWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(activeVessel(world)).toBeDefined();
    expect(events.filter((e) => e.type === 'destroyed')).toEqual([]);
    const body = activeVessel(world)!.bodyId;
    if (sign === 1) expect(body).toBe('halcyon');
    expect(['cradle', 'halcyon']).toContain(body);
  });
});
