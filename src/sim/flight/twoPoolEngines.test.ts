import { describe, expect, it } from 'vitest';
import { G0_MS2 } from '../constants';
import type { Body } from '../bodies/system';
import { massRatioFor, rapidityOf } from '../math/relativity';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { testCatalog } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { relTrip } from '../world/relPlanner';
import { fullMassFlowKgS } from '../vessel/engine';
import { NO_CONTROL } from './attitude';
import { flightDerivative, poolFlowsKgS, uniformDrag, type BurningEngine, type FlightParams, type FlightVars } from './forces';
import { integrateFlightSegment } from './flightSegment';

/** Milestone A step A6: engines that burn fuel and antimatter together, and the rocket equation near light speed. */

const C = SPEED_OF_LIGHT_MS;
const sim = testSim();
const catalog = testCatalog();
const relativity = sim.catalog.tuning.relativity;
const space: Body = { ...sim.bodies.bodies['cradle']!, mu: 0, atmosphere: null, rotationRateRadS: 0 };
const beamCore = catalog.parts['beam-core-drive']!.engine!;

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const params = (engines: BurningEngine[], fixedMassKg: number, body: Body = space): FlightParams => ({
  body,
  fixedMassKg,
  inertiaKgM2: 500,
  drag: uniformDrag(0),
  engines,
  leftEngines: [],
  rightEngines: [],
  control: NO_CONTROL,
});

describe('two-pool engines (Milestone A)', () => {
  it('for engines with one pool, the pool flows and their rates are exactly the plain sums they always were', () => {
    const random = seeded(29);
    const defs = ['engine-a', 'fusion-drive', 'ion-thruster'].map((id) => catalog.parts[id]?.engine).filter((def) => def !== undefined);
    expect(defs.length).toBeGreaterThan(1);
    const cradle = sim.bodies.bodies['cradle']!;
    for (let i = 0; i < 300; i += 1) {
      const poolCount = 1 + Math.floor(random() * 4);
      const engines: BurningEngine[] = Array.from({ length: 1 + Math.floor(random() * 4) }, () => ({
        def: defs[Math.floor(random() * defs.length)]!,
        output: random(),
        pool: Math.floor(random() * poolCount),
        offsetM: 0,
        centreM: 0,
      }));
      const p = params(engines, 1000 + random() * 1e5, cradle);
      const radiusM = cradle.radiusM + 1e5 + random() * 1e8;
      const y: FlightVars = { rx: radiusM, ry: 0, vx: random() * 1e4, vy: random() * 1e4, angleRad: random() * 6, angularRateRadS: 0, pools: Array.from({ length: poolCount }, () => random() * 1e4) };
      // The sums as they were before Milestone A.
      const flows = new Array<number>(poolCount).fill(0);
      const rates = y.pools.map(() => 0);
      for (const engine of engines) {
        flows[engine.pool] = flows[engine.pool]! + fullMassFlowKgS(engine.def) * engine.output;
        rates[engine.pool] = rates[engine.pool]! - fullMassFlowKgS(engine.def) * engine.output;
      }
      poolFlowsKgS(p, poolCount).forEach((flow, index) => expect(Object.is(flow, flows[index])).toBe(true));
      flightDerivative(y, p).pools.forEach((rate, index) => expect(Object.is(rate, rates[index])).toBe(true));
    }
  });

  it('a two-pool engine splits its flow by its antimatter share', () => {
    const engine: BurningEngine = { def: beamCore, output: 0.5, pool: 0, antimatterPool: 1, antimatterShare: 0.5, offsetM: 0, centreM: 0 };
    const flow = fullMassFlowKgS(beamCore) * 0.5;
    expect(poolFlowsKgS(params([engine], 1e5), 2)).toEqual([flow * 0.5, flow * 0.5]);
    const catalyzed = catalog.parts['catalyzed-fusion-drive']!.engine!;
    const share = catalyzed.antimatter!.share;
    const flows = poolFlowsKgS(params([{ def: catalyzed, output: 1, pool: 1, antimatterPool: 0, antimatterShare: share, offsetM: 0, centreM: 0 }], 1e5), 2);
    expect(flows[1]).toBeCloseTo(fullMassFlowKgS(catalyzed) * (1 - share), 15);
    expect(flows[0]).toBeCloseTo(fullMassFlowKgS(catalyzed) * share, 20);
    // 10 mg of antimatter per tonne of fuel.
    expect((flows[0]! / flows[1]!) * 1000).toBeCloseTo(1e-5, 12);
  });

  for (const [label, ispS] of [
    ['0.6c', beamCore.ispVacS],
    ['0.33c', 10_088_206.588],
  ] as const) {
    it(`burning from rest to dry at an exhaust of ${label} gives the relativistic rocket equation to 1e-6 in rapidity`, () => {
      const def = { ...beamCore, ispVacS: ispS };
      const exhaustMS = ispS * G0_MS2;
      const dryKg = 82_000;
      const eachKg = 314_000;
      const p = params([{ def, output: 1, pool: 0, antimatterPool: 1, antimatterShare: 0.5, offsetM: 0, centreM: 0 }], dryKg);
      let y: FlightVars = { rx: 1e12, ry: 0, vx: 0, vy: 0, angleRad: 0, angularRateRadS: 0, pools: [eachKg, eachKg] };
      let steps = 0;
      for (; steps < 100_000; steps += 1) {
        const out = integrateFlightSegment(y, p, 3600, relativity);
        y = out.vars;
        if (out.emptied.length > 0) {
          // Equal masses at a share of one half: both pools run dry together.
          expect(out.emptied).toEqual([0, 1]);
          break;
        }
      }
      expect(y.pools).toEqual([0, 0]);
      const expected = (exhaustMS / C) * Math.log((dryKg + 2 * eachKg) / dryKg);
      expect(Math.abs(rapidityOf(Math.hypot(y.vx, y.vy)) - expected)).toBeLessThan(1e-6);
    });
  }

  it('the 1 g flip and burn to Cinder needs a mass ratio of 8.71 at 0.6c and 51.1 at 0.33c (plan section 1)', () => {
    const trip = relTrip(4e15, G0_MS2, null, 1);
    expect(massRatioFor(beamCore.ispVacS * G0_MS2, 2 * trip.topRapidity)).toBeCloseTo(8.71, 2);
    expect(massRatioFor(10_088_206.588 * G0_MS2, 2 * trip.topRapidity)).toBeCloseTo(51.1, 1);
  });
});
