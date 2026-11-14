import { describe, expect, it } from 'vitest';
import { FIXED_DT_S, G0_MS2 } from '../constants';
import type { Body } from '../bodies/system';
import { propagateKepler } from '../orbit/kepler';
import { testCatalog } from '../testing/catalog';
import { relativeError } from '../testing/orbits';
import { testSim } from '../testing/sim';
import { NO_CONTROL, steeringControl } from './attitude';
import { dragAreaAt, flightDerivative, uniformDrag, type DragAreas, type FlightParams, type FlightVars } from './forces';
import { integrateSegment, rk4Step } from './integrator';

const sim = testSim();
const cradle = sim.bodies.bodies['cradle']!;
const engine = testCatalog().parts['engine-a']!.engine!;

const coasting = (body: Body, overrides: Partial<FlightParams> = {}): FlightParams => ({
  body,
  fixedMassKg: 1000,
  inertiaKgM2: 500,
  drag: uniformDrag(0),
  engines: [],
  leftEngines: [],
  rightEngines: [],
  control: NO_CONTROL,
  ...overrides,
});

/** Engine A burning at `output`, drawing on pool 0, its thrust through the centre of mass. */
const burningAt = (output: number): Partial<FlightParams> => ({ engines: [{ def: engine, output, pool: 0, offsetM: 0, centreM: 0 }] });

const at = (rx: number, ry: number, vx = 0, vy = 0, overrides: Partial<FlightVars> = {}): FlightVars => ({
  rx,
  ry,
  vx,
  vy,
  angleRad: 0,
  angularRateRadS: 0,
  pools: [],
  ...overrides,
});

const energyOf = (y: FlightVars, mu: number): number =>
  (y.vx * y.vx + y.vy * y.vy) / 2 - mu / Math.hypot(y.rx, y.ry);

