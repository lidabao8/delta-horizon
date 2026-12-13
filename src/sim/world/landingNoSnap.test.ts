import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { legLander, LEGS_OUT, LEGS_STOWED, overLumen, type OverLumen } from '../testing/landers';
import { getBody } from '../bodies/system';
import { bodyRotationAt } from '../bodies/rotation';
import { angleDelta } from '../math/angles';
import type { Blueprint } from '../data/blueprintSchema';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { activeVessel, type LegsState, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld, warpToIndex } from './warp';

/**
 * Landing is only a status (2026-12-12, the user: "no movement of the craft or rotation or any visible twitch, it should just show
 * landed if speed is low enough"): on the step a craft becomes landed, it moves and turns no more than it was already moving and
 * turning. Since 2026-12-13 it is only a label over physics that runs on unchanged ("shouldnt be a no physics state, it shouldnt
 * change anything about physics"): the same flight with and without the label is the same bit for bit, and it stays put once settled.
 */
const sim = testSim();
const lumen = getBody(sim.bodies, 'lumen');

/** Where the vessel is on the turning ground: its position in the body's own frame, and its tilt from local vertical. */
function pose(world: WorldState): { x: number; y: number; tiltRad: number } {
  const vessel = activeVessel(world)!;
  const { r, angleRad } = vesselKinematics(vessel, world.timeS, sim);
  const turn = -bodyRotationAt(lumen, world.timeS);
  return {
    x: r.x * Math.cos(turn) - r.y * Math.sin(turn),
    y: r.x * Math.sin(turn) + r.y * Math.cos(turn),
    tiltRad: angleDelta(Math.atan2(r.y, r.x), angleRad),
  };
}

interface Landing {
  readonly events: SimEvent[];
  /** How far it moved and turned on the step it became landed, and on the step before. */
  readonly landingStep: { moveM: number; turnRad: number };
  readonly stepBefore: { moveM: number; turnRad: number };
  readonly world: WorldState;
}

function land(blueprint: Blueprint, legs: LegsState, drop: OverLumen): Landing {
  let world = overLumen(blueprint, legs, drop);
  const events: SimEvent[] = [];
  let before = pose(world);
  let last = { moveM: 0, turnRad: 0 };
  for (let step = 0; step < 60 * 60; step += 1) {
    const result = stepWorld(world, [], sim);
    world = result.world;
    events.push(...result.events);
    expect(activeVessel(world)).toBeDefined();
    const now = pose(world);
    const change = { moveM: Math.hypot(now.x - before.x, now.y - before.y), turnRad: Math.abs(now.tiltRad - before.tiltRad) };
    if (activeVessel(world)!.motion.kind === 'landed') return { events, landingStep: change, stepBefore: last, world };
    before = now;
    last = change;
  }
  throw new Error('never landed');
}

