import { describe, expect, it } from 'vitest';
import { vec, vlen, vrot } from '../math/vec2';
import { relativeError, stateDifference } from '../testing/orbits';
import { asymptoteTrueAnomaly, timeSincePeriapsis, trueAnomalyFromMean } from './anomaly';
import {
  elementsFromState,
  positionAtTrueAnomaly,
  radiusAtTrueAnomaly,
  stateAtTrueAnomaly,
  timeToApoapsis,
  timeToPeriapsis,
} from './elements';
import { propagateKepler, type StateVector } from './kepler';

const MU = 4.0182e12;
const R_LOW = 720_000;

describe('elementsFromState', () => {
  it('describes an ellipse started at its periapsis', () => {
    const el = elementsFromState({ r: vec(R_LOW, 0), v: vec(0, 2800) }, MU);
    const eccentricity = (R_LOW * 2800 ** 2) / MU - 1;
    const semiMajorAxis = R_LOW / (1 - eccentricity);
    expect(el.eccentricity).toBeCloseTo(eccentricity, 12);
    expect(relativeError(el.semiMajorAxisM, semiMajorAxis)).toBeLessThan(1e-12);
    expect(relativeError(el.periapsisRadiusM, R_LOW)).toBeLessThan(1e-12);
    expect(relativeError(el.apoapsisRadiusM, semiMajorAxis * (1 + eccentricity))).toBeLessThan(1e-12);
    expect(relativeError(el.periodS, 2 * Math.PI * Math.sqrt(semiMajorAxis ** 3 / MU))).toBeLessThan(1e-12);
    expect(el.argPeriapsisRad).toBeCloseTo(0, 12);
    expect(el.trueAnomalyRad).toBeCloseTo(0, 12);
    expect(el.direction).toBe(1);
    expect(el.energy).toBeLessThan(0);
  });

  it('reports clockwise orbits with direction −1 and a true anomaly that still grows with time', () => {
    const start: StateVector = { r: vec(R_LOW, 0), v: vec(0, -2800) };
    const el = elementsFromState(start, MU);
    expect(el.direction).toBe(-1);
    expect(el.angularMomentum).toBeLessThan(0);
    const later = elementsFromState(propagateKepler(start, MU, 300), MU);
    expect(later.trueAnomalyRad).toBeGreaterThan(0);
    expect(later.argPeriapsisRad).toBeCloseTo(el.argPeriapsisRad, 9);
  });

  it('finds the periapsis direction of a rotated orbit', () => {
    const tilt = 2.2;
    const el = elementsFromState({ r: vrot(vec(R_LOW, 0), tilt), v: vrot(vec(0, 2800), tilt) }, MU);
    expect(el.argPeriapsisRad).toBeCloseTo(tilt, 12);
  });

  it('measures a circular orbit from the current position', () => {
    const speed = Math.sqrt(MU / R_LOW);
    const el = elementsFromState({ r: vec(0, R_LOW), v: vec(-speed, 0) }, MU);
    expect(el.eccentricity).toBeLessThan(1e-12);
    expect(el.argPeriapsisRad).toBeCloseTo(Math.PI / 2, 12);
    expect(el.trueAnomalyRad).toBe(0);
    expect(relativeError(el.periapsisRadiusM, R_LOW)).toBeLessThan(1e-12);
    expect(relativeError(el.apoapsisRadiusM, R_LOW)).toBeLessThan(1e-12);
  });

  it('describes a hyperbola: negative semi-major axis, no apoapsis, no period', () => {
    const el = elementsFromState({ r: vec(R_LOW, 0), v: vec(0, 4000) }, MU);
    expect(el.eccentricity).toBeGreaterThan(1);
    expect(el.semiMajorAxisM).toBeLessThan(0);
    expect(el.energy).toBeGreaterThan(0);
    expect(el.apoapsisRadiusM).toBe(Infinity);
    expect(el.periodS).toBe(Infinity);
    expect(relativeError(el.periapsisRadiusM, R_LOW)).toBeLessThan(1e-12);
    expect(relativeError(el.periapsisRadiusM, el.semiMajorAxisM * (1 - el.eccentricity))).toBeLessThan(1e-12);
  });
});

