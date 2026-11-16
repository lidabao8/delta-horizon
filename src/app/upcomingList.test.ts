import { describe, expect, it } from 'vitest';
import { getBody } from '../sim/bodies/system';
import { starterRocket } from '../sim/testing/catalog';
import { testSim } from '../sim/testing/sim';
import { applyCommand } from '../sim/world/commands';
import { spawnInFlight } from '../sim/world/spawn';
import { emptyWorld, type WorldState } from '../sim/world/state';
import { vesselUpcomingSearch } from '../sim/world/upcoming';
import { UpcomingList } from './upcomingList';

const sim = testSim();

/** Nothing flown, one vessel on rails on an ellipse out to Lumen's distance that misses Lumen for a long time. */
function missing(): WorldState {
  const cradle = getBody(sim.bodies, 'cradle');
  const lumen = getBody(sim.bodies, 'lumen');
  const r1 = cradle.radiusM + 80_000;
  const r2 = Math.hypot(lumen.orbit!.epochState.r.x, lumen.orbit!.epochState.r.y);
  const speed = Math.sqrt(cradle.mu * (2 / r1 - 2 / (r1 + r2))) * (Math.sign(cradle.rotationRateRadS) || 1);
  // Leave from where Lumen is: it is long gone when the vessel gets out there.
  const at = Math.atan2(lumen.orbit!.epochState.r.y, lumen.orbit!.epochState.r.x);
  const state = { r: { x: r1 * Math.cos(at), y: r1 * Math.sin(at) }, v: { x: -speed * Math.sin(at), y: speed * Math.cos(at) } };
  const world = spawnInFlight(emptyWorld(), starterRocket(), 'cradle', state, at, sim, true).world;
  return applyCommand(world, { type: 'leaveFlight' }, sim).world;
}

describe('the list of upcoming events kept between frames', () => {
  it('searches a vessel on rails again once the search horizon has passed, and not before', () => {
    const world = missing();
    const vessel = world.vessels[0]!;
    const first = vesselUpcomingSearch(vessel, world.timeS, sim);
    expect(Number.isFinite(first.untilS)).toBe(true);
    let calls = 0;
    const list = new UpcomingList(sim, 400, (...args) => {
      calls += 1;
      return vesselUpcomingSearch(...args);
    });
    list.events(world, 0);
    list.events({ ...world, timeS: first.untilS - 1 }, 0);
    expect(calls).toBe(1);
    list.events({ ...world, timeS: first.untilS + 1 }, 0);
    expect(calls).toBe(2);
  });
});
