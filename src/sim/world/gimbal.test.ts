import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { allowed } from '../career/tech';
import { testSim } from '../testing/sim';
import { assemble } from '../vessel/assemble';
import { gimbalTorqueNm, engineStatus } from './advanceVessel';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld } from './state';
import { tickWorld } from './warp';

/** Engine gimbal (Milestone 5): a burning gimbal engine adds turning torque; every other engine adds none. */

const sim = testSim();
const orbit = { r: { x: 0, y: 7.4e6 }, v: { x: -2300, y: 0 } };
const rocket = (engine: string): Blueprint => ({
  formatVersion: 5,
  name: 'Gimbal test',
  parts: [
    { id: 'capsule', partId: 'capsule', attachedTo: null },
    { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
    { id: 'engine', partId: engine, attachedTo: { instanceId: 'tank', node: 'bottom' } },
  ],
});

function lit(engine: string) {
  let world = spawnInFlight(emptyWorld(), rocket(engine), 'cradle', orbit, 0, sim, true).world;
  world = tickWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
  return world;
}

describe('engine gimbal', () => {
  it('the retired Gimbal Engine swings 6°; since 2026-11-30 every liquid engine has a smaller range, and solids and electric engines none', () => {
    expect(sim.catalog.parts['engine-g']!.engine!.gimbalDeg).toBe(6);
    expect(sim.catalog.parts['engine-g']!.retired).toBe(true);
    for (const id of ['engine-a', 'engine-v', 'engine-l']) expect(sim.catalog.parts[id]!.engine!.gimbalDeg).toBeGreaterThan(0);
    for (const id of ['engine-a', 'engine-v', 'engine-l', 'engine-h', 'engine-n']) expect(sim.catalog.parts[id]!.engine!.gimbalDeg!).toBeLessThan(6);
    for (const id of ['solid-motor', 'engine-ion', 'engine-rj']) expect(sim.catalog.parts[id]!.engine!.gimbalDeg).toBeUndefined();
    expect(sim.catalog.tech.some((node) => node.unlocks.parts?.includes('engine-g'))).toBe(false);
    expect(sim.catalog.retiredTech.find((node) => node.unlocks.parts?.includes('engine-g'))?.id).toBe('thrustVectoring');
    expect(allowed(null, sim.catalog).parts).toBeNull();
  });

  it('adds torque by thrust, lever to the centre of mass and the sine of its angle, only while burning', () => {
    const world = lit('engine-g');
    const vessel = activeVessel(world)!;
    const assembly = assemble(vessel.blueprint, sim.catalog);
    const status = engineStatus(vessel, assembly);
    expect(status.burningEngines.length).toBe(1);
    const engine = status.burningEngines[0]!;
    const comM = engine.engine.part.bottomM + 3;
    const thrust = 400000;
    expect(gimbalTorqueNm(status.burningEngines, comM, 0)).toBeCloseTo(thrust * 3 * Math.sin((6 * Math.PI) / 180), 3);
    expect(gimbalTorqueNm([], comM, 0)).toBe(0);
    const plain = engineStatus(activeVessel(lit('engine-a'))!, assemble(rocket('engine-a'), sim.catalog));
    expect(gimbalTorqueNm(plain.burningEngines, comM, 0)).toBeCloseTo(thrust * 3 * Math.sin((3 * Math.PI) / 180), 3);
  });

  it('turns the rocket faster than the same rocket with a fixed engine when the player steers during the burn', () => {
    const turn = (engine: string) => {
      let world = lit(engine);
      world = tickWorld(world, [{ type: 'setSasMode', mode: 'off' } as never], sim).world;
      for (let i = 0; i < 90; i += 1) world = tickWorld(world, [{ type: 'setSteer', value: 1 } as never], sim).world;
      return Math.abs(activeVessel(world)!.angularRateRadS);
    };
    // Engine A's 3° beats a solid motor's none (the wheels alone); the Gimbal Engine's 6° is at least as good (both reach the turn-rate cap).
    expect(turn('engine-a')).toBeGreaterThan(turn('solid-motor'));
    expect(turn('engine-g')).toBeGreaterThanOrEqual(turn('engine-a'));
  });
});
