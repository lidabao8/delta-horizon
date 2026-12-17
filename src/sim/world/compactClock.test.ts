import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { compactLagRate, schwarzschildRadiusM, speedOfProperMS } from '../math/gravDilation';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { propagateKepler, type StateVector } from '../orbit/kepler';
import { capsuleOnly, testSim } from '../testing/sim';
import { compactArcLagS } from './compactClock';
import { vesselKinematics } from './kinematics';
import { toRails } from './rails';
import { flightReadouts } from './readouts';
import { railsLagGainS } from './shipClock';
import { changeBody } from './soi';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld } from './state';
import { stepPhysics } from './step';

/** Milestone T steps T3 and T4: clocks near Lantern and the Maw, and plain Newtonian motion inside their spheres. */
const sim = testSim();
const C = SPEED_OF_LIGHT_MS;
const maw = getBody(sim.bodies, 'maw');
const lantern = getBody(sim.bodies, 'lantern');
const rsMaw = schwarzschildRadiusM(maw.mu);
const rsLantern = schwarzschildRadiusM(lantern.mu);

/** The lag over `dtS` by brute force: the state at many even times and the trapezoid rule. */
function fineLagS(state: StateVector, mu: number, rs: number, dtS: number, steps = 200_000): number {
  let sum = 0;
  let prev = compactLagRate(Math.hypot(state.r.x, state.r.y), Math.hypot(state.v.x, state.v.y), rs);
  let at = state;
  const h = dtS / steps;
  for (let i = 1; i <= steps; i += 1) {
    at = propagateKepler(at, mu, h);
    const rate = compactLagRate(Math.hypot(at.r.x, at.r.y), Math.hypot(at.v.x, at.v.y), rs);
    sum += ((prev + rate) / 2) * h;
    prev = rate;
  }
  return sum;
}

const circular = (mu: number, radiusM: number): StateVector => ({ r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(mu / radiusM) } });

describe('gravitational time dilation (T3)', () => {
  it('matches the closed form √(1 − r_s/r)/γ', () => {
    expect(compactLagRate(10 * rsMaw, 0, rsMaw)).toBeCloseTo(1 - Math.sqrt(0.9), 14);
    expect(1 - compactLagRate(1.0001 * rsMaw, 0, rsMaw)).toBeCloseTo(Math.sqrt(1 - 1 / 1.0001), 12);
    // At a proper speed of c, γ = √2.
    expect(1 - compactLagRate(3 * rsMaw, C, rsMaw)).toBeCloseTo(Math.sqrt(2 / 3) / Math.SQRT2, 14);
    // At and inside the horizon the clock stops.
    expect(compactLagRate(rsMaw, 0, rsMaw)).toBe(1);
    expect(compactLagRate(0.5 * rsMaw, 0, rsMaw)).toBe(1);
  });

  it('keeps its precision far out (weak field: r_s/2r)', () => {
    const r = 1e6 * rsLantern;
    expect(compactLagRate(r, 0, rsLantern) / (rsLantern / (2 * r))).toBeCloseTo(1, 6);
    expect(compactLagRate(r, 3000, rsLantern) / (rsLantern / (2 * r) + (3000 / C) ** 2 / 2)).toBeCloseTo(1, 6);
  });

  it('the Maw table: 1.1 r_s runs at a quarter speed, 1.01 r_s at about 0.081 of home time (at rest)', () => {
    expect(1 - compactLagRate(1.1 * rsMaw, 0, rsMaw)).toBeCloseTo(0.3015, 3);
    expect(1 - compactLagRate(1.01 * rsMaw, 0, rsMaw)).toBeCloseTo(0.0995, 3);
  });

  it('Lantern: at its 10 km radius gravity alone costs about 178 s a day, and an orbit there about 268 s (the plan’s table)', () => {
    expect(compactLagRate(lantern.radiusM, 0, rsLantern) * 86_400).toBeCloseTo(178.8, 0);
    const orbitSpeed = Math.sqrt(lantern.mu / lantern.radiusM);
    expect(compactLagRate(lantern.radiusM, orbitSpeed, rsLantern) * 86_400).toBeCloseTo(268, -1);
  });
});

