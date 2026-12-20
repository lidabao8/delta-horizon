import { describe, expect, it } from 'vitest';
import { FIXED_DT_S } from '../constants';
import { vlen } from '../math/vec2';
import { starterRocket, testCatalog } from '../testing/catalog';
import { relativeError } from '../testing/orbits';
import { capsuleOnly, simWithRootBody, singleStageRocket, testSim } from '../testing/sim';
import { assemble, fullPropellant } from '../vessel/assemble';
import { blueprintFromStack } from '../vessel/blueprint';
import { rocketEquation, staged, vesselStats } from '../vessel/deltaV';
import { massProps } from '../vessel/massProps';
import type { Command } from './commands';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { spawnInFlight, spawnOnPad } from './spawn';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';

const catalog = testCatalog();

/** Runs `steps` fixed steps, sending the commands `script` returns for each step. */
function run(
  world: WorldState,
  sim: SimContext,
  steps: number,
  script: (step: number) => Command[] = () => [],
): { world: WorldState; events: SimEvent[] } {
  const events: SimEvent[] = [];
  let current = world;
  for (let step = 0; step < steps; step += 1) {
    const result = stepWorld(current, script(step), sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

const flying = (vessel: VesselState): { r: { x: number; y: number }; v: { x: number; y: number } } => {
  if (vessel.motion.kind !== 'physics') throw new Error(`expected a flying vessel, found ${vessel.motion.kind}`);
  return vessel.motion;
};

const fullThrottleFrom = (step: number): Command[] =>
  step === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 1 }] : [];

describe('a burn with no gravity', () => {
  const noGravity = simWithRootBody({ mu: 0, atmosphere: null });
  const inSpace = (blueprint = singleStageRocket()): WorldState =>
    spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: -1e7, y: 0 }, v: { x: 0, y: 0 } }, 0.3, noGravity).world;

  it('reaches the rocket-equation Δv to 1 part in 10⁶', () => {
    const blueprint = singleStageRocket();
    const stage = vesselStats(staged(blueprint, catalog), catalog, { gravityMS2: 9.81 }).stages[0]!;
    const steps = Math.ceil(stage.burnTimeS / FIXED_DT_S) + 30;
    const { world, events } = run(inSpace(blueprint), noGravity, steps, fullThrottleFrom);

    const vessel = activeVessel(world)!;
    const speed = vlen(flying(vessel).v);
    expect(relativeError(speed, stage.vacuum.deltaVMS)).toBeLessThan(1e-6);
    expect(relativeError(speed, rocketEquation(320, stage.startMassKg, stage.endMassKg))).toBeLessThan(1e-6);
    // It flew along its nose, and the tank is exactly empty.
    expect(Math.atan2(flying(vessel).v.y, flying(vessel).v.x)).toBeCloseTo(0.3, 9);
    expect(vessel.propellant['tank']).toBe(0);

    expect(events.map((event) => event.type)).toEqual(['engineIgnited', 'engineBurnout']);
    expect(events[1]!.timeS).toBeCloseTo(stage.burnTimeS, 6);
  });

  it.each(['engine-v', 'engine-l'])('reaches the rocket-equation Δv with the %s too', (engineId) => {
    const blueprint = blueprintFromStack('Probe', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 } },
      { id: 'engine', partId: engineId },
    ]);
    const stage = vesselStats(staged(blueprint, catalog), catalog, { gravityMS2: 9.81 }).stages[0]!;
    const { world } = run(inSpace(blueprint), noGravity, Math.ceil(stage.burnTimeS / FIXED_DT_S) + 30, fullThrottleFrom);
    const isp = catalog.parts[engineId]!.engine!.ispVacS;
    expect(relativeError(vlen(flying(activeVessel(world)!).v), rocketEquation(isp, stage.startMassKg, stage.endMassKg))).toBeLessThan(1e-6);
  });

  it('gives the same Δv at half throttle and with a thrust limit, taking longer', () => {
    const expected = vesselStats(staged(singleStageRocket(), catalog), catalog, { gravityMS2: 9.81 }).stages[0]!;
    const steps = Math.ceil((expected.burnTimeS * 2) / FIXED_DT_S) + 30;

    const halfThrottle = run(inSpace(), noGravity, steps, (step) =>
      step === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 0.5 }] : [],
    );
    expect(relativeError(vlen(flying(activeVessel(halfThrottle.world)!).v), expected.vacuum.deltaVMS)).toBeLessThan(1e-6);
    expect(halfThrottle.events[1]!.timeS).toBeCloseTo(expected.burnTimeS * 2, 6);

    const limited = run(inSpace(singleStageRocket(0.5)), noGravity, steps, fullThrottleFrom);
    expect(relativeError(vlen(flying(activeVessel(limited.world)!).v), expected.vacuum.deltaVMS)).toBeLessThan(1e-6);
    expect(limited.events[1]!.timeS).toBeCloseTo(expected.burnTimeS * 2, 6);
  });

  it('does nothing until the engine is staged, and stops when the throttle is cut', () => {
    const unlit = run(inSpace(), noGravity, 60, (step) => (step === 0 ? [{ type: 'setThrottle', value: 1 }] : []));
    expect(vlen(flying(activeVessel(unlit.world)!).v)).toBe(0);

    const cut = run(inSpace(), noGravity, 120, (step) => {
      if (step === 0) return [{ type: 'stage' }, { type: 'setThrottle', value: 1 }];
      if (step === 60) return [{ type: 'setThrottle', value: 0 }];
      return [];
    });
    const after = run(cut.world, noGravity, 60);
    expect(flying(activeVessel(after.world)!).v).toEqual(flying(activeVessel(cut.world)!).v);
    expect(activeVessel(cut.world)!.propellant['tank']).toBeGreaterThan(0);
  });

  it('clamps throttle and steering to their ranges', () => {
    const { world } = run(inSpace(), noGravity, 1, () => [
      { type: 'setThrottle', value: 7 },
      { type: 'setSteer', value: -3 },
    ]);
    expect(activeVessel(world)!.throttle).toBe(1);
    expect(activeVessel(world)!.steer).toBe(-1);
  });

  it('turns under steering using the capsule’s torque and the vessel’s inertia', () => {
    const blueprint = singleStageRocket();
    const assembly = assemble(blueprint, catalog);
    const inertia = massProps(assembly, fullPropellant(assembly)).inertiaKgM2;
    const { world } = run(inSpace(blueprint), noGravity, 60, (step) => (step === 0 ? [{ type: 'setSteer', value: 1 }] : []));
    expect(activeVessel(world)!.angularRateRadS).toBeCloseTo(5000 / inertia, 9);
    expect(activeVessel(world)!.angleRad).toBeCloseTo(0.3 + 0.5 * (5000 / inertia), 9);
  });

  it('caps how fast a light vessel turns, and helps a heavy one turn', () => {
    const { minRadS2, maxRadS2 } = catalog.tuning.turnAcceleration;
    const rateAfterOneSecond = (blueprint: ReturnType<typeof capsuleOnly>): number =>
      activeVessel(run(inSpace(blueprint), noGravity, 60, (step) => (step === 0 ? [{ type: 'setSteer', value: 1 }] : [])).world)!
        .angularRateRadS;
    // A bare capsule's raw torque would give about 29 rad/s²; it is held to the maximum.
    const capsuleInertia = massProps(assemble(capsuleOnly(), catalog), {}).inertiaKgM2;
    expect(5000 / capsuleInertia).toBeGreaterThan(maxRadS2 * 10);
    expect(rateAfterOneSecond(capsuleOnly())).toBeCloseTo(maxRadS2, 9);
    // The full starter rocket's would give about 0.01 rad/s²; it gets the minimum.
    const rocket = starterRocket();
    const rocketAssembly = assemble(rocket, catalog);
    expect(5000 / massProps(rocketAssembly, fullPropellant(rocketAssembly)).inertiaKgM2).toBeLessThan(minRadS2 / 2);
    expect(rateAfterOneSecond(rocket)).toBeCloseTo(minRadS2, 6);
  });

  it('gives no turning at all to a vessel without a capsule', () => {
    const debris = blueprintFromStack('Tank', [
      { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
      { id: 'engine', partId: 'engine-a' },
    ]);
    const { world } = run(inSpace(debris), noGravity, 60, (step) => (step === 0 ? [{ type: 'setSteer', value: 1 }] : []));
    expect(activeVessel(world)!.angularRateRadS).toBe(0);
  });
});

