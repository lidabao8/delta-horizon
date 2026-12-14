import { describe, expect, it } from 'vitest';
import { capsuleOnly, testSim } from '../testing/sim';
import { interstellarReadouts } from './interstellarReadouts';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld } from './state';

const sim = testSim();

describe('the readouts between the stars (Milestone N)', () => {
  it('give the nearest star, the speed as a share of c and the time to the next sphere', () => {
    // Halfway to Cinder (3.2e15, 2.4e15), heading straight for it at 2,000 km/s.
    const dir = { x: 0.8, y: 0.6 };
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'neighborhood', { r: { x: 1.6e15, y: 1.2e15 }, v: { x: dir.x * 2e6, y: dir.y * 2e6 } }, 0, sim).world;
    const readouts = interstellarReadouts(activeVessel(world)!, 0, sim)!;
    expect(readouts.nearestStarId).toBe('halcyon');
    expect(readouts.nearestStarDistanceM).toBeCloseTo(2e15, -3);
    expect(readouts.speedMS).toBeCloseTo(2e6, 3);
    expect(readouts.fractionOfC).toBeCloseTo(0.00667, 5);
    expect(readouts.next?.starId).toBe('cinder');
    expect(readouts.next!.inS).toBeCloseTo((2e15 - 5e11) / 2e6, -2);
  });

  it('are null inside a star system', () => {
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: 8e5, y: 0 }, v: { x: 0, y: 2300 } }, 0, sim).world;
    expect(interstellarReadouts(activeVessel(world)!, 0, sim)).toBeNull();
  });
});
