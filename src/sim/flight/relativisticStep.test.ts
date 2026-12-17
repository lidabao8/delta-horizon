import { describe, expect, it } from 'vitest';
import { FIXED_DT_S, G0_MS2 } from '../constants';
import type { Body } from '../bodies/system';
import { rapidityOf } from '../math/relativity';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { testCatalog } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { NO_CONTROL } from './attitude';
import { uniformDrag, type FlightParams, type FlightVars } from './forces';
import { integrateFlightSegment } from './flightSegment';
import { integrateSegment } from './integrator';
import { integrateRelativisticSegment } from './relativisticStep';

const C = SPEED_OF_LIGHT_MS;
const G = 9.80665;
const relativity = { thresholdFractionOfC: 0.01, freeSpaceBurnMaxFactor: 1e8, freeSpaceMaxStepS: 86_400, freeSpaceMaxMassShare: 0.01, freeSpaceMaxRapidityStep: 0.01 };
const sim = testSim();
const cradle = sim.bodies.bodies['cradle']!;
const space: Body = { ...cradle, mu: 0, atmosphere: null, rotationRateRadS: 0 };
const baseEngine = testCatalog().parts['engine-a']!.engine!;

/** An engine pushing `thrustN` with exhaust speed `exhaustMS` (a huge one: next to no propellant used). */
const engineOf = (thrustN: number, exhaustMS = 1e15) => {
  const ispS = exhaustMS / G0_MS2;
  return { ...baseEngine, thrustVacN: thrustN, thrustSlN: thrustN, ispVacS: ispS, ispSlS: ispS };
};

const params = (body: Body, massKg: number, thrustN: number, exhaustMS?: number): FlightParams => ({
  body,
  fixedMassKg: massKg,
  inertiaKgM2: 500,
  drag: uniformDrag(0),
  engines: thrustN === 0 ? [] : [{ def: engineOf(thrustN, exhaustMS), output: 1, pool: 0, offsetM: 0, centreM: 0 }],
  leftEngines: [],
  rightEngines: [],
  control: NO_CONTROL,
});

const state = (rx: number, ry: number, vx: number, vy: number, angleRad: number, pools: number[]): FlightVars => ({
  rx,
  ry,
  vx,
  vy,
  angleRad,
  angularRateRadS: 0,
  pools,
});

