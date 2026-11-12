import { flightDerivative, propellantFlowKgS, type FlightParams, type FlightVars } from './forces';

/** y + k·h, component by component. */
const advance = (y: FlightVars, k: FlightVars, h: number): FlightVars => ({
  rx: y.rx + k.rx * h,
  ry: y.ry + k.ry * h,
  vx: y.vx + k.vx * h,
  vy: y.vy + k.vy * h,
  angleRad: y.angleRad + k.angleRad * h,
  angularRateRadS: y.angularRateRadS + k.angularRateRadS * h,
  feedPropellantKg: y.feedPropellantKg + k.feedPropellantKg * h,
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
    feedPropellantKg:
      y.feedPropellantKg +
      sixth * (k1.feedPropellantKg + 2 * k2.feedPropellantKg + 2 * k3.feedPropellantKg + k4.feedPropellantKg),
  };
}

export interface StepOutcome {
  readonly vars: FlightVars;
  /** Seconds into the step at which the engine ran dry, or null if it did not. */
  readonly burnoutAfterS: number | null;
}

/**
 * Integrates one step. If the engine would run out of propellant part-way
 * through, the step is split at that moment: thrust up to it, none after it.
 * Without the split the last step of a burn would thrust on propellant that
 * does not exist.
 */
export function integrateStep(y: FlightVars, params: FlightParams, dtS: number): StepOutcome {
  const flowKgS = propellantFlowKgS(params);
  if (flowKgS <= 0) return { vars: rk4Step(y, params, dtS), burnoutAfterS: null };

  const coasting: FlightParams = { ...params, engine: null };
  if (y.feedPropellantKg <= 0) return { vars: rk4Step(y, coasting, dtS), burnoutAfterS: 0 };

  const burnoutAfterS = y.feedPropellantKg / flowKgS;
  if (burnoutAfterS > dtS) return { vars: rk4Step(y, params, dtS), burnoutAfterS: null };

  const atBurnout: FlightVars = { ...rk4Step(y, params, burnoutAfterS), feedPropellantKg: 0 };
  return { vars: rk4Step(atBurnout, coasting, dtS - burnoutAfterS), burnoutAfterS };
}
