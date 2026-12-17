import { describe, expect, it } from 'vitest';
import { assemble } from '../vessel/assemble';
import { blueprintFromStack } from '../vessel/blueprint';
import { canFire } from '../vessel/feed';
import { plumeTarget } from '../vessel/plume';
import { simWithRootBody } from '../testing/sim';
import type { SimEvent } from './events';
import { spawnInFlight } from './spawn';
import { emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';

/** 2026-12-16 (the user): a blocked engine fires anyway, and its exhaust burns the part in its way. */
describe('a blocked engine', () => {
  const sim = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
  const blocked = blueprintFromStack('Blocked', [
    { id: 'capsule', partId: 'capsule' },
    { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 2 } },
    { id: 'engine', partId: 'engine-a' },
    { id: 'under', partId: 'tank', params: { diameterM: 1, lengthM: 1 } },
  ]);

  it('has the part under it in its plume', () => {
    const assembly = assemble(blocked, sim.catalog);
    const engine = assembly.allParts.find((part) => part.instanceId === 'engine')!;
    expect(canFire(assembly, engine)).toBe(false);
    expect(plumeTarget(assembly, engine)?.instanceId).toBe('under');
    const clear = assemble(blueprintFromStack('Clear', [{ id: 'tank', partId: 'tank' }, { id: 'engine', partId: 'engine-a' }]), sim.catalog);
    expect(plumeTarget(clear, clear.allParts.find((part) => part.instanceId === 'engine')!)).toBeNull();
  });

  it('fires when staged and burns the part under it off', () => {
    let world: WorldState = spawnInFlight(emptyWorld(), blocked, 'cradle', { r: { x: 0, y: 7.4e6 }, v: { x: 0, y: 0 } }, Math.PI / 2, sim, true).world;
    world = stepWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
    const events: SimEvent[] = [];
    const start = world.vessels[0]!.motion;
    for (let i = 0; i < 60 * 40 && !events.some((event) => event.type === 'partLost'); i += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    // It moved under its own thrust.
    const now = world.vessels.find((vessel) => vessel.id === world.activeVesselId)!.motion;
    expect(now.kind === 'physics' && start.kind === 'physics' && Math.hypot(now.v.x, now.v.y) > 10).toBe(true);
    const lost = events.find((event) => event.type === 'partLost');
    expect(lost && lost.type === 'partLost' ? { cause: lost.cause, partId: lost.partId } : null).toEqual({ cause: 'heat', partId: 'under' });
  });

  it('burns a full solid motor stacked under another one before the upper one burns out (the user: "exhaust not causing parts under to overheat")', () => {
    const stack = blueprintFromStack('Stack', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'upper', partId: 'solid-motor' },
      { id: 'lower', partId: 'solid-motor' },
    ]);
    let world: WorldState = spawnInFlight(emptyWorld(), stack, 'cradle', { r: { x: 0, y: 7.4e6 }, v: { x: 0, y: 0 } }, Math.PI / 2, sim, true).world;
    world = stepWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
    let lostAtS: number | null = null;
    for (let i = 0; i < 60 * 30 && lostAtS === null; i += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      const lost = result.events.find((event) => event.type === 'partLost' && event.partId === 'lower');
      if (lost) lostAtS = i / 60;
    }
    expect(lostAtS).not.toBeNull();
    expect(lostAtS!).toBeLessThan(20);
  });
});
