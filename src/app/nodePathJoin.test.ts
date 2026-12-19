import { describe, expect, it } from 'vitest';
import { bodyRootStateAt, getBody } from '../sim/bodies/system';
import { propagateKepler, type StateVector } from '../sim/orbit/kepler';
import { predictChain } from '../sim/orbit/patches';
import { testSim } from '../sim/testing/sim';
import { anchorPatches } from './pathAnchor';

const sim = testSim();
const cradle = getBody(sim.bodies, 'cradle');
const options = { clearanceM: 5, searchOrbits: sim.catalog.tuning.encounterSearchOrbits, maxPatches: sim.catalog.tuning.maxPredictedPatches };
const lowOrbit: StateVector = { r: { x: 0, y: 717_100 }, v: { x: Math.sqrt(cradle.mu / 717_100), y: 0 } };

/** 2026-12-19, the user: a maneuver node's path broke at a change of sphere. Each patch is now drawn joined to the one before it. */
describe('a maneuver node path drawn across spheres', () => {
  it.each([
    ['a Lumen transfer', 880],
    ['an escape from Cradle', 1500],
  ])('stays joined at every change of sphere on %s', (_name, progradeMS) => {
    const nowS = 100;
    const chain = predictChain(lowOrbit, 'cradle', nowS, [{ timeS: 700, progradeMS, radialMS: 0 }], sim.bodies, options);
    const patches = chain.legs.flat();
    const ends = patches.map((patch) => {
      const mu = getBody(sim.bodies, patch.bodyId).mu;
      return { bodyId: patch.bodyId, startR: patch.state.r, endR: Number.isFinite(patch.endS) ? propagateKepler(patch.state, mu, patch.endS - patch.startS).r : null };
    });
    expect(new Set(ends.map((end) => end.bodyId)).size).toBeGreaterThan(1);
    const origins = anchorPatches(ends, (bodyId) => bodyRootStateAt(sim.bodies, bodyId, nowS).r);
    expect(origins[0]).toEqual(bodyRootStateAt(sim.bodies, 'cradle', nowS).r);
    let crossings = 0;
    for (let i = 1; i < patches.length; i += 1) {
      const before = ends[i - 1]!;
      const drawnEnd = { x: origins[i - 1]!.x + before.endR!.x, y: origins[i - 1]!.y + before.endR!.y };
      const drawnStart = { x: origins[i]!.x + ends[i]!.startR.x, y: origins[i]!.y + ends[i]!.startR.y };
      if (before.bodyId !== ends[i]!.bodyId) crossings += 1;
      // Joined to a metre or so, where the old drawing (each patch around its body now) left gaps of thousands of kilometres.
      expect(Math.hypot(drawnEnd.x - drawnStart.x, drawnEnd.y - drawnStart.y)).toBeLessThan(Math.max(10, 1e-9 * Math.hypot(drawnEnd.x, drawnEnd.y)));
    }
    expect(crossings).toBeGreaterThan(0);
  });

  it('keeps a patch after a burn in the same sphere around the same centre', () => {
    const origins = anchorPatches(
      [
        { bodyId: 'a', startR: { x: 1, y: 0 }, endR: { x: 5, y: 5 } },
        { bodyId: 'a', startR: { x: 5, y: 5 }, endR: { x: 9, y: 0 } },
        { bodyId: 'b', startR: { x: -2, y: 1 }, endR: null },
      ],
      (id) => (id === 'a' ? { x: 0, y: 0 } : { x: 1000, y: 0 }),
    );
    expect(origins).toEqual([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 11, y: -1 }]);
  });

  it('draws a straight stretch between the stars, and the patch after it, where their bodies are now', () => {
    const now = (id: string): { x: number; y: number } => ({ a: { x: 0, y: 0 }, space: { x: 7, y: 7 }, star: { x: 500, y: 0 } })[id]!;
    const origins = anchorPatches(
      [
        { bodyId: 'a', startR: { x: 1, y: 0 }, endR: { x: 5, y: 5 } },
        { bodyId: 'space', startR: { x: 50, y: 50 }, endR: null, fixed: true },
        { bodyId: 'star', startR: { x: -2, y: 1 }, endR: null },
      ],
      now,
    );
    expect(origins).toEqual([now('a'), now('space'), now('star')]);
  });
});
