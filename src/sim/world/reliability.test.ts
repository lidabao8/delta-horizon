import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { testSim } from '../testing/sim';
import { roll } from './reliability';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld } from './warp';

const sim = testSim();
const orbit = { r: { x: 0, y: 7.4e6 }, v: { x: -2300, y: 0 } };
const rocket: Blueprint = {
  formatVersion: 5,
  name: 'Reliability test',
  parts: [
    { id: 'capsule', partId: 'capsule', attachedTo: null },
    { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 1.5 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
    { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'tank', node: 'bottom' } },
    { id: 'rcs-l', partId: 'rcs-block', mirror: 'rcs-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: 0.75 } },
    { id: 'rcs-r', partId: 'rcs-block', mirror: 'rcs-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: 0.75 } },
  ],
};
const start = (rules: object): WorldState => {
  const world = spawnInFlight(emptyWorld(), rocket, 'cradle', orbit, 0, sim, false).world;
  return { ...world, rules: { ...world.rules, ...rules } };
};
const fire = (world: WorldState) => tickWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim);

describe('reliability and RCS rules', () => {
  it('a roll depends only on its seed, and is spread over 0 to 1', () => {
    expect(roll('a')).toBe(roll('a'));
    const values = Array.from({ length: 2000 }, (_, i) => roll(`engine/${i}`));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
    expect(values.filter((v) => v < 0.1).length).toBeGreaterThan(120);
    expect(values.filter((v) => v < 0.1).length).toBeLessThan(280);
  });

  it('with the default rules an engine lights and burns as always', () => {
    const result = fire(start({}));
    expect(result.events.some((event) => event.type === 'engineFailed')).toBe(false);
    expect(activeVessel(result.world)!.disabledEngines).toEqual([]);
    expect(result.events.some((event) => event.type === 'engineIgnited')).toBe(true);
  });

  it('with ignition failures certain the engine does not light, and switching it on lights it', () => {
    const failed = fire(start({ ignitionFailureChance: 1 }));
    expect(failed.events.find((event) => event.type === 'engineFailed')).toMatchObject({ partId: 'engine', cause: 'ignition' });
    expect(failed.events.some((event) => event.type === 'engineIgnited')).toBe(false);
    expect(activeVessel(failed.world)!.disabledEngines).toContain('engine');
    const retry = tickWorld(failed.world, [{ type: 'setEngineEnabled', partId: 'engine', enabled: true } as never], sim);
    expect(activeVessel(retry.world)!.disabledEngines).not.toContain('engine');
  });

  it('with certain shutdowns a burning engine switches itself off, once, with an event', () => {
    // 216,000 a hour is a certainty at 60 steps a second.
    const lit = fire(start({ engineShutdownPerHour: 3600 * 60 }));
    expect(lit.events.filter((event) => event.type === 'engineFailed' && event.cause === 'shutdown')).toHaveLength(1);
    expect(activeVessel(lit.world)!.disabledEngines).toEqual(['engine']);
    const next = tickWorld(lit.world, [], sim);
    expect(next.events.some((event) => event.type === 'engineFailed')).toBe(false);
  });

  it('with RCS disabled no thruster fires and the RCS switch does nothing', () => {
    const speed = (world: WorldState): number => {
      let w = world;
      w = tickWorld(w, [{ type: 'setTranslate', along: 1, across: 0 }], sim).world;
      const before = activeVessel(w)!.motion;
      for (let i = 0; i < 120; i += 1) w = tickWorld(w, [], sim).world;
      const after = activeVessel(w)!.motion;
      if (before.kind !== 'physics' || after.kind !== 'physics') return 0;
      return Math.hypot(after.v.x, after.v.y);
    };
    const on = speed(start({}));
    const off = speed(start({ rcsDisabled: true }));
    expect(on).not.toBe(off);
    const toggled = tickWorld(start({ rcsDisabled: true }), [{ type: 'toggleRcs' }], sim).world;
    expect(activeVessel(toggled)!.rcsOff).toBe(true);
  });
});