describe('determinism', () => {
  const sim = testSim();
  const script = (step: number): Command[] => {
    if (step === 0) return [{ type: 'stage' }, { type: 'setThrottle', value: 1 }];
    if (step === 200) return [{ type: 'setSteer', value: -0.4 }];
    if (step === 260) return [{ type: 'setSteer', value: 0 }];
    if (step === 900) return [{ type: 'setThrottle', value: 0.35 }];
    return [];
  };
  const start = (): WorldState => spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;

  it('the same commands always produce the same world', () => {
    const first = run(start(), sim, 3000, script);
    const second = run(start(), sim, 3000, script);
    expect(second.world).toEqual(first.world);
    expect(second.events).toEqual(first.events);
    expect(first.world.timeS).toBeCloseTo(3000 * FIXED_DT_S, 9);
  });

  it('the world is plain data: it survives JSON and continues identically', () => {
    const half = run(start(), sim, 1500, script);
    const copy = JSON.parse(JSON.stringify(half.world)) as WorldState;
    expect(copy).toEqual(half.world);

    const original = run(half.world, sim, 1500, (step) => script(step + 1500));
    const restored = run(copy, sim, 1500, (step) => script(step + 1500));
    expect(restored.world).toEqual(original.world);
  });

  it('does not change the world it is given', () => {
    const world = start();
    const snapshot = JSON.stringify(world);
    run(world, sim, 100, script);
    expect(JSON.stringify(world)).toBe(snapshot);
  });
});

