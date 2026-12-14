import { describe, expect, it } from 'vitest';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { SCENARIOS } from './scenarios';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { activeVessel, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

const sim = testSim();
const build = (id: string): WorldState => SCENARIOS.find((scenario) => scenario.id === id)!.build(sim, starterRocket());
const TOP = warpLevels(sim.catalog.tuning).length - 1;

/** Ticks at the top warp offered until a change of sphere (or the tick limit), collecting the events. */
function warpUntilSphere(world: WorldState, ticks: number): { world: WorldState; events: SimEvent[] } {
  const events: SimEvent[] = [];
  let current = world;
  for (let tick = 0; tick < ticks; tick += 1) {
    const result = tickWorld(current, [{ type: 'setWarp', index: TOP }], sim);
    current = result.world;
    events.push(...result.events);
    if (events.some((event) => event.type === 'soiChanged')) break;
  }
  return { world: current, events };
}

describe('the Interstellar scenarios (Milestone N)', () => {
  it('all build, and every speed is under 1% of c', () => {
    for (const id of ['interstellar-leaving', 'interstellar-between', 'interstellar-arriving', 'orbit-gloam', 'landed-gloam']) {
      const vessel = activeVessel(build(id))!;
      const { v } = vesselKinematics(vessel, 0, sim);
      expect(Math.hypot(v.x, v.y)).toBeLessThan(0.01 * SPEED_OF_LIGHT_MS);
    }
    expect(activeVessel(build('landed-gloam'))!.motion.kind).toBe('landed');
    expect(activeVessel(build('orbit-gloam'))!.bodyId).toBe('gloam');
    expect(activeVessel(build('interstellar-between'))!.bodyId).toBe('neighborhood');
  });

  it('leaving crosses into the Neighborhood, and arriving into Cinder\'s system', () => {
    const left = warpUntilSphere(build('interstellar-leaving'), 4000);
    expect(left.events).toContainEqual(expect.objectContaining({ type: 'soiChanged', fromBodyId: 'halcyon', toBodyId: 'neighborhood' }));
    const arrived = warpUntilSphere(build('interstellar-arriving'), 4000);
    expect(arrived.events).toContainEqual(expect.objectContaining({ type: 'soiChanged', fromBodyId: 'neighborhood', toBodyId: 'cinder' }));
    expect(activeVessel(arrived.world)!.bodyId).toBe('cinder');
  });
});

describe('flying straight at Cinder (the fast-hyperbola fix, 2026-12-13)', () => {
  it('predicts and warps into the star without the solver failing', async () => {
    const { predictPatches } = await import('../orbit/patches');
    const { spawnInFlight } = await import('./spawn');
    const { emptyWorld } = await import('./state');
    const { capsuleOnly } = await import('../testing/sim');
    const cinder = { x: 3.2e15, y: 2.4e15 };
    const dir = { x: 0.8, y: 0.6 };
    const outM = 5e11 + 2e6 * 600;
    const state = { r: { x: cinder.x - dir.x * outM, y: cinder.y - dir.y * outM }, v: { x: dir.x * 2e6, y: dir.y * 2e6 } };
    const patches = predictPatches(state, 'neighborhood', 0, sim.bodies, { maxPatches: 4, clearanceM: 0, searchOrbits: 2 });
    expect(patches.map((patch) => patch.bodyId)).toEqual(['neighborhood', 'cinder']);
    expect(patches[1]!.end).toBe('impact');
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'neighborhood', state, 0, sim).world;
    const events: SimEvent[] = [];
    for (let tick = 0; tick < 3000 && activeVessel(world); tick += 1) {
      const result = tickWorld(world, [{ type: 'setWarp', index: TOP }], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(events).toContainEqual(expect.objectContaining({ type: 'soiChanged', toBodyId: 'cinder' }));
    expect(events.some((event) => event.type === 'warpStopped' && event.reason === 'impact')).toBe(true);
  });
});
