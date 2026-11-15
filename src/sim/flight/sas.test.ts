import { describe, expect, it } from 'vitest';
import { surfaceStateAt } from '../bodies/rotation';
import { angleDelta } from '../math/angles';
import { starterRocket } from '../testing/catalog';
import { capsuleOnly, simWithRootBody, singleStageRocket, testSim } from '../testing/sim';
import type { Command } from '../world/commands';
import { flightReadouts } from '../world/readouts';
import { spawnInFlight, spawnOnPad } from '../world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { stepWorld } from '../world/step';
import { sasAcceleration, sasRestAngle } from './attitude';
import { attitudeControl, nextSasMode, sasTarget } from './sas';

const noGravity = simWithRootBody({ mu: 0, atmosphere: null });
const sim = testSim();
const cradle = sim.bodies.bodies['cradle']!;

/** Runs the world, recording the nose angle after every step. */
function recordAngles(world: WorldState, steps: number, script: (step: number) => Command[] = () => []) {
  const angles: number[] = [];
  let current = world;
  for (let step = 0; step < steps; step += 1) {
    current = stepWorld(current, script(step), noGravity).world;
    angles.push(activeVessel(current)!.angleRad);
  }
  return { world: current, angles };
}

const inSpace = (blueprint = starterRocket(), angleRad = 0): WorldState =>
  spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: 2e6, y: 0 }, v: { x: 0, y: 100 } }, angleRad, noGravity)
    .world;

const withHold = (world: WorldState, holdAngleRad: number): WorldState => ({
  ...world,
  vessels: [{ ...activeVessel(world)!, sasMode: 'hold', sasHoldAngleRad: holdAngleRad }],
});

describe('the SAS control law', () => {
  it('is the critically damped controller close to the target', () => {
    // ωₙ²·error − 2ωₙ·rate
    expect(sasAcceleration(0.001, 0, 2, 10)).toBeCloseTo(4 * 0.001, 12);
    expect(sasAcceleration(0.001, 0.0005, 2, 10)).toBeCloseTo(4 * 0.001 - 4 * 0.0005, 12);
    expect(sasAcceleration(-0.002, 0, 2, 10)).toBeCloseTo(-0.008, 12);
  });

  it('never asks for more than the torque available', () => {
    expect(sasAcceleration(2, 0, 2, 0.05)).toBe(0.05);
    expect(sasAcceleration(-2, 0, 2, 0.05)).toBe(-0.05);
  });

  it('brakes while still short of the target when it is turning too fast to stop', () => {
    expect(sasAcceleration(0.5, 1, 2, 0.05)).toBe(-0.05);
  });

  it('predicts where it will bring a turn to rest', () => {
    // Little torque: the braking distance rate² / (2 · 0.7 · a) decides.
    expect(sasRestAngle(1, 0.2, 2, 0.1)).toBeCloseTo(1 + 0.04 / 0.14, 12);
    expect(sasRestAngle(1, -0.2, 2, 0.1)).toBeCloseTo(1 - 0.04 / 0.14, 12);
    // Plenty of torque: the settling distance rate / ωₙ decides.
    expect(sasRestAngle(1, 0.2, 2, 50)).toBeCloseTo(1.1, 12);
    expect(sasRestAngle(1, 0.2, 2, 0)).toBe(1);
    expect(sasRestAngle(1, 0, 2, 0.1)).toBe(1);
  });
});

