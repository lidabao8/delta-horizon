import { flightDerivative, poolFlowsKgS, type FlightParams, type FlightVars } from './forces';

/** y + k·h, component by component. */
const advance = (y: FlightVars, k: FlightVars, h: number): FlightVars => ({
  rx: y.rx + k.rx * h,
  ry: y.ry + k.ry * h,
  vx: y.vx + k.vx * h,
  vy: y.vy + k.vy * h,
  angleRad: y.angleRad + k.angleRad * h,
  angularRateRadS: y.angularRateRadS + k.angularRateRadS * h,
  pools: y.pools.map((kg, index) => kg + k.pools[index]! * h),
});

/** One classical fourth-order Runge–Kutta step of length `dtS`. */
export function rk4Step(y: FlightVars, params: FlightParams, dtS: number): FlightVars {
  const k1 = flightDerivative(y, params);
  const k2 = flightDerivative(advance(y, k1, dtS / 2), params);
  const k3 = flightDerivative(advance(y, k2, dtS / 2), params);
  const k4 = flightDerivative(advance(y, k3, dtS), params);
  const sixth = dtS / 6;
  return {
    rx: y.rx + sixth * (k1.rx + 2 * k2.rx + 2 * k3.rx + k4.rx),
    ry: y.ry + sixth * (k1.ry + 2 * k2.ry + 2 * k3.ry + k4.ry),
    vx: y.vx + sixth * (k1.vx + 2 * k2.vx + 2 * k3.vx + k4.vx),
    vy: y.vy + sixth * (k1.vy + 2 * k2.vy + 2 * k3.vy + k4.vy),
    angleRad: y.angleRad + sixth * (k1.angleRad + 2 * k2.angleRad + 2 * k3.angleRad + k4.angleRad),
    angularRateRadS:
      y.angularRateRadS +
      sixth * (k1.angularRateRadS + 2 * k2.angularRateRadS + 2 * k3.angularRateRadS + k4.angularRateRadS),
    pools: y.pools.map(
      (kg, index) => kg + sixth * (k1.pools[index]! + 2 * k2.pools[index]! + 2 * k3.pools[index]! + k4.pools[index]!),
    ),
  };
}

export interface SegmentOutcome {
  readonly vars: FlightVars;
  /** How long the segment ran: all of `dtS`, or up to the moment the first pool ran dry. */
  readonly elapsedS: number;
  /** Pools that ran dry at the end of the segment (set to exactly 0). Empty if it ran all of `dtS`. */
  readonly emptied: readonly number[];
}

/**
 * Integrates for up to `dtS`. If a pool would run dry part-way through, the
 * segment stops at that moment, so no engine thrusts on propellant that does
 * not exist; the caller re-plans the feed (an engine may move on to its next
 * tanks, or go out) and integrates the rest of the step.
 */
export function integrateSegment(y: FlightVars, params: FlightParams, dtS: number): SegmentOutcome {
  const flows = poolFlowsKgS(params, y.pools.length);
  let firstS = Infinity;
  flows.forEach((flowKgS, index) => {
    if (flowKgS > 0) firstS = Math.min(firstS, y.pools[index]! / flowKgS);
  });
  if (firstS > dtS) return { vars: rk4Step(y, params, dtS), elapsedS: dtS, emptied: [] };

  const emptied = flows.flatMap((flowKgS, index) => (flowKgS > 0 && y.pools[index]! / flowKgS === firstS ? [index] : []));
  const atBurnout = rk4Step(y, params, firstS);
  return {
    vars: { ...atBurnout, pools: atBurnout.pools.map((kg, index) => (emptied.includes(index) ? 0 : kg)) },
    elapsedS: firstS,
    emptied,
  };
}
