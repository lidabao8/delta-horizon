import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { capsuleParts, stack } from '../testing/designs';
import { testSim } from '../testing/sim';
import { autoStage, stageContents } from '../vessel/staging';
import { withStoredPlaces } from '../vessel/placement';
import { flightReadouts } from './readouts';
import { spawnInFlight, spawnLanded } from './spawn';
import { stepWorld } from './step';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { launchDesign } from '../career/launch';

/** Milestone UX: launch clamps, action groups, rename, sandbox cheats, flags and lights, in the sim. */
const sim = testSim();
const catalog = sim.catalog;

/** Capsule, a tank and Engine A, with `sides` hung in mirrored pairs on the tank and the staging worked out again. */
function rocket(sides: string[] = [], extra: (blueprint: Blueprint) => Blueprint = (b) => b): Blueprint {
  const base = stack('Test', [...capsuleParts, ['tank', 'tank', { diameterM: 1.25, lengthM: 3 }], ['engine', 'engine-a']]);
  const hung = sides.flatMap((partId, index) => (['left', 'right'] as const).map((node) => ({ id: `${partId}-${index}-${node}`, partId, attachedTo: { instanceId: 'tank', node, alongM: 1.5 } })));
  return autoStage(extra(withStoredPlaces({ ...base, parts: [...base.parts, ...hung] }, catalog)), catalog);
}

const onPad = (design: Blueprint): WorldState => spawnLanded(emptyWorld(), design, 'cradle', Math.PI / 2, sim).world;
const run = (world: WorldState, seconds: number, commands: Parameters<typeof stepWorld>[1] = []): WorldState => {
  let current = stepWorld(world, commands, sim).world;
  for (let i = 1; i < seconds * 60; i += 1) current = stepWorld(current, [], sim).world;
  return current;
};

describe('launch clamps', () => {
  it('fire on their own press after the first engines, and hold the rocket until then', () => {
    const design = rocket(['launch-clamp']);
    const clamp = design.parts.find((part) => part.partId === 'launch-clamp')!;
    const engine = design.parts.find((part) => part.id === 'engine')!;
    expect(engine.stage).toBe(0);
    expect(clamp.stage).toBe(1);
    expect(stageContents(design, catalog, 1)).toMatchObject({ clamps: 2, engines: 0, decouplers: 0 });
    // Full throttle and the engine lit: two seconds later it still stands.
    let world = run(onPad(design), 2, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }]);
    expect(activeVessel(world)!.motion.kind).toBe('landed');
    // The next press lets go: it is off the ground within a second, and the clamps stayed behind.
    world = run(world, 1, [{ type: 'stage' }]);
    expect(activeVessel(world)!.motion.kind).toBe('physics');
    expect(activeVessel(world)!.blueprint.parts.some((part) => part.partId === 'launch-clamp')).toBe(false);
  });

  it('change nothing in the staging of a design without them', () => {
    const plain = rocket();
    expect(plain.parts.find((part) => part.partId === 'parachute')!.stage).toBe(1);
  });
});

describe('action groups', () => {
  const grouped = rocket(['landing-leg'], (b) => ({ ...b, parts: b.parts.map((part) => (part.id === 'engine' || part.partId === 'landing-leg' ? { ...part, group: 2 } : part)) }));

  it('switch the group’s engines off and on again, and move its legs', () => {
    const lifted = run(onPad(grouped), 1, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }]);
    expect(activeVessel(lifted)!.motion.kind).toBe('physics');
    const off = stepWorld(lifted, [{ type: 'actionGroup', group: 2 }], sim).world;
    expect(activeVessel(off)!.disabledEngines).toContain('engine');
    expect(activeVessel(off)!.legs.deployed).not.toBe(activeVessel(lifted)!.legs.deployed);
    const on = stepWorld(off, [{ type: 'actionGroup', group: 2 }], sim).world;
    expect(activeVessel(on)!.disabledEngines).not.toContain('engine');
  });

  it('do nothing for a group with no parts', () => {
    const world = onPad(grouped);
    expect(stepWorld(world, [{ type: 'actionGroup', group: 5 }], sim).world.vessels).toEqual(stepWorld(world, [], sim).world.vessels);
  });
});