describe('sasTarget and attitudeControl', () => {
  const inputs = { mode: 'hold' as const, holdAngleRad: 1.2, velocity: { x: 0, y: 50 }, angleRad: 0.3 };

  it('picks the target for each mode', () => {
    expect(sasTarget({ ...inputs, mode: 'off' })).toBeNull();
    expect(sasTarget(inputs)).toBe(1.2);
    expect(sasTarget({ ...inputs, mode: 'prograde' })).toBeCloseTo(Math.PI / 2, 12);
    expect(sasTarget({ ...inputs, mode: 'retrograde' })).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect(sasTarget({ ...inputs, mode: 'maneuver', burnDirectionRad: 2.2 })).toBe(2.2);
    expect(sasTarget({ ...inputs, mode: 'maneuver', burnDirectionRad: null })).toBe(0.3);
  });

  it('holds its attitude when there is no velocity to follow', () => {
    expect(sasTarget({ ...inputs, mode: 'prograde', velocity: { x: 0.1, y: 0 } })).toBe(0.3);
  });

  it('lets steering win, and does nothing without torque', () => {
    expect(attitudeControl(1, 5000, 2, inputs)).toEqual({ kind: 'torque', torqueNm: 5000 });
    expect(attitudeControl(0, 5000, 2, inputs)).toMatchObject({ kind: 'sas', targetRad: 1.2, maxTorqueNm: 5000 });
    expect(attitudeControl(0, 5000, 2, { ...inputs, mode: 'off' })).toEqual({ kind: 'torque', torqueNm: 0 });
    expect(attitudeControl(1, 0, 2, inputs)).toEqual({ kind: 'torque', torqueNm: 0 });
  });

  it('cycles off, hold, prograde, retrograde, radial out, radial in (Milestone 7: the radial modes joined)', () => {
    expect(['off', 'hold', 'prograde', 'retrograde', 'radialOut', 'radialIn'].map((mode) => nextSasMode(mode as never))).toEqual([
      'hold',
      'prograde',
      'retrograde',
      'radialOut',
      'radialIn',
      'off',
    ]);
    // Maneuver mode joins the cycle only while there is a node, the target modes only while there is a target.
    expect(nextSasMode('retrograde', true)).toBe('maneuver');
    expect(nextSasMode('maneuver', true)).toBe('radialOut');
    expect(nextSasMode('maneuver', false)).toBe('off');
    expect(nextSasMode('radialIn', false, undefined, true)).toBe('target');
    expect(nextSasMode('target', false, undefined, true)).toBe('antiTarget');
    expect(nextSasMode('antiTarget', false, undefined, true)).toBe('off');
    // Only the modes allowed are offered: a new career's off and hold.
    expect(nextSasMode('hold', true, ['off', 'hold'], true)).toBe('off');
  });

  it('points at and away from the target, and away from and toward the body', () => {
    const base = { holdAngleRad: 0, velocity: { x: 0, y: 2000 }, angleRad: 0.3 };
    expect(sasTarget({ ...base, mode: 'target', targetDirectionRad: 1.2 })).toBe(1.2);
    expect(sasTarget({ ...base, mode: 'antiTarget', targetDirectionRad: 1.2 })).toBeCloseTo(1.2 + Math.PI, 12);
    // With no target, they keep the attitude, as maneuver mode does with no node.
    expect(sasTarget({ ...base, mode: 'target', targetDirectionRad: null })).toBe(0.3);
    expect(sasTarget({ ...base, mode: 'antiTarget' })).toBe(0.3);
    const position = { x: -3, y: 4 };
    expect(sasTarget({ ...base, mode: 'radialOut', position })).toBeCloseTo(Math.atan2(4, -3), 12);
    expect(sasTarget({ ...base, mode: 'radialIn', position })).toBeCloseTo(Math.atan2(4, -3) + Math.PI, 12);
    expect(sasTarget({ ...base, mode: 'radialOut' })).toBe(0.3);
  });
});

describe('SAS in flight', () => {
  const cases = [
    { name: 'the full starter rocket, which turns slowly', blueprint: starterRocket(), seconds: 90, steerSteps: 100 },
    { name: 'a light single-stage rocket', blueprint: singleStageRocket(), seconds: 30, steerSteps: 60 },
    { name: 'a bare capsule, which turns very quickly', blueprint: capsuleOnly(), seconds: 15, steerSteps: 5 },
  ];

  it.each(cases)('settles $name on a target heading without oscillating', ({ blueprint, seconds }) => {
    for (const target of [0.05, 0.8, 2.5, -1.4]) {
      const { world, angles } = recordAngles(withHold(inSpace(blueprint), target), 60 * seconds);
      // It ends on the target, at rest.
      expect(angleDelta(activeVessel(world)!.angleRad, target)).toBeCloseTo(0, 3);
      expect(activeVessel(world)!.angularRateRadS).toBeCloseTo(0, 3);

      // It approaches from one side and never goes past by more than a hair.
      const overshoot = Math.max(...angles.map((angle) => Math.sign(target) * (angle - target)));
      expect(overshoot).toBeLessThan(0.002);
      // And it never turns back the way it came.
      for (let i = 1; i < angles.length; i += 1) {
        expect(Math.sign(target) * (angles[i]! - angles[i - 1]!)).toBeGreaterThan(-1e-6);
      }
    }
  });

  it('takes the short way round', () => {
    const { world, angles } = recordAngles(withHold(inSpace(capsuleOnly(), 3), -3), 60 * 10);
    expect(angleDelta(activeVessel(world)!.angleRad, -3)).toBeCloseTo(0, 3);
    // From 3 rad to −3 rad the short way is forwards through π, not back through zero.
    expect(Math.min(...angles)).toBeGreaterThan(2.99);
  });

  it('follows prograde and retrograde', () => {
    const prograde = recordAngles(inSpace(singleStageRocket()), 60 * 30, (step) =>
      step === 0 ? [{ type: 'setSasMode', mode: 'prograde' }] : [],
    );
    expect(angleDelta(activeVessel(prograde.world)!.angleRad, Math.PI / 2)).toBeCloseTo(0, 3);

    const retrograde = recordAngles(inSpace(singleStageRocket()), 60 * 40, (step) =>
      step === 0 ? [{ type: 'setSasMode', mode: 'retrograde' }] : [],
    );
    expect(angleDelta(activeVessel(retrograde.world)!.angleRad, -Math.PI / 2)).toBeCloseTo(0, 3);
  });

  it('spins freely when off, and stops the spin when hold is switched on', () => {
    const spinning = recordAngles(inSpace(singleStageRocket()), 120, (step) => {
      if (step === 0) return [{ type: 'setSasMode', mode: 'off' }, { type: 'setSteer', value: 1 }];
      if (step === 60) return [{ type: 'setSteer', value: 0 }];
      return [];
    });
    const rate = activeVessel(spinning.world)!.angularRateRadS;
    expect(rate).toBeGreaterThan(0.1);
    // Off: the rate does not change with hands off.
    expect(activeVessel(recordAngles(spinning.world, 60).world)!.angularRateRadS).toBe(rate);

    const held = recordAngles(spinning.world, 60 * 20, (step) => (step === 0 ? [{ type: 'setSasMode', mode: 'hold' }] : []));
    expect(activeVessel(held.world)!.angularRateRadS).toBeCloseTo(0, 4);
    // It stopped going forwards: it did not swing back to where the key was pressed.
    const startAngle = activeVessel(spinning.world)!.angleRad;
    expect(Math.min(...held.angles)).toBeGreaterThan(startAngle);
  });

  it('in hold, steering turns the vessel and releasing stops it without swinging back', () => {
    const steered = recordAngles(inSpace(singleStageRocket()), 90, (step) => {
      if (step === 0) return [{ type: 'setSteer', value: 1 }];
      if (step === 45) return [{ type: 'setSteer', value: 0 }];
      return [];
    });
    const atRelease = steered.angles[45]!;
    const settled = recordAngles(steered.world, 60 * 15);
    const final = activeVessel(settled.world)!.angleRad;
    expect(activeVessel(settled.world)!.angularRateRadS).toBeCloseTo(0, 4);
    expect(final).toBeGreaterThan(atRelease);
    expect(Math.max(...settled.angles) - final).toBeLessThan(0.002);
  });

  it.each(cases)('stops $name after steering without swinging back', ({ blueprint, seconds, steerSteps }) => {
    const steered = recordAngles(inSpace(blueprint), steerSteps + 1, (step) => {
      if (step === 0) return [{ type: 'setSteer', value: -1 }];
      if (step === steerSteps) return [{ type: 'setSteer', value: 0 }];
      return [];
    });
    const settled = recordAngles(steered.world, 60 * seconds);
    const final = activeVessel(settled.world)!.angleRad;
    expect(activeVessel(settled.world)!.angularRateRadS).toBeCloseTo(0, 3);
    // Steering clockwise: the angle only ever decreases, down to where it stops.
    expect(final - Math.min(...settled.angles)).toBeLessThan(0.002);
  });

  it('does nothing while landed', () => {
    let world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    world = stepWorld(world, [{ type: 'setSasMode', mode: 'retrograde' }, { type: 'setSteer', value: 1 }], sim).world;
    for (let step = 0; step < 300; step += 1) world = stepWorld(world, [], sim).world;
    expect(flightReadouts(activeVessel(world)!, world.timeS, sim).noseFromVerticalRad).toBeCloseTo(0, 9);
  });
});

