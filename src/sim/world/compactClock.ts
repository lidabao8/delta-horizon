/**
 * Milestone T: how far a clock on a Kepler arc near a compact body falls behind home time (`docs/milestone-t.md` 1.3). The rate
 * depends only on r and the speed, both set by where the vessel is on its conic, so the lag is integrated over the eccentric
 * (or hyperbolic) anomaly rather than over time: a tick in deep warp can cross many tight orbits, and the samples stay spread
 * evenly round the orbit, close together where the vessel is fast and low. Whole orbits are counted once each.
 */
import { compactLagRate } from '../math/gravDilation';
import { propagateKepler, type StateVector } from '../orbit/kepler';

const TWO_PI = 2 * Math.PI;

/** Samples round a whole orbit (trapezoid, exact for a periodic integrand to many digits) and along a part of one (Simpson). */
function samplesFor(e: number): number {
  const n = 64 + Math.ceil(16 / Math.max(1e-3, 1 - e));
  return Math.min(4096, n + (n % 2));
}

/** Kepler's equation for an ellipse, M = E − e sin E, solved for E (Newton's method from a safe start). */
function eccentricFromMean(e: number, meanRad: number): number {
  let E = e > 0.8 ? Math.PI * Math.sign(meanRad || 1) : meanRad;
  for (let i = 0; i < 50; i += 1) {
    const f = E - e * Math.sin(E) - meanRad;
    const step = f / (1 - e * Math.cos(E));
    E -= step;
    if (Math.abs(step) < 1e-14 * Math.max(1, Math.abs(E))) break;
  }
  return E;
}

/** M = e sinh F − F for a hyperbola, solved for F. */
function hyperbolicFromMean(e: number, meanRad: number): number {
  let F = Math.asinh(meanRad / e);
  for (let i = 0; i < 80; i += 1) {
    const f = e * Math.sinh(F) - F - meanRad;
    const step = f / (e * Math.cosh(F) - 1);
    F -= step;
    if (Math.abs(step) < 1e-14 * Math.max(1, Math.abs(F))) break;
  }
  return F;
}

/** Simpson's rule for `f` over [a, b] with `n` (even) intervals. */
function simpson(f: (x: number) => number, a: number, b: number, n: number): number {
  if (!(b > a)) return 0;
  const h = (b - a) / n;
  let sum = f(a) + f(b);
  for (let i = 1; i < n; i += 1) sum += (i % 2 === 1 ? 4 : 2) * f(a + i * h);
  return (sum * h) / 3;
}

/**
 * Lag (s) a vessel gains over `dtS` home seconds from `state` (relative to a compact body with parameter `mu` and Schwarzschild
 * radius `rsM`), coasting on its conic. The state velocity is the proper velocity (1.4).
 */
export function compactArcLagS(state: StateVector, mu: number, rsM: number, dtS: number): number {
  if (!(dtS > 0)) return 0;
  const r = Math.hypot(state.r.x, state.r.y);
  const v2 = state.v.x * state.v.x + state.v.y * state.v.y;
  const rate = (radiusM: number, speed2: number): number => compactLagRate(radiusM, Math.sqrt(Math.max(0, speed2)), rsM);
  const energy = v2 / 2 - mu / r;
  const rv = state.r.x * state.v.x + state.r.y * state.v.y;
  const h = state.r.x * state.v.y - state.r.y * state.v.x;
  const e = Math.sqrt(Math.max(0, 1 + (2 * energy * h * h) / (mu * mu)));

  // A circle: the rate never changes.
  if (e < 1e-9) return rate(r, v2) * dtS;

  // Close to a parabola (or a straight fall) the anomalies lose their precision: sample in time instead.
  if (Math.abs(1 - e) < 1e-4 || !(Math.abs(energy) > 0)) {
    const n = 256;
    return simpson((t) => {
      const at = t === 0 ? state : propagateKepler(state, mu, t);
      const rr = Math.hypot(at.r.x, at.r.y);
      return rate(rr, at.v.x * at.v.x + at.v.y * at.v.y);
    }, 0, dtS, n);
  }

  if (energy < 0) {
    const a = -mu / (2 * energy);
    const meanMotion = Math.sqrt(mu / (a * a * a));
    const E1 = Math.atan2(rv / Math.sqrt(mu * a), 1 - r / a);
    const M1 = E1 - e * Math.sin(E1);
    const lagPerE = (E: number): number => {
      const rr = a * (1 - e * Math.cos(E));
      return rate(rr, mu * (2 / rr - 1 / a)) * ((1 - e * Math.cos(E)) / meanMotion);
    };
    const n = samplesFor(e);
    const turns = Math.floor((meanMotion * dtS) / TWO_PI);
    let lag = 0;
    if (turns > 0) {
      let whole = 0;
      for (let i = 0; i < n; i += 1) whole += lagPerE((i / n) * TWO_PI);
      lag += turns * whole * (TWO_PI / n);
    }
    const restRad = meanMotion * dtS - turns * TWO_PI;
    let E2 = eccentricFromMean(e, M1 + restRad);
    // Unwrapped so that E2 follows E1 by less than one turn.
    const target = M1 + restRad;
    E2 += TWO_PI * Math.round((target - (E2 - e * Math.sin(E2))) / TWO_PI);
    while (E2 < E1) E2 += TWO_PI;
    while (E2 - E1 > TWO_PI) E2 -= TWO_PI;
    return lag + simpson(lagPerE, E1, E2, n);
  }

  // A hyperbola.
  const aAbs = mu / (2 * energy);
  const meanMotion = Math.sqrt(mu / (aAbs * aAbs * aAbs));
  const F1 = Math.asinh(rv / (e * Math.sqrt(mu * aAbs)));
  const M1 = e * Math.sinh(F1) - F1;
  const F2 = hyperbolicFromMean(e, M1 + meanMotion * dtS);
  const lagPerF = (F: number): number => {
    const rr = aAbs * (e * Math.cosh(F) - 1);
    return rate(rr, mu * (2 / rr + 1 / aAbs)) * ((e * Math.cosh(F) - 1) / meanMotion);
  };
  const steps = Math.min(4096, Math.max(samplesFor(Math.min(e, 0.999)), 2 * Math.ceil((F2 - F1) / 0.05)));
  return simpson(lagPerF, F1, F2, steps + (steps % 2));
}
