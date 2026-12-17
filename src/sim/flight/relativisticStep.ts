/**
 * Milestone R: one integration segment for a vessel moving at a relativistic speed (`docs/milestone-r.md`, section 1.1). It steps
 * in home time like every other segment, but integrates proper velocity u = γv, so the speed approaches c and never reaches it.
 * Per unit rest mass, with a′ the push measured on board (engines, RCS, drag: everything `flightDerivative` adds but gravity):
 *
 *   du/dt = a′∥ + a′⊥/γ + g        dr/dt = u/γ
 *   d(pool)/dt = −flow/γ           dθ/dt = ω/γ,  dω/dt = α/γ        d(lag)/dt = 1 − 1/γ
 *
 * Gravity stays Newtonian, as a force on momentum (dp/dt = m·g). Everything on board (propellant flow, turning) runs on the
 * ship's own clock. Only `integrateFlightSegment` calls this, and only above the speed threshold.
 */
import { capProper, clockLagRate, fromProper, gammaOfProper, toProper } from '../math/relativity';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { flightDerivative, poolFlowsKgS, type FlightParams, type FlightVars } from './forces';
import type { SegmentOutcome } from './integrator';

/** The state the relativistic segment integrates: proper velocity in place of velocity, and the clock's lag. */
interface RelVars {
  readonly rx: number;
  readonly ry: number;
  readonly ux: number;
  readonly uy: number;
  readonly angleRad: number;
  readonly angularRateRadS: number;
  readonly pools: readonly number[];
  readonly lagS: number;
}

const toFlight = (y: RelVars): FlightVars => {
  const { vx, vy } = fromProper(y.ux, y.uy);
  return { rx: y.rx, ry: y.ry, vx, vy, angleRad: y.angleRad, angularRateRadS: y.angularRateRadS, pools: y.pools };
};

function relDerivative(y: RelVars, params: FlightParams, holdPools: boolean): RelVars {
  const u2 = y.ux * y.ux + y.uy * y.uy;
  const gamma = gammaOfProper(Math.sqrt(u2));
  const flight = toFlight(y);
  const newtonian = flightDerivative(flight, params);
  // Gravity, as `flightDerivative` computes it; the rest of its acceleration is the push felt on board.
  const radiusM = Math.hypot(y.rx, y.ry);
  const gravity = -params.body.mu / radiusM ** 3;
  const gx = gravity * y.rx;
  const gy = gravity * y.ry;
  const ax = newtonian.vx - gx;
  const ay = newtonian.vy - gy;
  // Split the push along the motion (counts fully) and across it (divided by γ).
  let dux = gx;
  let duy = gy;
  if (u2 > 0) {
    const along = (ax * y.ux + ay * y.uy) / u2;
    const alongX = along * y.ux;
    const alongY = along * y.uy;
    dux += alongX + (ax - alongX) / gamma;
    duy += alongY + (ay - alongY) / gamma;
  } else {
    dux += ax;
    duy += ay;
  }
  return {
    rx: y.ux / gamma,
    ry: y.uy / gamma,
    ux: dux,
    uy: duy,
    angleRad: y.angularRateRadS / gamma,
    angularRateRadS: newtonian.angularRateRadS / gamma,
    pools: holdPools ? newtonian.pools.map(() => 0) : newtonian.pools.map((rate) => rate / gamma),
    lagS: clockLagRate(Math.hypot(flight.vx, flight.vy)),
  };
}

const advance = (y: RelVars, k: RelVars, h: number): RelVars => ({
  rx: y.rx + k.rx * h,
  ry: y.ry + k.ry * h,
  ux: y.ux + k.ux * h,
  uy: y.uy + k.uy * h,
  angleRad: y.angleRad + k.angleRad * h,
  angularRateRadS: y.angularRateRadS + k.angularRateRadS * h,
  pools: y.pools.map((kg, index) => kg + k.pools[index]! * h),
  lagS: y.lagS + k.lagS * h,
});