describe('forces', () => {
  it('gravity at the surface of Cradle is 9.81 m/s² toward the centre', () => {
    const d = flightDerivative(at(0, cradle.radiusM), coasting({ ...cradle, atmosphere: null }));
    expect(d.vx).toBeCloseTo(0, 12);
    expect(d.vy).toBeCloseTo(-9.81, 2);
    // Position changes at the velocity.
    expect(flightDerivative(at(1e6, 0, 3, 4), coasting(cradle)).rx).toBe(3);
  });

  it('sea-level thrust is lower than vacuum thrust by the Isp ratio', () => {
    const noGravity: Body = { ...cradle, mu: 0, rotationRateRadS: 0 };
    const burning = coasting(noGravity, { ...burningAt(1), fixedMassKg: 5000 });
    const vars = { pools: [1000], angleRad: 0.4 };
    const seaLevel = flightDerivative(at(cradle.radiusM, 0, 0, 0, vars), burning);
    const vacuum = flightDerivative(at(cradle.radiusM + 80_000, 0, 0, 0, vars), burning);
    const thrustOf = (d: FlightVars): number => Math.hypot(d.vx, d.vy) * 6000;
    expect(thrustOf(vacuum)).toBeCloseTo(400_000, 6);
    expect(thrustOf(seaLevel) / thrustOf(vacuum)).toBeCloseTo(280 / 320, 12);
    // Thrust points along the nose.
    expect(Math.atan2(vacuum.vy, vacuum.vx)).toBeCloseTo(0.4, 12);
    // Propellant flow does not depend on pressure.
    expect(seaLevel.pools[0]).toBe(vacuum.pools[0]);
    expect(vacuum.pools[0]).toBeCloseTo(-400_000 / (320 * G0_MS2), 9);
  });

  it('thrust and flow scale with engine output', () => {
    const noGravity: Body = { ...cradle, mu: 0, atmosphere: null };
    const half = flightDerivative(
      at(1e7, 0, 0, 0, { pools: [1000] }),
      coasting(noGravity, { ...burningAt(0.5), fixedMassKg: 1000 }),
    );
    expect(half.vx).toBeCloseTo(200_000 / 2000, 9);
    expect(half.pools[0]).toBeCloseTo(-200_000 / (320 * G0_MS2), 9);
  });

  it('drag opposes velocity relative to the rotating air', () => {
    const body: Body = { ...cradle, mu: 0 };
    const params = coasting(body, { drag: uniformDrag(2), fixedMassKg: 1000 });
    const r = cradle.radiusM;

    // Moving with the air (the surface speed at this point): no drag.
    const withAir = flightDerivative(at(0, r, -cradle.rotationRateRadS * r, 0), params);
    expect(Math.hypot(withAir.vx, withAir.vy)).toBeLessThan(1e-9);

    // At rest in non-rotating axes the air blows past at the surface speed.
    const still = flightDerivative(at(0, r, 0, 0), params);
    const wind = Math.abs(cradle.rotationRateRadS) * r;
    expect(still.vx).toBeCloseTo((0.5 * 1.225 * wind * wind * 2) / 1000, 9);
    expect(still.vy).toBeCloseTo(0, 9);

    // Straight up at 100 m/s through air that is also moving sideways.
    const rising = flightDerivative(at(0, r, -cradle.rotationRateRadS * r, 100), params);
    expect(rising.vy).toBeCloseTo((-0.5 * 1.225 * 100 * 100 * 2) / 1000, 9);
    expect(rising.vx).toBeCloseTo(0, 9);
  });

  describe('drag and attitude', () => {
    const shape: DragAreas = { noseFirstM2: 0.4, tailFirstM2: 1.2, sideM2: 6, fixedM2: 0 };

    it('uses the nose-first, tail-first or side-on area for air from that direction', () => {
      expect(dragAreaAt(shape, 1)).toBeCloseTo(0.4, 12);
      expect(dragAreaAt(shape, -1)).toBeCloseTo(1.2, 12);
      expect(dragAreaAt(shape, 0)).toBeCloseTo(6, 12);
    });

    it('blends with cos² and sin² in between, without a jump at side-on', () => {
      const cos = Math.cos(Math.PI / 4);
      expect(dragAreaAt(shape, cos)).toBeCloseTo(0.5 * 0.4 + 0.5 * 6, 12);
      expect(dragAreaAt(shape, -cos)).toBeCloseTo(0.5 * 1.2 + 0.5 * 6, 12);
      expect(dragAreaAt(shape, 1e-9)).toBeCloseTo(dragAreaAt(shape, -1e-9), 9);
      // A small angle off the nose costs a little drag, not none.
      expect(dragAreaAt(shape, Math.cos(0.1))).toBeGreaterThan(0.4);
      expect(dragAreaAt(shape, Math.cos(0.1))).toBeLessThan(0.5);
    });

    it('adds the attitude-independent part (an open parachute) whichever way it points', () => {
      const withChute = { ...shape, fixedM2: 800 };
      for (const cos of [1, 0.3, 0, -1]) {
        expect(dragAreaAt(withChute, cos) - dragAreaAt(shape, cos)).toBeCloseTo(800, 9);
      }
    });

    it('slows a vessel most side-on, less tail-first and least nose-first', () => {
      const body: Body = { ...cradle, mu: 0, rotationRateRadS: 0 };
      const params = coasting(body, { drag: shape, fixedMassKg: 1000 });
      // Moving in +x at 100 m/s through sea-level air, pointing different ways.
      const deceleration = (angleRad: number): number =>
        -flightDerivative(at(0, cradle.radiusM, 100, 0, { angleRad }), params).vx;
      const dynamicPressure = 0.5 * 1.225 * 100 * 100;
      expect(deceleration(0)).toBeCloseTo((dynamicPressure * 0.4) / 1000, 9);
      expect(deceleration(Math.PI)).toBeCloseTo((dynamicPressure * 1.2) / 1000, 9);
      expect(deceleration(Math.PI / 2)).toBeCloseTo((dynamicPressure * 6) / 1000, 9);
      expect(deceleration(-Math.PI / 2)).toBeCloseTo((dynamicPressure * 6) / 1000, 9);
    });

    it('is drag only: the force is straight against the motion, with no lift', () => {
      const body: Body = { ...cradle, mu: 0, rotationRateRadS: 0 };
      const params = coasting(body, { drag: shape, fixedMassKg: 1000 });
      for (const angleRad of [0.2, 0.8, 1.3, 2.5, -1]) {
        const d = flightDerivative(at(0, cradle.radiusM, 60, 80, { angleRad }), params);
        // Parallel to the velocity (zero cross product) and opposed to it.
        expect(d.vx * 80 - d.vy * 60).toBeCloseTo(0, 9);
        expect(d.vx * 60 + d.vy * 80).toBeLessThan(0);
      }
    });

    it('makes none for a vessel at rest in the air', () => {
      const body: Body = { ...cradle, mu: 0, rotationRateRadS: 0 };
      const d = flightDerivative(at(0, cradle.radiusM), coasting(body, { drag: shape }));
      expect(Math.abs(d.vx)).toBe(0);
      expect(Math.abs(d.vy)).toBe(0);
    });
  });

  it('there is no drag above the atmosphere', () => {
    const d = flightDerivative(
      at(0, cradle.radiusM + 70_000, 2000, 0),
      coasting({ ...cradle, mu: 0 }, { drag: uniformDrag(5) }),
    );
    expect(Math.abs(d.vx)).toBe(0);
    expect(Math.abs(d.vy)).toBe(0);
  });

  it('steering torque turns the vessel: angular acceleration is torque over inertia', () => {
    const params = coasting(cradle, { control: steeringControl(0.5, 5000), inertiaKgM2: 2500 });
    const d = flightDerivative(at(1e6, 0, 0, 0, { angularRateRadS: 0.3 }), params);
    expect(d.angularRateRadS).toBeCloseTo(1, 12);
    expect(d.angleRad).toBe(0.3);
    expect(flightDerivative(at(1e6, 0), coasting(cradle)).angularRateRadS).toBe(0);
  });
});

