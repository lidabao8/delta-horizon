import { describe, expect, it } from 'vitest';
import { FIXED_DT_S } from '../constants';
import { gammaOf } from '../math/relativity';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { capsuleOnly, testSimWithoutMedium } from '../testing/sim';
import { serializeSave } from '../save/game';
import { toRails } from './rails';
import { shipTimeS } from './shipClock';
import { spawnInFlight } from './spawn';
import { emptyWorld, type WorldState } from './state';
import { crewGamma, tickWorld, warpLevels } from './warp';

/** Milestone R step R4: warp follows the crew's clock above 1% of c. */
// Milestone I: these flights measure time and propellant only; the medium (dust on an unshielded front) is left out.
const sim = testSimWithoutMedium();
const tuning = sim.catalog.tuning;
const C = SPEED_OF_LIGHT_MS;
const TOP = warpLevels(tuning).length - 1;
const DEEP = { x: 1.5e15, y: 4e15 };

const coasting = (speedMS: number, warpIndex: number, rails: boolean): WorldState => {
  const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'neighborhood', { r: DEEP, v: { x: speedMS, y: 0 } }, 0, sim).world;
  return { ...world, warpIndex, vessels: rails ? world.vessels.map((vessel) => toRails(vessel, world.timeS)) : world.vessels };
};

const run = (world: WorldState, ticks: number): WorldState => {
  let current = world;
  for (let tick = 0; tick < ticks; tick += 1) current = tickWorld(current, [], sim).world;
  return current;
};

describe('warp in ship time', () => {
  it('at 10⁸× and 0.6c, a tick moves the ship clock by 10⁸/60 s and home time by γ times that', () => {
    const end = run(coasting(0.6 * C, TOP, true), 100);
    const factor = warpLevels(tuning)[TOP]!;
    const ship = shipTimeS(end.vessels[0]!, end.timeS);
    expect(ship / (100 * factor * FIXED_DT_S)).toBeCloseTo(1, 12);
    expect(end.timeS / ship).toBeCloseTo(gammaOf(0.6 * C), 12);
  });

  it('at 1× and γ = 2 a tick takes two fixed steps; at γ = 1.5 two ticks take three', () => {
    const two = run(coasting((Math.sqrt(3) / 2) * C, 0, false), 1);
    expect(crewGamma(coasting((Math.sqrt(3) / 2) * C, 0, false), sim)).toBeCloseTo(2, 9);
    expect(two.timeS).toBeCloseTo(2 * FIXED_DT_S, 12);
    const speed = Math.sqrt(1 - 1 / 1.5 ** 2) * C;
    const once = run(coasting(speed, 0, false), 1);
    expect(once.timeS).toBeCloseTo(FIXED_DT_S, 12);
    expect(once.crewStepCarry).toBeCloseTo(0.5, 9);
    const twice = run(once, 1);
    expect(twice.timeS).toBeCloseTo(3 * FIXED_DT_S, 12);
    // The carry is never saved.
    expect(JSON.stringify(serializeSave({ world: once, revertToLaunch: null, revertToBuilder: null }, sim.catalog))).not.toContain('crewStepCarry');
  });

  it('below the threshold the spans and step counts are today’s', () => {
    expect(crewGamma(coasting(0.0099 * C, 0, false), sim)).toBeNull();
    expect(run(coasting(0.0099 * C, 0, false), 3).timeS).toBe(3 * FIXED_DT_S);
    const levels = warpLevels(tuning);
    for (const index of [3, 6, TOP]) {
      const end = run(coasting(0.0099 * C, index, index > 5), 1);
      expect(end.timeS).toBe(index > 5 ? levels[index]! * FIXED_DT_S : levels[index]! * FIXED_DT_S);
      expect('crewStepCarry' in end).toBe(false);
    }
  });
});