/** A small deterministic random number generator, so the test is the same every run. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('the relativistic step (Milestone R)', () => {
  it('below 1% of c the dispatcher gives exactly what integrateSegment gives', () => {
    const random = seeded(7);
    const engine = testCatalog().parts['engine-a']!.engine!;
    for (let i = 0; i < 200; i += 1) {
      const radiusM = cradle.radiusM + 1e3 + random() * 5e8;
      const angle = random() * 2 * Math.PI;
      const speedMS = random() * 0.0099 * C;
      const direction = random() * 2 * Math.PI;
      const y = state(radiusM * Math.cos(angle), radiusM * Math.sin(angle), speedMS * Math.cos(direction), speedMS * Math.sin(direction), random() * 6, [random() * 500, 200]);
      const p: FlightParams = {
        ...params(cradle, 1000 + random() * 1e4, 0),
        engines: random() < 0.7 ? [{ def: engine, output: random(), pool: 0, offsetM: 0, centreM: 0 }] : [],
      };
      const dtS = random() < 0.5 ? FIXED_DT_S : random() * 3600;
      const expected = integrateSegment(y, p, dtS);
      const got = integrateFlightSegment(y, p, dtS, relativity);
      expect(got.lagGainS).toBeUndefined();
      expect(Object.is(got.elapsedS, expected.elapsedS)).toBe(true);
      expect(got.emptied).toEqual(expected.emptied);
      for (const key of ['rx', 'ry', 'vx', 'vy', 'angleRad', 'angularRateRadS'] as const) expect(Object.is(got.vars[key], expected.vars[key])).toBe(true);
      got.vars.pools.forEach((kg, index) => expect(Object.is(kg, expected.vars.pools[index])).toBe(true));
    }
  });

  it('a constant 1 g push along the motion is hyperbolic motion: u = a·t, γ = √(1 + (at/c)²)', () => {
    const massKg = 10_000;
    // 1 kg of the mass is the pool the engine draws on (next to nothing of it is used).
    const p = params(space, massKg - 1, massKg * G);
    let y = state(1e12, 0, 0, 0, 0, [1]);
    let lagS = 0;
    const stepS = 3600;
    const steps = 24 * 365;
    for (let i = 0; i < steps; i += 1) {
      const out = integrateRelativisticSegment(y, p, stepS);
      y = out.vars;
      lagS += out.lagGainS;
    }
    const tS = stepS * steps;
    const speedMS = Math.hypot(y.vx, y.vy);
    const gamma = 1 / Math.sqrt(1 - (speedMS / C) ** 2);
    // (A hair of propellant is used, so the push grows by under 10⁻⁶.)
    expect((gamma * speedMS) / (G * tS)).toBeCloseTo(1, 6);
    expect(gamma / Math.sqrt(1 + ((G * tS) / C) ** 2)).toBeCloseTo(1, 6);
    // Ship time τ = (c/a)·asinh(at/c); the lag is home time minus it.
    const shipS = (C / G) * Math.asinh((G * tS) / C);
    expect((tS - lagS) / shipS).toBeCloseTo(1, 6);
    // Distance (c²/a)(γ − 1).
    expect((y.rx - 1e12) / ((C * C) / G) / (Math.sqrt(1 + ((G * tS) / C) ** 2) - 1)).toBeCloseTo(1, 5);
  });

  it('never reaches c, however long the burn', () => {
    const p = params(space, 1000, 1000 * 10 * G);
    let y = state(1e12, 0, 0.02 * C, 0, 0, [1]);
    for (let i = 0; i < 3650; i += 1) y = integrateRelativisticSegment(y, p, 86_400).vars;
    const speedMS = Math.hypot(y.vx, y.vy);
    expect(speedMS).toBeLessThan(C);
    expect(speedMS / C).toBeGreaterThan(0.999);
  });

  it('is continuous up and down through 1% of c', () => {
    const massKg = 5000;
    for (const direction of [1, -1]) {
      // Up: pushing along the motion from just below. Down: pushing against it from just above.
      const start = direction === 1 ? 0.01 * C - 30 : 0.01 * C + 30;
      const p = params(space, massKg, massKg * G);
      let y = state(1e12, 0, start, 0, direction === 1 ? 0 : Math.PI, [1]);
      let previous: number | null = null;
      let crossed = false;
      for (let i = 0; i < 600; i += 1) {
        const before = y.vx;
        const out = integrateFlightSegment(y, p, FIXED_DT_S, relativity);
        y = out.vars;
        const dv = y.vx - before;
        if (previous !== null) expect(Math.abs(dv - previous)).toBeLessThan(1e-3 * Math.abs(previous));
        previous = dv;
        if ((direction === 1 && y.vx >= 0.01 * C) || (direction === -1 && y.vx < 0.01 * C)) crossed = true;
      }
      expect(crossed).toBe(true);
    }
  });

  it('stops at the moment a pool runs dry, with the pool exactly empty', () => {
    const massKg = 2000;
    const exhaustMS = 3e6;
    const thrustN = 4e6;
    const flowKgS = thrustN / exhaustMS;
    const p = params(space, massKg, thrustN, exhaustMS);
    const poolKg = 50;
    const y = state(1e12, 0, 0.6 * C, 0, 0, [poolKg]);
    const out = integrateRelativisticSegment(y, p, 600);
    expect(out.emptied).toEqual([0]);
    expect(out.vars.pools[0]).toBe(0);
    expect(out.elapsedS).toBeLessThan(600);
    // Drained on the ship's clock: the home time it took is the ship time poolKg/flow stretched by γ (between γ at start and end).
    const gammaAt = (v: number) => 1 / Math.sqrt(1 - (v / C) ** 2);
    const shipS = poolKg / flowKgS;
    expect(out.elapsedS).toBeGreaterThanOrEqual(shipS * Math.min(gammaAt(0.6 * C), gammaAt(out.vars.vx)) * (1 - 1e-9));
    expect(out.elapsedS).toBeLessThanOrEqual(shipS * Math.max(gammaAt(0.6 * C), gammaAt(out.vars.vx)) * (1 + 1e-9));
    expect(out.elapsedS - out.lagGainS).toBeCloseTo(shipS, 6);
  });

  it('follows the relativistic rocket equation: Δ rapidity = (v_e/c)·ln(m₀/m₁)', () => {
    const dryKg = 1000;
    const poolKg = 2000;
    const exhaustMS = 0.1 * C;
    const p = params(space, dryKg, 5e8, exhaustMS);
    let y = state(1e12, 0, 0.3 * C, 0, 0, [poolKg]);
    for (let i = 0; i < 1000 && y.pools[0]! > 0; i += 1) y = integrateRelativisticSegment(y, p, 1).vars;
    expect(y.pools[0]).toBe(0);
    const gained = rapidityOf(y.vx) - rapidityOf(0.3 * C);
    expect(gained / ((exhaustMS / C) * Math.log((dryKg + poolKg) / dryKg))).toBeCloseTo(1, 8);
  });

  it('a push across the motion turns the path without speeding it past c', () => {
    const p = params(space, 1000, 1000 * G);
    let y = state(1e12, 0, 0.8 * C, 0, Math.PI / 2, [1]);
    for (let i = 0; i < 100; i += 1) y = integrateRelativisticSegment(y, p, 3600).vars;
    expect(y.vy).toBeGreaterThan(0);
    expect(Math.hypot(y.vx, y.vy)).toBeLessThan(C);
  });
});