describe('RK4 integration', () => {
  it('a 100-orbit coast drifts in energy by less than 1 part in 10⁹', () => {
    const radius = cradle.radiusM + 80_000;
    const speed = Math.sqrt(cradle.mu / radius);
    const params = coasting(cradle);
    let y = at(radius, 0, 0, -speed);
    const energy = energyOf(y, cradle.mu);
    const period = (2 * Math.PI * radius) / speed;
    const steps = Math.round((100 * period) / FIXED_DT_S);
    for (let step = 0; step < steps; step += 1) y = rk4Step(y, params, FIXED_DT_S);

    expect(relativeError(energyOf(y, cradle.mu), energy)).toBeLessThan(1e-9);
    expect(relativeError(Math.hypot(y.rx, y.ry), radius)).toBeLessThan(1e-8);
  }, 60_000);

  it('follows the same path as the analytic propagator on an eccentric orbit', () => {
    const radius = cradle.radiusM + 80_000;
    const start = { r: { x: radius, y: 0 }, v: { x: 0, y: -2800 } };
    const params = coasting(cradle);
    let y = at(radius, 0, 0, -2800);
    const steps = 60 * 3000;
    for (let step = 0; step < steps; step += 1) y = rk4Step(y, params, FIXED_DT_S);

    const analytic = propagateKepler(start, cradle.mu, steps * FIXED_DT_S);
    const distance = Math.hypot(analytic.r.x, analytic.r.y);
    expect(Math.hypot(y.rx - analytic.r.x, y.ry - analytic.r.y) / distance).toBeLessThan(1e-9);
    expect(Math.hypot(y.vx - analytic.v.x, y.vy - analytic.v.y) / Math.hypot(analytic.v.x, analytic.v.y)).toBeLessThan(1e-9);
  });

  it('a falling body follows the analytic solution up to terminal velocity', () => {
    // An idealised world: uniform air, nothing rotating, and a body so large
    // that gravity changes by less than 1 part in 10⁶ over the fall.
    const radius = 1e12;
    const gravity = 9.81;
    const body: Body = {
      ...cradle,
      radiusM: radius,
      mu: gravity * radius * radius,
      rotationRateRadS: 0,
      atmosphere: { seaLevelDensityKgM3: 1.225, seaLevelPressurePa: 101_325, scaleHeightM: 1e15, topAltitudeM: 1e7 },
    };
    const massKg = 800;
    const dragAreaM2 = 0.3 * Math.PI * 0.625 ** 2;
    const terminal = Math.sqrt((2 * massKg * gravity) / (1.225 * dragAreaM2));
    const params = coasting(body, { fixedMassKg: massKg, drag: uniformDrag(dragAreaM2) });

    let y = at(0, radius + 100_000);
    for (let second = 1; second <= 180; second += 1) {
      for (let step = 0; step < 60; step += 1) y = rk4Step(y, params, FIXED_DT_S);
      // With quadratic drag, v(t) = v_t · tanh(g t / v_t).
      const expected = terminal * Math.tanh((gravity * second) / terminal);
      expect(relativeError(-y.vy, expected)).toBeLessThan(1e-5);
    }
    expect(relativeError(-y.vy, terminal)).toBeLessThan(1e-6);
    expect(terminal).toBeGreaterThan(150);
    expect(y.vx).toBe(0);
  });

  it('turns at constant angular acceleration under steady torque', () => {
    const params = coasting(cradle, { control: steeringControl(1, 5000), inertiaKgM2: 10_000 });
    let y = at(1e6, 0);
    for (let step = 0; step < 120; step += 1) y = rk4Step(y, params, FIXED_DT_S);
    expect(y.angularRateRadS).toBeCloseTo(0.5 * 2, 9);
    expect(y.angleRad).toBeCloseTo(0.5 * 0.5 * 2 * 2, 9);
  });
});