describe('the velocity reference', () => {
  const climbingThrough = (altitudeM: number, verticalMS: number): WorldState => {
    const state = surfaceStateAt(cradle, Math.PI / 2, 0, altitudeM);
    return spawnInFlight(
      emptyWorld(),
      capsuleOnly(),
      'cradle',
      { r: state.r, v: { x: state.v.x, y: state.v.y + verticalMS } },
      Math.PI / 2,
      sim,
    ).world;
  };
  const after = (world: WorldState, steps: number, commands: Command[] = []): WorldState => {
    let current = stepWorld(world, commands, sim).world;
    for (let step = 1; step < steps; step += 1) current = stepWorld(current, [], sim).world;
    return current;
  };

  it('starts as surface low down and orbit high up', () => {
    expect(activeVessel(climbingThrough(1000, 0))!.velocityReference).toBe('surface');
    expect(activeVessel(climbingThrough(80_000, 0))!.velocityReference).toBe('orbit');
  });

  it('switches to orbit climbing through 30 km and back to surface descending through it', () => {
    const up = after(climbingThrough(29_900, 500), 60);
    expect(activeVessel(up)!.velocityReference).toBe('orbit');
    const down = after(climbingThrough(30_100, -500), 60);
    expect(activeVessel(down)!.velocityReference).toBe('surface');
  });

  it('can be set by hand and then stays until the next crossing', () => {
    const world = after(climbingThrough(5000, 100), 120, [{ type: 'setVelocityReference', reference: 'orbit' }]);
    expect(activeVessel(world)!.velocityReference).toBe('orbit');
  });

  it('decides what the readouts and prograde refer to', () => {
    const world = climbingThrough(5000, 100);
    const surface = flightReadouts(activeVessel(world)!, 0, sim);
    expect(surface.referenceSpeedMS).toBeCloseTo(100, 6);
    expect(surface.progradeFromVerticalRad).toBeCloseTo(0, 6);

    const orbitWorld = stepWorld(world, [{ type: 'setVelocityReference', reference: 'orbit' }], sim).world;
    const orbit = flightReadouts(activeVessel(orbitWorld)!, orbitWorld.timeS, sim);
    // In non-rotating axes it also has the ground's 188 m/s sideways.
    expect(orbit.referenceSpeedMS).toBeGreaterThan(200);
    expect(Math.abs(orbit.progradeFromVerticalRad!)).toBeGreaterThan(1);
  });
});