describe('the launch pad', () => {
  const sim = testSim();
  const cradle = sim.bodies.bodies['cradle']!;
  const onPad = (blueprint = starterRocket()): WorldState => spawnOnPad(emptyWorld(), blueprint, 'cradle', sim).world;

  it('starts the rocket landed, upright and fully fuelled at the launch site', () => {
    const vessel = activeVessel(onPad())!;
    expect(vessel.motion).toEqual({ kind: 'landed', longitudeRad: Math.PI / 2 });
    expect(vessel.angleRad).toBeCloseTo(Math.PI / 2, 12);
    expect(vessel.id).toBe('vessel-1');
    expect(vessel.name).toBe('Lumen Starter');
    expect(vessel.throttle).toBe(0);
    expect(vessel.nextStage).toBe(0);
    expect(Object.keys(vessel.propellant)).toHaveLength(3);
  });

  it('a vessel on the pad stays on the pad as Cradle rotates', () => {
    const { world, events } = run(onPad(), sim, 60 * 600);
    const vessel = activeVessel(world)!;
    expect(vessel.motion).toEqual({ kind: 'landed', longitudeRad: Math.PI / 2 });
    // Ten minutes of a six-hour clockwise day: 10° to the right, still upright.
    expect(vessel.angleRad).toBeCloseTo(Math.PI / 2 - (2 * Math.PI * 600) / 21_600, 9);
    expect(vessel.angularRateRadS).toBe(cradle.rotationRateRadS);
    expect(events).toEqual([]);
  });

  it('holds the rocket down while thrust is below its weight, draining the tanks', () => {
    // The starter rocket needs about 66% throttle to lift at sea level (liftoff TWR 1.52).
    const { world, events } = run(onPad(), sim, 600, (step) =>
      step === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 0.5 }] : [],
    );
    const vessel = activeVessel(world)!;
    expect(vessel.motion.kind).toBe('landed');
    expect(events.map((event) => event.type)).toEqual(['engineIgnited']);
    const flow = (0.5 * 400_000) / (320 * 9.80665);
    // The first stage's 1.75 × 5 m tank drains; the second stage's 1.25 × 2.75 m tank stays full.
    const full = Math.PI * 0.875 ** 2 * 5 * 1000;
    expect(vessel.propellant['stage-1-tank']).toBeCloseTo(full - flow * 10, 4);
    expect(vessel.propellant['stage-2-tank']).toBeCloseTo(Math.PI * 0.625 ** 2 * 2.75 * 1000, 6);
  });

  it('lifts off at full throttle, starting with the ground’s velocity', () => {
    const first = run(onPad(), sim, 1, fullThrottleFrom);
    expect(first.events.map((event) => event.type)).toEqual(['engineIgnited', 'liftoff']);
    const vessel = activeVessel(first.world)!;
    const motion = flying(vessel);
    // One step after release it has barely moved and still carries the ground's 186 m/s eastward.
    expect(motion.v.x).toBeCloseTo(186.2, 0);
    expect(Math.abs(motion.v.y)).toBeLessThan(0.2);
    expect(vlen(motion.r)).toBeGreaterThan(cradle.radiusM);

    const later = run(first.world, sim, 60 * 20);
    const climbing = flying(activeVessel(later.world)!);
    expect(vlen(climbing.r) - cradle.radiusM).toBeGreaterThan(500);
    expect(later.events).toEqual([]);
  });

  it('a static fire that runs dry reports burnout and stays put', () => {
    const { world, events } = run(onPad(singleStageRocket(0.01)), sim, 60 * 2100, fullThrottleFrom);
    expect(activeVessel(world)!.motion.kind).toBe('landed');
    expect(activeVessel(world)!.propellant['tank']).toBe(0);
    expect(events.map((event) => event.type)).toEqual(['engineIgnited', 'engineBurnout']);
  }, 30_000);

  it('ignores commands when there is no active vessel', () => {
    const result = stepWorld(emptyWorld(), [{ type: 'stage' }, { type: 'setThrottle', value: 1 }], sim);
    expect(result.world).toEqual({ ...emptyWorld(), timeS: FIXED_DT_S });
    expect(result.events).toEqual([]);
  });

  it('gives each spawned vessel its own id and makes the newest one active', () => {
    const first = spawnOnPad(emptyWorld(), capsuleOnly(), 'cradle', sim);
    const second = spawnInFlight(first.world, capsuleOnly(), 'lumen', { r: { x: 3e5, y: 0 }, v: { x: 0, y: 400 } }, 0, sim);
    expect(second.world.vessels.map((vessel) => vessel.id)).toEqual(['vessel-1', 'vessel-2']);
    expect(second.world.activeVesselId).toBe('vessel-2');
    expect(() => spawnOnPad(emptyWorld(), capsuleOnly(), 'lumen', sim)).toThrow('Lumen has no launch site.');
    expect(() => spawnInFlight(emptyWorld(), capsuleOnly(), 'zephyr', { r: { x: 1, y: 0 }, v: { x: 0, y: 0 } }, 0, sim)).toThrow(
      'Unknown body "zephyr"',
    );
  });
});