describe('integrateSegment and burnout', () => {
  const noGravity: Body = { ...cradle, mu: 0, atmosphere: null };
  const flow = 400_000 / (320 * G0_MS2);

  it('burns normally when there is propellant to spare', () => {
    const params = coasting(noGravity, burningAt(1));
    const outcome = integrateSegment(at(1e7, 0, 0, 0, { pools: [100] }), params, FIXED_DT_S);
    expect(outcome.elapsedS).toBe(FIXED_DT_S);
    expect(outcome.emptied).toEqual([]);
    expect(outcome.vars.pools[0]).toBeCloseTo(100 - flow * FIXED_DT_S, 9);
  });

  it('splits the step where the propellant runs out', () => {
    const params = coasting(noGravity, { ...burningAt(1), fixedMassKg: 2000 });
    const propellant = flow * FIXED_DT_S * 0.25; // a quarter of a step's worth
    const outcome = integrateSegment(at(1e7, 0, 0, 0, { pools: [propellant] }), params, FIXED_DT_S);
    expect(outcome.elapsedS).toBeCloseTo(FIXED_DT_S * 0.25, 12);
    expect(outcome.emptied).toEqual([0]);
    expect(outcome.vars.pools[0]).toBe(0);
    // Exactly the Δv that propellant is worth, not a whole step of thrust.
    const expected = 320 * G0_MS2 * Math.log((2000 + propellant) / 2000);
    expect(relativeError(outcome.vars.vx, expected)).toBeLessThan(1e-9);
  });

  it('does not thrust on an empty tank', () => {
    const params = coasting(noGravity, burningAt(1));
    const outcome = integrateSegment(at(1e7, 0, 5, 0, { pools: [0] }), params, FIXED_DT_S);
    expect(outcome.vars.vx).toBe(5);
    expect(outcome.elapsedS).toBe(0);
    expect(outcome.vars.pools[0]).toBe(0);
  });
});
