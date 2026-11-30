import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { findScenario } from './scenarios';
import { tickWorld } from './warp';
import type { WorldState } from './state';
import type { SimContext } from './context';

/** Flies the docking scenario with no input, its visitor starting `missM` off to the side; whether the pair docked. */
function docks(sim: SimContext, missM: number): boolean {
  let world: WorldState = findScenario('bump').build(sim, {} as never);
  world = { ...world, vessels: world.vessels.map((vessel, index) => (index === 0 && vessel.motion.kind === 'physics' ? { ...vessel, motion: { ...vessel.motion, r: { x: vessel.motion.r.x, y: vessel.motion.r.y + missM } } } : vessel)) };
  for (let i = 0; i < 60 * 40; i += 1) {
    const result = tickWorld(world, [], sim);
    world = result.world;
    if (result.events.some((event) => event.type === 'docked')) return true;
  }
  return false;
}

describe('the soft pull between facing docking ports', () => {
  const sim = testSim();
  const without = { ...sim, catalog: { ...sim.catalog, tuning: { ...sim.catalog.tuning, docking: { ...sim.catalog.tuning.docking, attractDistanceM: undefined, attractAccelMS2: undefined } } } } as SimContext;

  it('draws in a pair whose ports miss by a metre, which drifts past without the pull', () => {
    expect(docks(sim, 1)).toBe(true);
    expect(docks(without, 1)).toBe(false);
  });

  it('still docks the straight approach', () => {
    expect(docks(sim, 0)).toBe(true);
  });
});