describe('stateAtTrueAnomaly', () => {
  const cases: Record<string, StateVector> = {
    'a counter-clockwise ellipse': { r: vec(500_000, 600_000), v: vec(-2100, 1500) },
    'a clockwise ellipse': { r: vec(500_000, 600_000), v: vec(2100, -1500) },
    'a counter-clockwise hyperbola': { r: vec(-900_000, 300_000), v: vec(-1000, -4200) },
    'a clockwise hyperbola': { r: vec(-9_000_000, 4_000_000), v: vec(2500, -1800) },
  };

  it.each(Object.entries(cases))('rebuilds the state of %s from its elements', (_name, state) => {
    const el = elementsFromState(state, MU);
    const rebuilt = stateAtTrueAnomaly(el, el.trueAnomalyRad);
    const difference = stateDifference(rebuilt, state);
    expect(difference.positionM / vlen(state.r)).toBeLessThan(1e-12);
    expect(difference.velocityMS / vlen(state.v)).toBeLessThan(1e-12);
  });

  it.each(Object.entries(cases))('traces the same conic that %s flies', (_name, state) => {
    const el = elementsFromState(state, MU);
    for (const dt of [200, 900, 2500]) {
      const flown = propagateKepler(state, MU, dt);
      const nu = elementsFromState(flown, MU).trueAnomalyRad;
      const difference = stateDifference(stateAtTrueAnomaly(el, nu), flown);
      expect(difference.positionM / vlen(flown.r)).toBeLessThan(1e-9);
      expect(difference.velocityMS / vlen(flown.v)).toBeLessThan(1e-9);
      expect(vlen(positionAtTrueAnomaly(el, nu))).toBeCloseTo(radiusAtTrueAnomaly(el, nu), 3);
    }
  });
});

describe('times to apoapsis and periapsis', () => {
  const start: StateVector = { r: vec(R_LOW, 0), v: vec(0, -2800) };
  const period = elementsFromState(start, MU).periodS;

  it('are half a period and zero at periapsis', () => {
    const el = elementsFromState(start, MU);
    expect(timeToApoapsis(el)).toBeCloseTo(period / 2, 6);
    expect(timeToPeriapsis(el)).toBeCloseTo(0, 6);
  });

  it('count down as the orbit is flown', () => {
    const outbound = elementsFromState(propagateKepler(start, MU, 0.2 * period), MU);
    expect(timeToApoapsis(outbound)).toBeCloseTo(0.3 * period, 4);
    expect(timeToPeriapsis(outbound)).toBeCloseTo(0.8 * period, 4);

    const inbound = elementsFromState(propagateKepler(start, MU, 0.7 * period), MU);
    expect(timeToApoapsis(inbound)).toBeCloseTo(0.8 * period, 4);
    expect(timeToPeriapsis(inbound)).toBeCloseTo(0.3 * period, 4);
  });

  it('on a hyperbola: time to periapsis while inbound, nothing afterwards, never an apoapsis', () => {
    const periapsis: StateVector = { r: vec(R_LOW, 0), v: vec(0, 4000) };
    const inbound = elementsFromState(propagateKepler(periapsis, MU, -1200), MU);
    expect(timeToPeriapsis(inbound)).toBeCloseTo(1200, 4);
    expect(timeToApoapsis(inbound)).toBeNull();
    const outbound = elementsFromState(propagateKepler(periapsis, MU, 1200), MU);
    expect(timeToPeriapsis(outbound)).toBeNull();
  });
});

describe('anomaly conversions', () => {
  it('trueAnomalyFromMean inverts timeSincePeriapsis for ellipses', () => {
    const semiLatusRectum = 900_000;
    for (const e of [0, 0.01, 0.3, 0.7, 0.95, 0.999]) {
      const a = semiLatusRectum / (1 - e * e);
      const meanMotion = Math.sqrt(MU / a ** 3);
      for (const mean of [-3, -1.2, -0.01, 0, 0.4, 2, 3.1]) {
        const nu = trueAnomalyFromMean(e, mean);
        expect(timeSincePeriapsis(semiLatusRectum, e, MU, nu) * meanMotion).toBeCloseTo(mean, 9);
      }
    }
  });

  it('wraps mean anomalies outside (−π, π]', () => {
    expect(trueAnomalyFromMean(0.3, 1 + 6 * Math.PI)).toBeCloseTo(trueAnomalyFromMean(0.3, 1), 12);
  });

  it('timeSincePeriapsis is continuous from ellipse through parabola to hyperbola', () => {
    const at = (e: number): number => timeSincePeriapsis(1_000_000, e, MU, 1.5);
    expect(relativeError(at(1 - 1e-6), at(1))).toBeLessThan(1e-5);
    expect(relativeError(at(1 + 1e-6), at(1))).toBeLessThan(1e-5);
  });

  it('gives the asymptote direction of a hyperbola', () => {
    expect(asymptoteTrueAnomaly(2)).toBeCloseTo((2 * Math.PI) / 3, 12);
    expect(radiusAtTrueAnomaly(
      { mu: MU, semiLatusRectumM: 1e6, eccentricity: 2, argPeriapsisRad: 0, direction: 1 },
      asymptoteTrueAnomaly(2) - 1e-9,
    )).toBeGreaterThan(1e14);
  });
});