describe('landing is only a status', () => {
  it.each([
    ['on legs, upright, at 2 m/s', legLander(), LEGS_OUT, { descentMS: 2 }],
    ['on legs, tilted, at 3 m/s', legLander(), LEGS_OUT, { descentMS: 3, tiltRad: 0.15 }],
    ['on its engine with no legs, at 1.5 m/s', legLander(false), LEGS_STOWED, { descentMS: 1.5 }],
    ['on its engine with no legs, tilted, at 1 m/s', legLander(false), LEGS_STOWED, { descentMS: 1, tiltRad: 0.1 }],
  ] as const)('%s: the step it becomes landed moves and turns it no more than the step before, then it settles and stays put', (_name, blueprint, legs, drop) => {
    const { events, landingStep, stepBefore, world } = land(blueprint, legs, drop);
    expect(events.find((event) => event.type === 'landed')).toMatchObject({ type: 'landed', settled: true });
    expect(events.some((event) => event.type === 'partLost' || event.type === 'destroyed')).toBe(false);
    // It was already all but still (under the settling speeds, 0.12 m/s and 0.03 rad/s, so 2 mm and 0.0005 rad a step), and the
    // switch adds nothing to that: no hop, no sink, no turn.
    expect(landingStep.moveM).toBeLessThan(0.002);
    expect(landingStep.turnRad).toBeLessThan(0.0005);
    expect(landingStep.moveM).toBeLessThan(stepBefore.moveM + 1e-4);
    expect(landingStep.turnRad).toBeLessThan(stepBefore.turnRad + 2e-5);
    // Landed is only a label (2026-12-13): physics runs on as before, so what is left of the settling (millimetres) carries on, and
    // then it stays put, with no creep down the ground's slope.
    let later = world;
    for (let tick = 0; tick < 600; tick += 1) later = tickWorld(later, [], sim).world;
    expect(activeVessel(later)!.motion.kind).toBe('landed');
    const rest = pose(later);
    expect(Math.hypot(rest.x - pose(world).x, rest.y - pose(world).y)).toBeLessThan(0.03);
    for (let tick = 0; tick < 600; tick += 1) later = tickWorld(later, [], sim).world;
    const after = pose(later);
    expect(Math.hypot(after.x - rest.x, after.y - rest.y)).toBeLessThan(1e-5);
    expect(after.tiltRad).toBeCloseTo(rest.tiltRad, 6);
    // Into time warp on rails and out again: pinned where it stands, then flown on from there, with no jump either way.
    later = tickWorld(later, [{ type: 'setWarp', index: warpToIndex(sim.catalog.tuning) }], sim).world;
    expect(activeVessel(later)!.motion).not.toHaveProperty('r');
    const pinned = pose(later);
    expect(Math.hypot(pinned.x - after.x, pinned.y - after.y)).toBeLessThan(1e-6);
    for (let tick = 0; tick < 30; tick += 1) later = tickWorld(later, [], sim).world;
    later = tickWorld(later, [{ type: 'setWarp', index: 0 }], sim).world;
    for (let tick = 0; tick < 120; tick += 1) later = tickWorld(later, [], sim).world;
    expect(activeVessel(later)!.motion).toHaveProperty('r');
    const flown = pose(later);
    expect(Math.hypot(flown.x - pinned.x, flown.y - pinned.y)).toBeLessThan(1e-4);
    expect(flown.tiltRad).toBeCloseTo(pinned.tiltRad, 5);
  });

  it.each([
    ['on legs, tilted, at 3 m/s', legLander(), LEGS_OUT, { descentMS: 3, tiltRad: 0.15 }],
    ['on its engine with no legs, tilted, at 1 m/s', legLander(false), LEGS_STOWED, { descentMS: 1, tiltRad: 0.1 }],
  ] as const)('%s: becoming landed changes nothing about its physics, bit for bit (2026-12-13)', (_name, blueprint, legs, drop) => {
    const run = (): { landedSteps: number; states: string[] } => {
      let world = overLumen(blueprint, legs, drop);
      const states: string[] = [];
      let landedSteps = 0;
      for (let step = 0; step < 60 * 20; step += 1) {
        world = stepWorld(world, [], sim).world;
        const vessel = activeVessel(world)!;
        if (vessel.motion.kind === 'landed') landedSteps += 1;
        const { r, v, angleRad, angularRateRadS } = vesselKinematics(vessel, world.timeS, sim);
        states.push(JSON.stringify([r, v, angleRad, angularRateRadS, vessel.sasMode, vessel.sasHoldAngleRad, vessel.legs]));
      }
      return { landedSteps, states };
    };
    const labelled = run();
    // The same flight with the label never put on (it never counts as at rest).
    const ground = sim.catalog.tuning.legs.ground as { settleSpeedMS: number };
    const settleSpeedMS = ground.settleSpeedMS;
    ground.settleSpeedMS = 1e-12;
    let unlabelled: ReturnType<typeof run>;
    try {
      unlabelled = run();
    } finally {
      ground.settleSpeedMS = settleSpeedMS;
    }
    expect(labelled.landedSteps).toBeGreaterThan(60);
    expect(unlabelled.landedSteps).toBe(0);
    expect(labelled.states).toEqual(unlabelled.states);
  });

  it('lifts off again from a landing on its engine alone and climbs away', () => {
    let { world } = land(legLander(false), LEGS_STOWED, { descentMS: 1.5 });
    const startM = Math.hypot(pose(world).x, pose(world).y);
    let liftoffs = 0;
    let landings = 0;
    for (let tick = 0; tick < 120; tick += 1) {
      const commands = tick === 0 ? [{ type: 'stage' as const }, { type: 'setThrottle' as const, value: 1 }] : [];
      const result = tickWorld(world, commands, sim);
      world = result.world;
      liftoffs += result.events.filter((event) => event.type === 'liftoff').length;
      landings += result.events.filter((event) => event.type === 'landed').length;
    }
    expect(liftoffs).toBe(1);
    expect(landings).toBe(0);
    expect(activeVessel(world)!.motion.kind).toBe('physics');
    expect(Math.hypot(pose(world).x, pose(world).y) - startM).toBeGreaterThan(1);
  });

  it('a part that is not a leg rests on the ground below its crash tolerance and breaks off above it', () => {
    // The lander's engine (crash tolerance 8 m/s) takes the touchdown with no legs.
    const gentle = land(legLander(false), LEGS_STOWED, { descentMS: 6 });
    expect(gentle.events.some((event) => event.type === 'partLost')).toBe(false);
    let world = overLumen(legLander(false), LEGS_STOWED, { descentMS: 10 });
    const events: SimEvent[] = [];
    for (let step = 0; step < 60 * 10; step += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(events.find((event) => event.type === 'partLost')).toMatchObject({ cause: 'impact', partName: expect.stringMatching(/engine/i) });
  });
});
