import { describe, expect, it } from 'vitest';
import { propagateKepler } from '../orbit/kepler';
import { capsuleOnly, testSim } from '../testing/sim';
import { applyCommand } from './commands';
import { vesselKinematics } from './kinematics';
import { vesselChain } from './nodes';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, findVessel, type WorldState } from './state';
import { targetApproach } from './targetApproach';

const sim = testSim();
const cradle = sim.bodies.bodies['cradle']!;

/** Circular orbit state at radius and angle, moving the way Cradle's launches go. */
function circular(radiusM: number, angleRad: number, speedFactor = 1) {
  const direction = Math.sign(cradle.rotationRateRadS) || 1;
  const speed = Math.sqrt(cradle.mu / radiusM) * speedFactor;
  const heading = angleRad + (direction * Math.PI) / 2;
  return {
    r: { x: radiusM * Math.cos(angleRad), y: radiusM * Math.sin(angleRad) },
    v: { x: speed * Math.cos(heading), y: speed * Math.sin(heading) },
  };
}

/** A target 100 km up and a chaser on a slightly faster orbit from 80 km, a little behind it. */
function chase(): WorldState {
  const direction = Math.sign(cradle.rotationRateRadS) || 1;
  const target = circular(cradle.radiusM + 100_000, 0.3 * direction);
  const chaser = circular(cradle.radiusM + 80_000, 0, 1.0045);
  const first = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', target, 0, sim).world;
  const world = spawnInFlight(first, capsuleOnly(), 'cradle', chaser, 0, sim).world;
  return applyCommand(world, { type: 'setTarget', kind: 'vessel', id: 'vessel-1' }, sim).world;
}

const firstPatch = (world: WorldState) => vesselChain(activeVessel(world)!, activeVessel(world)!.nodes, world.timeS, sim).prediction.legs[0]![0]!;

describe('closest approach to the target', () => {
  it('finds the closest approach on the path as it is, matching a brute-force sampling', () => {
    const world = chase();
    const path = firstPatch(world);
    const found = targetApproach(world, sim, path);
    expect(found?.kind).toBe('approach');
    if (found?.kind !== 'approach') return;
    const own = vesselKinematics(activeVessel(world)!, world.timeS, sim);
    const theirs = vesselKinematics(findVessel(world, 'vessel-1')!, world.timeS, sim);
    let best = Infinity;
    const spanS = Math.min(path.endS, found.atS + 2000) - world.timeS;
    for (let t = 0; t <= spanS; t += 0.25) {
      const a = propagateKepler({ r: own.r, v: own.v }, cradle.mu, t).r;
      const b = propagateKepler({ r: theirs.r, v: theirs.v }, cradle.mu, t).r;
      best = Math.min(best, Math.hypot(a.x - b.x, a.y - b.y));
    }
    expect(found.distanceM).toBeLessThanOrEqual(best + 1e-6);
    expect(found.atS).toBeGreaterThan(world.timeS);
    expect(Math.hypot(found.vesselR.x - found.targetR.x, found.vesselR.y - found.targetR.y)).toBeCloseTo(found.distanceM, 6);
  });

  it('follows a maneuver node: the path after the burn gives a different approach', () => {
    const world = chase();
    const before = targetApproach(world, sim, firstPatch(world));
    const planned = applyCommand(world, { type: 'setNode', timeS: world.timeS + 300, progradeMS: 15, radialMS: 0 }, sim).world;
    const vessel = activeVessel(planned)!;
    const legs = vesselChain(vessel, vessel.nodes, planned.timeS, sim).prediction.legs;
    expect(legs.length).toBe(2);
    const after = targetApproach(planned, sim, legs[1]![0]!);
    expect(after?.kind).toBe('approach');
    if (after?.kind !== 'approach' || before?.kind !== 'approach') return;
    expect(after.atS).toBeGreaterThanOrEqual(world.timeS + 300);
    expect(after.distanceM).not.toBeCloseTo(before.distanceM, 0);
  });

  it('says so when the target is around another body', () => {
    const world = chase();
    const path = { ...firstPatch(world), bodyId: 'lumen' };
    expect(targetApproach(world, sim, path)).toEqual({ kind: 'otherSphere' });
  });

  it('is null without a target vessel, or with a body as target', () => {
    const world = chase();
    expect(targetApproach({ ...world, target: null }, sim, firstPatch(world))).toBeNull();
    const body = applyCommand(world, { type: 'setTarget', kind: 'body', id: 'lumen' }, sim).world;
    expect(targetApproach(body, sim, firstPatch(body))).toBeNull();
  });

  it('changes nothing in the world', () => {
    const world = chase();
    const copy = structuredClone(world);
    targetApproach(world, sim, firstPatch(world));
    expect(world).toEqual(copy);
  });
});
