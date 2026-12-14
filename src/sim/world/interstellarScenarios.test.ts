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
