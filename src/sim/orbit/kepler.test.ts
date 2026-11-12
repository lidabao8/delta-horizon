import { describe, expect, it } from 'vitest';
import { vec, vlen, vlenSq } from '../math/vec2';
import { angularMomentum, relativeError, specificEnergy, stateDifference } from '../testing/orbits';
import { timeSincePeriapsis } from './anomaly';
import { elementsFromState } from './elements';
import {
  propagateKepler,
  propagateKeplerBracketed,
  stumpffC,
  stumpffS,
  type StateVector,
} from './kepler';

const MU = 4.0182e12; // Cradle
const R_LOW = 720_000; // 80 km above Cradle

const circularSpeed = Math.sqrt(MU / R_LOW);
const escapeSpeed = Math.sqrt((2 * MU) / R_LOW);

const closedOrbits: Record<string, StateVector> = {
  'an ellipse from its periapsis': { r: vec(R_LOW, 0), v: vec(0, 2800) },
  'a near-circular orbit': { r: vec(R_LOW, 0), v: vec(0, circularSpeed) },
  'a clockwise ellipse': { r: vec(R_LOW, 0), v: vec(0, -2800) },
  'a clockwise ellipse started off its axes': { r: vec(500_000, 600_000), v: vec(2100, -1500) },
  'a very eccentric ellipse': { r: vec(R_LOW, 0), v: vec(0, 0.999 * escapeSpeed) },
  'a Lumen transfer ellipse': { r: vec(0, -R_LOW), v: vec(3250, 0) },
};

const hyperbolicOrbits: Record<string, StateVector> = {
  'a hyperbola from its periapsis': { r: vec(R_LOW, 0), v: vec(0, 4000) },
  'a clockwise hyperbola, inbound': { r: vec(-9_000_000, 4_000_000), v: vec(2500, -1800) },
  'a barely hyperbolic orbit': { r: vec(R_LOW, 0), v: vec(0, 1.0001 * escapeSpeed) },
};

const periodOf = (state: StateVector): number => elementsFromState(state, MU).periodS;

/**
 * How much rounding error is magnified for an orbit. Near the periapsis of a
 * very eccentric orbit the state changes extremely fast, so the last bit of
 * the time shows up as a much larger change in position. Tolerances below are
 * multiplied by this.
 */
const slackFor = (state: StateVector): number => {
  const e = elementsFromState(state, MU).eccentricity;
  return e < 0.9 ? 1 : 1 / (1 - e) ** 2;
};

/**
 * Angular momentum is |r||v| times the sine of a possibly tiny angle, so far
 * out on an open orbit it cannot be recovered from a state more precisely
 * than this factor allows.
 */
const momentumConditioning = (state: StateVector): number =>
  (vlen(state.r) * vlen(state.v)) / Math.abs(angularMomentum(state));

describe('Stumpff functions', () => {
  it('match their closed forms', () => {
    expect(stumpffC(0)).toBe(0.5);
    expect(stumpffS(0)).toBeCloseTo(1 / 6, 16);
    expect(stumpffC(Math.PI ** 2)).toBeCloseTo(2 / Math.PI ** 2, 15);
    expect(stumpffS(Math.PI ** 2)).toBeCloseTo(1 / Math.PI ** 2, 15);
    expect(stumpffC(-1)).toBeCloseTo(Math.cosh(1) - 1, 15);
    expect(stumpffS(-1)).toBeCloseTo(Math.sinh(1) - 1, 15);
  });

  it('are continuous where the series hands over to the closed form', () => {
    for (const z of [0.01, -0.01]) {
      const below = z * (1 - 1e-12);
      const above = z * (1 + 1e-12);
      expect(relativeError(stumpffC(below), stumpffC(above))).toBeLessThan(1e-13);
      expect(relativeError(stumpffS(below), stumpffS(above))).toBeLessThan(1e-13);
    }
  });
});

