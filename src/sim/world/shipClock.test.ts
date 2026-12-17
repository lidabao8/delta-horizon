import { describe, expect, it } from 'vitest';
import { bodyStateAt, getBody } from '../bodies/system';
import { FIXED_DT_S } from '../constants';
import { gammaOf } from '../math/relativity';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { starterRocket } from '../testing/catalog';
import { capsuleOnly, testSimWithoutMedium } from '../testing/sim';
import { toRails } from './rails';
import { inheritClock, shipTimeS } from './shipClock';
import { changeBody } from './soi';
import { spawnInFlight } from './spawn';
import { emptyWorld, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

/** Milestone R step R3: the ship clock on every vessel, flown or not. */
// Milestone I: these flights measure time and propellant only; the medium (dust on an unshielded front) is left out.
const sim = testSimWithoutMedium();
const tuning = sim.catalog.tuning;
const C = SPEED_OF_LIGHT_MS;
const TOP = warpLevels(tuning).length - 1;
/** Far from both stars on the line between them, where nothing is near for a long way. */
const DEEP = { x: 1.5e15, y: 4e15 };

function coasting(speedMS: number, blueprint = capsuleOnly()): WorldState {
  return spawnInFlight(emptyWorld(), blueprint, 'neighborhood', { r: DEEP, v: { x: speedMS, y: 0 } }, 0, sim).world;
}

const run = (world: WorldState, ticks: number): WorldState => {
  let current = world;
  for (let tick = 0; tick < ticks; tick += 1) current = tickWorld(current, [], sim).world;
  return current;
};

describe('the ship clock', () => {
  it('falls behind by (1 − 1/γ)·t on a vessel coasting at half of c in physics', () => {
    const end = run(coasting(0.5 * C), 120);
    const homeS = end.timeS;
    // Warp follows the crew (R4): 120 ticks at 1× are 120 steps of ship time, γ times as many of home time.
    expect(homeS).toBeGreaterThan(120 * FIXED_DT_S);
    const lag = end.vessels[0]!.clockLagS!;
    expect(lag / homeS).toBeCloseTo(1 - 1 / gammaOf(0.5 * C), 12);
    expect(shipTimeS(end.vessels[0]!, end.timeS)).toBeCloseTo(homeS / gammaOf(0.5 * C), 12);
  });

  it('falls behind by exactly (1 − 1/γ)·t on a vessel coasting at half of c on rails at 10⁸×', () => {
    const start = coasting(0.5 * C);
    const world = { ...start, warpIndex: TOP, vessels: start.vessels.map((vessel) => toRails(vessel, start.timeS)) };
    const end = run(world, 100);
    expect(end.warpIndex).toBe(TOP);
    expect(end.timeS).toBeGreaterThan(1e8);
    expect(end.vessels[0]!.clockLagS! / end.timeS).toBeCloseTo(1 - 1 / gammaOf(0.5 * C), 12);
  });

  it('keeps the clock of a vessel that is not flown', () => {
    const one = coasting(0.5 * C).vessels[0]!;
    const twoWorld = spawnInFlight(coasting(0.6 * C), capsuleOnly(), 'neighborhood', { r: { x: DEEP.x, y: DEEP.y + 1e9 }, v: { x: 0.6 * C, y: 0 } }, 0, sim).world;
    const world = { ...twoWorld, vessels: [...twoWorld.vessels.slice(0, 1), toRails({ ...twoWorld.vessels[1]!, id: 'other' }, 0)], activeVesselId: twoWorld.vessels[0]!.id };
    const end = run(world, 60);
    const other = end.vessels.find((vessel) => vessel.id === 'other')!;
    expect(other.clockLagS! / end.timeS).toBeCloseTo(1 - 1 / gammaOf(0.6 * C), 12);
    expect(one.clockLagS).toBeUndefined();
  });

  it('never falls behind below 1% of c, in physics or on rails, at any warp', () => {
    for (const index of [0, 3, 6, TOP]) {
      const start = coasting(0.0099 * C);
      const world = index > 5 ? { ...start, warpIndex: index, vessels: start.vessels.map((vessel) => toRails(vessel, start.timeS)) } : { ...start, warpIndex: index };
      const end = run(world, 30);
      expect(end.timeS).toBeGreaterThan(0);
      expect('clockLagS' in end.vessels[0]!).toBe(false);
    }
  });

  it('is carried by every piece of a split, and by a vessel made from another', () => {
    const start = coasting(0.5 * C, starterRocket());
    const behind = { ...start, vessels: start.vessels.map((vessel) => ({ ...vessel, clockLagS: 1234.5 })) };
    let world: WorldState = behind;
    for (let press = 0; press < 6 && world.vessels.length === 1; press += 1) world = tickWorld(world, [{ type: 'stage' }], sim).world;
    expect(world.vessels.length).toBeGreaterThan(1);
    const lags = world.vessels.map((vessel) => vessel.clockLagS!);
    for (const lag of lags) {
      expect(lag).toBeGreaterThan(1234.5);
      expect(lag).toBeCloseTo(lags[0]!, 9);
    }
    // The rule itself, both ways.
    const vessel = start.vessels[0]!;
    expect(inheritClock({ clockLagS: 7 }, vessel).clockLagS).toBe(7);
    expect('clockLagS' in inheritClock({}, { ...vessel, clockLagS: 7 })).toBe(false);
    expect(inheritClock({}, vessel)).toBe(vessel);
  });
});

describe('a change of sphere above the threshold', () => {
  it('adds velocities as in special relativity, so a vessel at 0.9999c passing a moving planet stays below c', () => {
    const cradle = getBody(sim.bodies, 'cradle');
    const timeS = 1e6;
    const planet = bodyStateAt(cradle, timeS);
    const speed = Math.hypot(planet.v.x, planet.v.y);
    // Head-on into Cradle's sphere, against its motion, so the Newtonian sum would pass c.
    const ux = -planet.v.x / speed;
    const uy = -planet.v.y / speed;
    const r = { x: planet.r.x - ux * cradle.soiRadiusM * 0.99, y: planet.r.y - uy * cradle.soiRadiusM * 0.99 };
    const v = { x: ux * 0.9999 * C, y: uy * 0.9999 * C };
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'halcyon', { r, v }, 0, sim).world;
    const entered = changeBody(world.vessels[0]!, 'cradle', timeS, sim);
    if (entered.motion.kind !== 'physics') throw new Error('expected physics');
    const inside = Math.hypot(entered.motion.v.x, entered.motion.v.y);
    expect(inside).toBeLessThan(C);
    expect(inside).toBeGreaterThan(0.9999 * C);
    // And back out: the sum undoes itself.
    const left = changeBody(entered, 'halcyon', timeS, sim);
    if (left.motion.kind !== 'physics') throw new Error('expected physics');
    expect(left.motion.v.x).toBeCloseTo(v.x, 0);
    expect(left.motion.v.y).toBeCloseTo(v.y, 0);
  });

  it('is today’s sum below the threshold', () => {
    const cradle = getBody(sim.bodies, 'cradle');
    const timeS = 1e6;
    const planet = bodyStateAt(cradle, timeS);
    const r = { x: planet.r.x + cradle.soiRadiusM * 0.99, y: planet.r.y };
    const v = { x: -1000, y: 2000 };
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'halcyon', { r, v }, 0, sim).world;
    const entered = changeBody(world.vessels[0]!, 'cradle', timeS, sim);
    if (entered.motion.kind !== 'physics') throw new Error('expected physics');
    expect(entered.motion.v.x).toBe(v.x - planet.v.x);
    expect(entered.motion.v.y).toBe(v.y - planet.v.y);
  });
});