function relRk4(y: RelVars, params: FlightParams, dtS: number, holdPools = false): RelVars {
  const k1 = relDerivative(y, params, holdPools);
  const k2 = relDerivative(advance(y, k1, dtS / 2), params, holdPools);
  const k3 = relDerivative(advance(y, k2, dtS / 2), params, holdPools);
  const k4 = relDerivative(advance(y, k3, dtS), params, holdPools);
  const sixth = dtS / 6;
  const mix = (a: number, b: number, c: number, d: number): number => sixth * (a + 2 * b + 2 * c + d);
  return {
    rx: y.rx + mix(k1.rx, k2.rx, k3.rx, k4.rx),
    ry: y.ry + mix(k1.ry, k2.ry, k3.ry, k4.ry),
    ux: y.ux + mix(k1.ux, k2.ux, k3.ux, k4.ux),
    uy: y.uy + mix(k1.uy, k2.uy, k3.uy, k4.uy),
    angleRad: y.angleRad + mix(k1.angleRad, k2.angleRad, k3.angleRad, k4.angleRad),
    angularRateRadS: y.angularRateRadS + mix(k1.angularRateRadS, k2.angularRateRadS, k3.angularRateRadS, k4.angularRateRadS),
    pools: y.pools.map((kg, index) => kg + mix(k1.pools[index]!, k2.pools[index]!, k3.pools[index]!, k4.pools[index]!)),
    lagS: y.lagS + mix(k1.lagS, k2.lagS, k3.lagS, k4.lagS),
  };
}

export interface RelSegmentOutcome extends SegmentOutcome {
  /** How far the ship's clock fell behind home time over the segment (s). */
  readonly lagGainS: number;
}

/** Newton iterations for the moment a pool runs dry, and the tolerance they stop at (kg). */
const BURNOUT_ITERATIONS = 6;
const BURNOUT_TOLERANCE_KG = 1e-9;

/**
 * Integrates for up to `dtS` of home time at a relativistic speed. As `integrateSegment`, it stops at the moment a pool runs dry
 * (found by Newton's method on the pool, since its drain depends on γ) and sets that pool to exactly 0.
 */
export function integrateRelativisticSegment(
  y: FlightVars,
  params: FlightParams,
  dtS: number,
  /** Infinite propellant (a Sandbox rule): the engines burn but no pool drains, so the mass stays as it is through the segment. */
  holdPools = false,
): RelSegmentOutcome {
  const { ux, uy } = toProper(y.vx, y.vy);
  const start: RelVars = { rx: y.rx, ry: y.ry, ux, uy, angleRad: y.angleRad, angularRateRadS: y.angularRateRadS, pools: y.pools, lagS: 0 };
  const flows = poolFlowsKgS(params, y.pools.length);
  const finish = (end: RelVars, elapsedS: number, emptied: readonly number[]): RelSegmentOutcome => {
    const flight = toFlight({ ...end, ...capProper(end.ux, end.uy) });
    return {
      vars: emptied.length === 0 ? flight : { ...flight, pools: flight.pools.map((kg, index) => (emptied.includes(index) ? 0 : kg)) },
      elapsedS,
      emptied,
      lagGainS: end.lagS,
    };
  };
  if (holdPools) return finish(relRk4(start, params, dtS, true), dtS, []);
  const full = relRk4(start, params, dtS);
  // The pool that runs dry first, judged at the end of the full step (its drain is flow/γ, so γ at the start only estimates it).
  const gamma0 = gammaOfProper(Math.hypot(ux, uy));
  let first = -1;
  let firstS = Infinity;
  flows.forEach((flowKgS, index) => {
    if (flowKgS <= 0) return;
    const estimateS = (y.pools[index]! * gamma0) / flowKgS;
    if (full.pools[index]! <= 0 || estimateS < dtS) {
      if (estimateS < firstS) {
        firstS = estimateS;
        first = index;
      }
    }
  });
  if (first < 0) return finish(full, dtS, []);

  // Newton's method on the first pool: its rate at time t is −flow/γ(t).
  let tS = Math.min(firstS, dtS);
  let at = relRk4(start, params, tS);
  for (let i = 0; i < BURNOUT_ITERATIONS; i += 1) {
    const left = at.pools[first]!;
    if (Math.abs(left) <= BURNOUT_TOLERANCE_KG) break;
    const gamma = gammaOfProper(Math.hypot(at.ux, at.uy));
    tS = Math.min(dtS, Math.max(0, tS + (left * gamma) / flows[first]!));
    at = relRk4(start, params, tS);
    if (tS === dtS && at.pools[first]! > 0) break;
  }
  // The pool lasts the whole step after all.
  if (tS === dtS && at.pools[first]! > BURNOUT_TOLERANCE_KG) return finish(full, dtS, []);
  // Every pool with flow that is empty at that moment (twins on mirrored tanks run dry together).
  const emptied = flows.flatMap((flowKgS, index) => (flowKgS > 0 && at.pools[index]! <= BURNOUT_TOLERANCE_KG * 10 ? [index] : []));
  return finish(at, tS, emptied.includes(first) ? emptied : [...emptied, first]);
}

/** True when a segment starting at speed `speedMS` is relativistic under `thresholdFractionOfC`. */
export const isRelativisticSpeed = (speedMS: number, thresholdFractionOfC: number): boolean =>
  speedMS >= thresholdFractionOfC * SPEED_OF_LIGHT_MS;