describe('the rails catch-up along the arc (T3)', () => {
  it('a circular orbit gains exactly rate × time', () => {
    const state = circular(maw.mu, 3 * rsMaw);
    const rate = compactLagRate(3 * rsMaw, Math.sqrt(maw.mu / (3 * rsMaw)), rsMaw);
    expect(compactArcLagS(state, maw.mu, rsMaw, 12_345)).toBeCloseTo(rate * 12_345, 6);
  });

  it('an eccentric Maw orbit (1.5 to 20 r_s) matches a fine integral over part of a turn and over many turns', () => {
    const rp = 1.5 * rsMaw;
    const ra = 20 * rsMaw;
    const a = (rp + ra) / 2;
    const vp = Math.sqrt(maw.mu * (2 / rp - 1 / a));
    const start = propagateKepler({ r: { x: rp, y: 0 }, v: { x: 0, y: vp } }, maw.mu, -500);
    const period = 2 * Math.PI * Math.sqrt(a ** 3 / maw.mu);
    for (const dtS of [700, period * 0.6, period * 3.37]) {
      const fine = fineLagS(start, maw.mu, rsMaw, dtS, 400_000);
      expect(compactArcLagS(start, maw.mu, rsMaw, dtS) / fine).toBeCloseTo(1, 5);
    }
  });

  it('a hyperbolic flyby of the Maw matches a fine integral', () => {
    const rp = 2 * rsMaw;
    const vp = 1.3 * Math.sqrt((2 * maw.mu) / rp);
    const start = propagateKepler({ r: { x: rp, y: 0 }, v: { x: 0, y: vp } }, maw.mu, -2_000);
    const fine = fineLagS(start, maw.mu, rsMaw, 4_000, 400_000);
    expect(compactArcLagS(start, maw.mu, rsMaw, 4_000) / fine).toBeCloseTo(1, 5);
  });

  it('a low Lantern orbit matches a fine integral', () => {
    const state = propagateKepler({ r: { x: lantern.radiusM + 50_000, y: 0 }, v: { x: 0, y: 1.2 * Math.sqrt(lantern.mu / (lantern.radiusM + 50_000)) } }, lantern.mu, 0);
    const fine = fineLagS(state, lantern.mu, rsLantern, 30, 100_000);
    expect(compactArcLagS(state, lantern.mu, rsLantern, 30) / fine).toBeCloseTo(1, 6);
  });

  it('a vessel on rails round the Maw gains lag; one round Cradle gains none', () => {
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'maw', circular(maw.mu, 5 * rsMaw), 0, sim).world;
    const vessel = toRails(activeVessel(world)!, 0);
    expect(railsLagGainS(vessel, 0, 1000, sim)).toBeGreaterThan(100);
    const cradle = getBody(sim.bodies, 'cradle');
    const home = toRails(activeVessel(spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', circular(cradle.mu, cradle.radiusM + 100_000), 0, sim).world)!, 0);
    expect(railsLagGainS(home, 0, 1e7, sim)).toBe(0);
  });
});

describe('motion near compact bodies (T4)', () => {
  it('on a 1.01 r_s orbit of the Maw, a minute of physics follows the conic and its clock matches the rails catch-up', () => {
    const state = circular(maw.mu, 1.01 * rsMaw);
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'maw', state, 0, sim).world;
    const startVessel = activeVessel(world)!;
    for (let i = 0; i < 3600; i += 1) world = stepPhysics(world, sim).world;
    const flown = activeVessel(world)!;
    const kepler = propagateKepler(state, maw.mu, world.timeS);
    const at = vesselKinematics(flown, world.timeS, sim);
    expect(Math.hypot(at.r.x - kepler.r.x, at.r.y - kepler.r.y) / (1.01 * rsMaw)).toBeLessThan(1e-9);
    const railsLag = railsLagGainS(toRails(startVessel, 0), 0, world.timeS, sim);
    expect((flown.clockLagS ?? 0) / railsLag).toBeCloseTo(1, 9);
    // State speed is 0.70 c as proper velocity: the speed shown stays below c.
    const shown = flightReadouts(flown, world.timeS, sim).orbitalSpeedMS;
    expect(shown).toBeCloseTo(speedOfProperMS(Math.hypot(state.v.x, state.v.y)), 0);
    expect(shown).toBeLessThan(C);
  });

  it('a proper velocity of 3 c reads as 0.95 c', () => {
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'maw', { r: { x: 1e14, y: 0 }, v: { x: 0, y: 3 * C } }, 0, sim).world;
    const shown = flightReadouts(activeVessel(world)!, 0, sim).orbitalSpeedMS;
    expect(shown / C).toBeCloseTo(3 / Math.sqrt(10), 9);
  });

  it('crossing into and out of the Maw’s sphere keeps the speed shown (no jump)', () => {
    const neighborhood = maw.parentId!;
    const edge = maw.soiRadiusM * 0.999_999;
    const mawAt = getBody(sim.bodies, 'maw');
    // Outside, moving at 0.5 c straight at the Maw, just inside its sphere's edge.
    const inside = spawnInFlight(emptyWorld(), capsuleOnly(), 'maw', { r: { x: edge, y: 0 }, v: { x: 0, y: 0 } }, 0, sim).world;
    const vesselIn = activeVessel(inside)!;
    const out = changeBody(vesselIn, neighborhood, 0, sim);
    const moving = { ...out, motion: { kind: 'physics' as const, r: (out.motion as { r: { x: number; y: number } }).r, v: { x: -0.5 * C, y: 0 } } };
    const entered = changeBody(moving, mawAt.id, 0, sim);
    expect(flightReadouts(entered, 0, sim).orbitalSpeedMS / C).toBeCloseTo(0.5, 12);
    const back = changeBody(entered, neighborhood, 0, sim);
    expect(flightReadouts(back, 0, sim).orbitalSpeedMS / C).toBeCloseTo(0.5, 12);
  });
});