describe('rename, lights and flags', () => {
  it('renames the flown vessel, and ignores a blank name', () => {
    const world = stepWorld(onPad(rocket()), [{ type: 'renameVessel', name: '  Hopper  ' }], sim).world;
    expect(activeVessel(world)!.name).toBe('Hopper');
    expect(activeVessel(stepWorld(world, [{ type: 'renameVessel', name: '   ' }], sim).world)!.name).toBe('Hopper');
  });

  it('switches lights only on a vessel that has one', () => {
    const lit = rocket([], (b) => ({ ...b, parts: [...b.parts, { id: 'lamp', partId: 'light', attachedTo: { instanceId: 'capsule', node: 'overlay' as const }, place: { ...b.parts.find((part) => part.id === 'capsule')!.place! } }] }));
    expect(activeVessel(stepWorld(onPad(lit), [{ type: 'toggleLights' }], sim).world)!.lightsOn).toBe(true);
    expect(activeVessel(stepWorld(onPad(rocket()), [{ type: 'toggleLights' }], sim).world)!.lightsOn).toBeUndefined();
  });

  it('keeps planted flags through a launch and leaving flight', () => {
    const lumen = spawnLanded(emptyWorld(), rocket(), 'lumen', 1, sim).world;
    const planted = stepWorld(lumen, [{ type: 'plantFlag' }], sim).world;
    const launched = launchDesign({ ...planted, career: null }, rocket(), 'cradle', sim);
    expect(launched.flags).toEqual(planted.flags);
    const left = stepWorld(launched, [{ type: 'leaveFlight' }], sim).world;
    expect(left.flags).toEqual(planted.flags);
    const removed = stepWorld(left, [{ type: 'removeVessel', vesselId: left.vessels[0]!.id }], sim).world;
    expect(removed.flags).toEqual(planted.flags);
  });

  it('plants a flag on Lumen, never at home', () => {
    const lumen = spawnLanded(emptyWorld(), rocket(), 'lumen', 1, sim).world;
    const planted = stepWorld(lumen, [{ type: 'plantFlag' }], sim).world;
    expect(planted.flags).toEqual([expect.objectContaining({ bodyId: 'lumen', name: 'Test' })]);
    expect(stepWorld(onPad(rocket()), [{ type: 'plantFlag' }], sim).world.flags).toBeUndefined();
  });
});

describe('sandbox cheats', () => {
  it('infinite propellant: a burn uses none', () => {
    const world = onPad(rocket());
    const cheating = { ...world, rules: { ...world.rules, infinitePropellant: true as const } };
    const flown = run(cheating, 5, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }]);
    expect(activeVessel(flown)!.propellant).toEqual(activeVessel(world)!.propellant);
    expect(flightReadouts(activeVessel(flown)!, flown.timeS, sim).altitudeM).toBeGreaterThan(100);
  });

  it('no crash damage: a fall at 60 m/s settles instead of breaking', () => {
    const fall = (noCrash: boolean): WorldState => {
      const body = sim.bodies.bodies['lumen']!;
      const world = spawnInFlight(emptyWorld(), rocket(), 'lumen', { r: { x: 0, y: body.radiusM + 200 }, v: { x: 0, y: -60 } }, Math.PI / 2, sim).world;
      // 2026-12-12: the hit is physical now, so with no crash damage it tumbles and slides a while before it comes to rest.
      return run(noCrash ? { ...world, rules: { ...world.rules, noCrashDamage: true as const } } : world, 30);
    };
    expect(activeVessel(fall(false))).toBeUndefined();
    expect(activeVessel(fall(true))!.motion.kind).toBe('landed');
  });
});
