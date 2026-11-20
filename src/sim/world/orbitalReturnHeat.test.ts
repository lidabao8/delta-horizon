import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { flightReadouts } from './readouts';
import { spawnInFlight } from './spawn';
import { emptyWorld } from './state';
import { stepPhysics } from './step';

/**
 * Milestone 10 balance guard (found by the advisor's review): an ordinary return from low orbit must not burn a capsule
 * in any attitude, even at the Hardcore heat multiplier, going the normal way round (with Cradle's rotation, direction -1).
 * Against the rotation the air meets the capsule about 190 m/s faster, nearly as fast as a Lumen return, so those returns run
 * hot and can burn an unshielded capsule: a known limit, listed in docs/handoff.md. Only the faster Lumen return needs
 * a shield (`progression.test.ts`).
 */
const sim = testSim();
const cradle = sim.bodies.bodies[sim.bodies.homeId]!;
const designs = {
  'parachute and capsule': blueprintFromStack('A', [{ id: 'chute', partId: 'parachute' }, { id: 'capsule', partId: 'capsule' }]),
  'with an empty tank and engine': blueprintFromStack('B', [
    { id: 'chute', partId: 'parachute' },
    { id: 'capsule', partId: 'capsule' },
    { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
    { id: 'engine', partId: 'engine-a' },
  ]),
};

/** Enters the air at 69 km on an orbit with the given high and low points; returns the peak heat fraction and whether it was lost. */
function reenter(design: keyof typeof designs, apoM: number, periM: number, direction: 1 | -1, tailFirst: boolean) {
  const radius = cradle.radiusM;
  const apoR = radius + apoM;
  const periR = radius + periM;
  const a = (apoR + periR) / 2;
  const e = (apoR - periR) / (apoR + periR);
  const r0 = radius + 69_000;
  const v0 = Math.sqrt(cradle.mu * (2 / r0 - 1 / a));
  const vt = Math.sqrt(cradle.mu * a * (1 - e * e)) / r0;
  const state = { r: { x: 0, y: r0 }, v: { x: -direction * vt, y: -Math.sqrt(v0 * v0 - vt * vt) } };
  const hold = Math.atan2(state.v.y, state.v.x) + (tailFirst ? Math.PI : 0);
  let world = spawnInFlight(emptyWorld(), designs[design], 'cradle', state, hold, sim).world;
  world = {
    ...world,
    rules: { ...world.rules, heatMultiplier: 1.25 },
    vessels: world.vessels.map((vessel) => ({
      ...vessel,
      sasMode: 'hold' as const,
      sasHoldAngleRad: hold,
      propellant: Object.fromEntries(Object.keys(vessel.propellant).map((id) => [id, 0])),
      velocityReference: 'surface' as const,
    })),
  };
  let peak = 0;
  for (let i = 0; i < 60 * 1500; i += 1) {
    const step = stepPhysics(world, sim);
    world = step.world;
    if (step.events.some((event) => event.type === 'destroyed')) return { peak, lost: true };
    const vessel = world.vessels[0];
    if (!vessel || vessel.motion.kind !== 'physics') break;
    peak = Math.max(peak, flightReadouts(vessel, world.timeS, sim).heatFraction);
    if (Math.hypot(vessel.motion.r.x, vessel.motion.r.y) - radius < 3000) break;
  }
  return { peak, lost: false };
}

describe('returns from low orbit', () => {
  const cases = Object.keys(designs).flatMap((design) =>
    [[100e3, 30e3], [356e3, 30e3], [100e3, 0]].flatMap(([apo, pe]) =>
      [-1].flatMap((direction) => [false, true].map((tailFirst) => [design, apo!, pe!, direction as 1 | -1, tailFirst] as const)),
    ),
  );
  it.each(cases)('%s from %d × %d m, direction %d (with the rotation), tail first %s: survives with room to spare at heat 1.25', (design, apo, pe, direction, tailFirst) => {
    const result = reenter(design as keyof typeof designs, apo, pe, direction, tailFirst);
    expect(result.lost).toBe(false);
    expect(result.peak).toBeLessThan(0.6);
  }, 60_000);
});
