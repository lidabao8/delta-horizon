import { describe, expect, it } from 'vitest';
import {
  addVelocities,
  clockLagRate,
  flipBurnTimes,
  fromProper,
  gammaOf,
  hyperbolicLeg,
  massRatioFor,
  rapidityGain,
  rapidityOf,
  speedOfRapidity,
  toProper,
} from './relativity';
import { SPEED_OF_LIGHT_MS } from './units';

const C = SPEED_OF_LIGHT_MS;
const G = 9.80665;
const YEAR_S = 365.25 * 86_400;
/** Cinder's distance from Halcyon (Milestone N, 1/10 of Proxima's). */
const CINDER_M = 4e15;

describe('relativity math (Milestone R)', () => {
  it('γ and the clock lag rate at a range of speeds', () => {
    expect(gammaOf(0)).toBe(1);
    expect(clockLagRate(0)).toBe(0);
    for (const beta of [1e-6, 0.01, 0.5, 0.999999]) {
      const gamma = 1 / Math.sqrt(1 - beta * beta);
      expect(gammaOf(beta * C)).toBeCloseTo(gamma, 6);
      // 1 − 1/γ, with full relative precision even at low speed.
      const lag = 1 - Math.sqrt(1 - beta * beta);
      const series = (beta * beta) / 2 + (beta ** 4) / 8;
      expect(clockLagRate(beta * C) / (beta < 1e-3 ? series : lag)).toBeCloseTo(1, 9);
    }
    expect(gammaOf(C)).toBe(Infinity);
  });

  it('turns velocity into proper velocity and back', () => {
    for (const [vx, vy] of [[0, 0], [1000, -2000], [0.3 * C, 0.4 * C], [-0.999 * C, 0]] as const) {
      const { ux, uy } = toProper(vx, vy);
      const back = fromProper(ux, uy);
      expect(back.vx).toBeCloseTo(vx, 3);
      expect(back.vy).toBeCloseTo(vy, 3);
    }
    // A huge proper velocity is still a speed below c.
    const fast = fromProper(1e15, 0);
    expect(fast.vx).toBeLessThan(C);
    expect(speedOfRapidity(rapidityOf(0.6 * C)) / C).toBeCloseTo(0.6, 12);
  });

  it('adds velocities without ever reaching c', () => {
    const sum = addVelocities({ x: 0.9 * C, y: 0 }, { x: 0.9 * C, y: 0 });
    expect(sum.x / C).toBeCloseTo(1.8 / 1.81, 12);
    const across = addVelocities({ x: 0.9999 * C, y: 0 }, { x: 30_000, y: 0.5 * C });
    expect(Math.hypot(across.x, across.y)).toBeLessThan(C);
    // Slow speeds add as they always did, to within v·w/c².
    const slow = addVelocities({ x: 30_000, y: 0 }, { x: 7_000, y: 2_000 });
    expect(slow.x).toBeCloseTo(37_000, 3);
    expect(slow.y).toBeCloseTo(2_000, 3);
  });

  it('the relativistic rocket equation and its inverse', () => {
    const exhaust = 0.6 * C;
    expect(rapidityGain(exhaust, massRatioFor(exhaust, 1.3))).toBeCloseTo(1.3, 12);
    // The umbrella plan's table: the 1 g Cinder trip at 0.6c exhaust needs a mass ratio of about 8.7 (speed up and slow down).
    const trip = flipBurnTimes(CINDER_M, G, null);
    expect(massRatioFor(exhaust, 2 * trip.topRapidity)).toBeCloseTo(8.5, 0);
  });

  it('hyperbolic motion: distance, ship time and home time', () => {
    const leg = hyperbolicLeg(G, 1);
    expect(leg.shipS).toBeCloseTo(C / G, 6);
    expect(leg.homeS).toBeCloseTo((C / G) * Math.sinh(1), 6);
    expect(leg.distanceM).toBeCloseTo(((C * C) / G) * (Math.cosh(1) - 1), -3);
  });

  it('matches the umbrella plan for the trips to Cinder (section 1)', () => {
    const fast = flipBurnTimes(CINDER_M, G, null);
    expect(fast.topSpeedMS / C).toBeCloseTo(0.57, 2);
    expect(fast.shipS / YEAR_S).toBeCloseTo(1.26, 2);
    expect(fast.homeS / YEAR_S).toBeCloseTo(1.35, 2);
    const gentle = flipBurnTimes(CINDER_M, 0.3 * G, null);
    expect(gentle.topSpeedMS / C).toBeCloseTo(0.35, 2);
    expect(gentle.homeS / YEAR_S).toBeCloseTo(2.4, 1);
    expect(gentle.shipS / YEAR_S).toBeCloseTo(2.3, 1);
  });

  it('a cruise speed adds a coast between the burns', () => {
    const trip = flipBurnTimes(CINDER_M, G, 0.3 * C);
    expect(trip.topSpeedMS / C).toBeCloseTo(0.3, 12);
    expect(trip.coastHomeS).toBeGreaterThan(0);
    expect(trip.coastShipS).toBeCloseTo(trip.coastHomeS / trip.topGamma, 3);
    expect(trip.homeS).toBeGreaterThan(flipBurnTimes(CINDER_M, G, null).homeS);
  });
});

describe('the γ limit', () => {
  it('holds a proper velocity to γ ≤ MAX_GAMMA, so v stays below c and γ finite', async () => {
    const { MAX_GAMMA, capProper, fromProper, gammaOf, toProper } = await import('./relativity');
    const c = 299_792_458;
    const { ux, uy } = capProper(3e30, 4e30);
    const { vx, vy } = fromProper(ux, uy);
    expect(Math.hypot(vx, vy)).toBeLessThan(c);
    expect(gammaOf(Math.hypot(vx, vy)) / MAX_GAMMA).toBeCloseTo(1, 3);
    expect(vy / vx).toBeCloseTo(4 / 3, 12);
    expect(capProper(1e8, 2e8)).toEqual({ ux: 1e8, uy: 2e8 });
    expect(Number.isFinite(toProper(c, 0).ux)).toBe(true);
  });
});
