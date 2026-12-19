import { describe, expect, it } from 'vitest';
import { starterRocket, testCatalog } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { withStoredPlaces } from '../vessel/placement';
import { applyCommand } from './commands';
import { spawnOnPad } from './spawn';
import { emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';

/** 2026-12-19 (the user: the craft is "exploding when decoupling"): a decoupler fired on the pad pushes nothing into the ground. */
describe('decoupling on the ground', () => {
  const catalog = testCatalog();
  const sim = testSim();
  const keep = ['capsule', 'parachute', 'lander-tank', 'lander-engine', 'decoupler-2'];
  // The lander alone, standing on its decoupler: the first press drops the decoupler and lights the engine.
  const lander = withStoredPlaces({ ...starterRocket(), parts: starterRocket().parts.filter((part) => keep.includes(part.id)) }, catalog);

  it('leaves the dropped decoupler lying whole on the pad, and the rocket flies', () => {
    let world: WorldState = spawnOnPad(emptyWorld(), lander, 'cradle', sim).world;
    world = applyCommand(world, { type: 'setThrottle', value: 1 }, sim).world;
    const pressed = applyCommand(world, { type: 'stage' }, sim);
    expect(pressed.events.map((event) => event.type)).toContain('stageSeparated');
    world = pressed.world;
    const lost: string[] = [];
    for (let i = 0; i < 300; i += 1) {
      const step = stepWorld(world, [], sim);
      world = step.world;
      for (const event of step.events) if (event.type === 'destroyed' || event.type === 'partLost') lost.push(event.type);
    }
    expect(lost).toEqual([]);
    expect(world.vessels).toHaveLength(2);
    expect(world.vessels.find((vessel) => vessel.isDebris)!.motion.kind).toBe('landed');
    expect(world.vessels.find((vessel) => !vessel.isDebris)!.motion.kind).toBe('physics');
  });
});
