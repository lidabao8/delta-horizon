import { describe, expect, it } from 'vitest';
import { FIXED_DT_S } from '../sim/constants';
import { getBody } from '../sim/bodies/system';
import { orbiter } from '../sim/testing/designs';
import { testSim } from '../sim/testing/sim';
import type { Command } from '../sim/world/commands';
import { flightReadouts } from '../sim/world/readouts';
import { findScenario } from '../sim/world/scenarios';
import { activeVessel, type WorldState } from '../sim/world/state';
import { tickWorld } from '../sim/world/warp';
import { Accelerometer, properAccelerationMS2, restingAccelerationMS2 } from './accelerometer';

const sim = testSim();

/** Flies `steps` fixed steps, sampling the meter after each, as the flight scene does. */
function fly(world: WorldState, steps: number, meter: Accelerometer, commands: Command[] = []): WorldState {
  let current = world;
  for (let i = 0; i < steps; i += 1) {
    current = tickWorld(current, i === 0 ? commands : [], sim).world;
    const vessel = activeVessel(current)!;
    meter.sample(current, sim, flightReadouts(vessel, current.timeS, sim), FIXED_DT_S);
  }
  return current;
}

describe('the g-force meter', () => {
  it('reads nothing but the push: zero when the change of velocity is gravity alone', () => {
    const mu = 3.5e12;
    const r = { x: 700_000, y: 0 };
    const g = mu / 700_000 ** 2;
    expect(properAccelerationMS2(mu, { timeS: 0, r, u: { x: 0, y: 0 } }, { timeS: 0.1, r, u: { x: -g * 0.1, y: 0 } })).toBeCloseTo(0, 6);
    // The same fall plus 20 m/s² of thrust along +y reads 20.
    expect(properAccelerationMS2(mu, { timeS: 0, r, u: { x: 0, y: 0 } }, { timeS: 0.1, r, u: { x: -g * 0.1, y: 2 } })).toBeCloseTo(20, 6);
  });

  it('reads gravity less the spin on the ground', () => {
    expect(restingAccelerationMS2(4e14, 6.4e6, 0)).toBeCloseTo(4e14 / 6.4e6 ** 2, 6);
    expect(restingAccelerationMS2(4e14, 6.4e6, 7e-5)).toBeLessThan(4e14 / 6.4e6 ** 2);
  });

  it('reads about 1 g standing on the pad at home', () => {
    const meter = new Accelerometer();
    fly(findScenario('pad').build(sim, orbiter), 60, meter);
    const home = getBody(sim.bodies, sim.bodies.homeId);
    const expected = restingAccelerationMS2(home.mu, home.radiusM, home.rotationRateRadS);
    expect(meter.readingMS2).not.toBeNull();
    expect(meter.readingMS2!).toBeGreaterThan(expected * 0.95);
    expect(meter.readingMS2!).toBeLessThan(expected * 1.05);
  });

  it('reads about 0 g coasting in orbit, and the engines’ push in a burn', () => {
    const meter = new Accelerometer();
    let world = fly(findScenario('low-orbit').build(sim, orbiter), 60, meter);
    expect(Math.abs(meter.readingMS2!)).toBeLessThan(0.01);
    world = fly(world, 1, meter, [{ type: 'setThrottle', value: 1 }]);
    if (!flightReadouts(activeVessel(world)!, world.timeS, sim).thrusting) world = fly(world, 1, meter, [{ type: 'stage' }]);
    world = fly(world, 120, meter);
    const readouts = flightReadouts(activeVessel(world)!, world.timeS, sim);
    expect(readouts.thrusting).toBe(true);
    const push = readouts.thrustN / readouts.massKg;
    expect(meter.readingMS2!).toBeGreaterThan(push * 0.97);
    expect(meter.readingMS2!).toBeLessThan(push * 1.03);
  });

  it('resets to nothing with no vessel', () => {
    const meter = new Accelerometer();
    fly(findScenario('pad').build(sim, orbiter), 5, meter);
    meter.reset();
    expect(meter.readingMS2).toBeNull();
  });
});