describe('propagateKepler', () => {
  it('returns the very same state for a zero time step', () => {
    const state = closedOrbits['an ellipse from its periapsis']!;
    expect(propagateKepler(state, MU, 0)).toBe(state);
  });

  describe.each(Object.entries(closedOrbits))('%s', (_name, start) => {
    const period = periodOf(start);
    const energy = specificEnergy(start, MU);
    const momentum = angularMomentum(start);
    const semiMajorAxis = -MU / (2 * energy);
    const slack = slackFor(start);

    it('keeps energy and angular momentum over 1,000 orbits, propagated from the epoch', () => {
      let worstEnergy = 0;
      let worstMomentum = 0;
      for (let k = 1; k <= 2710; k += 1) {
        const state = propagateKepler(start, MU, k * 0.37 * period);
        worstEnergy = Math.max(worstEnergy, relativeError(specificEnergy(state, MU), energy));
        worstMomentum = Math.max(worstMomentum, relativeError(angularMomentum(state), momentum));
      }
      expect(worstEnergy).toBeLessThan(1e-12);
      expect(worstMomentum).toBeLessThan(1e-12);
    });

    it('keeps energy over 1,000 orbits propagated step by step', () => {
      let state = start;
      for (let step = 0; step < 16_000; step += 1) {
        state = propagateKepler(state, MU, period / 16);
      }
      // Energy is kinetic minus potential, each 2/(1 − e) times larger than
      // their difference at periapsis, so that is how far rounding is magnified.
      const eccentricity = elementsFromState(start, MU).eccentricity;
      expect(relativeError(specificEnergy(state, MU), energy)).toBeLessThan(1e-11 * (2 / (1 - eccentricity)));
      expect(relativeError(angularMomentum(state), momentum)).toBeLessThan(1e-11);
    });

    it('satisfies vis-viva at sampled points', () => {
      for (let k = 0; k <= 200; k += 1) {
        const state = propagateKepler(start, MU, (k / 200) * period);
        const expected = MU * (2 / vlen(state.r) - 1 / semiMajorAxis);
        expect(relativeError(vlenSq(state.v), expected)).toBeLessThan(1e-11);
      }
    });

    it('returns to the start after one period, and after a thousand', () => {
      const one = stateDifference(propagateKepler(start, MU, period), start);
      expect(one.positionM / vlen(start.r)).toBeLessThan(1e-13 * slack + 1e-11);
      expect(one.velocityMS / vlen(start.v)).toBeLessThan(1e-13 * slack + 1e-11);
      const thousand = stateDifference(propagateKepler(start, MU, 1000 * period), start);
      expect(thousand.positionM / vlen(start.r)).toBeLessThan(1e-10 * slack + 1e-8);
    });

    it('runs backwards: forward then back is where it started', () => {
      const there = propagateKepler(start, MU, 0.61 * period);
      const back = stateDifference(propagateKepler(there, MU, -0.61 * period), start);
      expect(back.positionM / vlen(start.r)).toBeLessThan(1e-13 * slack + 1e-11);
      expect(back.velocityMS / vlen(start.v)).toBeLessThan(1e-13 * slack + 1e-11);
    });

    it('agrees with the classical time-since-periapsis formula', () => {
      const dt = 0.23 * period;
      const before = elementsFromState(start, MU);
      const after = elementsFromState(propagateKepler(start, MU, dt), MU);
      if (before.eccentricity < 1e-6) return; // no periapsis to time from
      const time = (el: typeof before): number =>
        timeSincePeriapsis(el.semiLatusRectumM, el.eccentricity, MU, el.trueAnomalyRad);
      let elapsed = time(after) - time(before);
      if (elapsed < 0) elapsed += period;
      expect(relativeError(elapsed, dt)).toBeLessThan(1e-9);
    });

    it('gives the same answer from the bracketed fallback solver', () => {
      for (const fraction of [0.001, 0.2, 0.49, -0.3]) {
        const newton = propagateKepler(start, MU, fraction * period);
        const bracketed = propagateKeplerBracketed(start, MU, fraction * period);
        const difference = stateDifference(newton, bracketed);
        expect(difference.positionM / vlen(start.r)).toBeLessThan(1e-11);
        expect(difference.velocityMS / vlen(start.v)).toBeLessThan(1e-11);
      }
    });
  });

  describe.each(Object.entries(hyperbolicOrbits))('%s', (_name, start) => {
    const energy = specificEnergy(start, MU);
    const momentum = angularMomentum(start);
    const semiMajorAxis = -MU / (2 * energy);
    const times = [1, 60, 1000, 20_000, 500_000, 1e7, 1e9, -1, -3000, -400_000, -1e8];

    it('is hyperbolic', () => {
      expect(energy).toBeGreaterThan(0);
      expect(semiMajorAxis).toBeLessThan(0);
    });

    it('keeps energy and angular momentum, and satisfies vis-viva', () => {
      for (const dt of times) {
        const state = propagateKepler(start, MU, dt);
        expect(relativeError(angularMomentum(state), momentum)).toBeLessThan(
          1e-14 * momentumConditioning(state) + 1e-12,
        );
        const expected = MU * (2 / vlen(state.r) - 1 / semiMajorAxis);
        expect(relativeError(vlenSq(state.v), expected)).toBeLessThan(1e-11);
      }
    });

    it('runs backwards: forward then back is where it started', () => {
      for (const dt of [50, 5000, 300_000]) {
        const there = propagateKepler(start, MU, dt);
        const back = stateDifference(propagateKepler(there, MU, -dt), start);
        expect(back.positionM / vlen(start.r)).toBeLessThan(1e-10);
        expect(back.velocityMS / vlen(start.v)).toBeLessThan(1e-10);
      }
    });

    it('agrees with the classical time-since-periapsis formula', () => {
      const before = elementsFromState(start, MU);
      const time = (el: typeof before): number =>
        timeSincePeriapsis(el.semiLatusRectumM, el.eccentricity, MU, el.trueAnomalyRad);
      for (const dt of [100, 4000, 90_000]) {
        const after = elementsFromState(propagateKepler(start, MU, dt), MU);
        expect(relativeError(time(after) - time(before), dt)).toBeLessThan(1e-7);
      }
    });

    it('gives the same answer from the bracketed fallback solver', () => {
      for (const dt of [1, 700, 60_000, 1e7, -2500]) {
        const newton = propagateKepler(start, MU, dt);
        const bracketed = propagateKeplerBracketed(start, MU, dt);
        const difference = stateDifference(newton, bracketed);
        expect(difference.positionM / vlen(newton.r)).toBeLessThan(1e-10);
      }
    });
  });

  it('handles an exactly parabolic orbit', () => {
    const start: StateVector = { r: vec(R_LOW, 0), v: vec(0, escapeSpeed) };
    const momentum = angularMomentum(start);
    for (const dt of [10, 1000, 100_000, -5000]) {
      const state = propagateKepler(start, MU, dt);
      // On a parabola the speed is always the local escape speed.
      expect(relativeError(vlenSq(state.v), (2 * MU) / vlen(state.r))).toBeLessThan(1e-9);
      expect(relativeError(angularMomentum(state), momentum)).toBeLessThan(1e-11);
    }
  });

  it('moves a circular orbit through the right angle', () => {
    const start = closedOrbits['a near-circular orbit']!;
    const quarter = propagateKepler(start, MU, periodOf(start) / 4);
    expect(quarter.r.x / R_LOW).toBeCloseTo(0, 10);
    expect(quarter.r.y / R_LOW).toBeCloseTo(1, 10);
    expect(quarter.v.x / circularSpeed).toBeCloseTo(-1, 10);
  });
});
