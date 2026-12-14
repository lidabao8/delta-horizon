import { TWO_PI } from '../math/angles';
import { findRoot } from '../math/roots';
import { vaddScaled, vdot, vlen, vlenSq, vscale, type Vec2 } from '../math/vec2';

/** Position and velocity relative to the parent body's centre, in non-rotating axes. */
export interface StateVector {
  readonly r: Vec2;
  readonly v: Vec2;
}

/** Below this |z| the Stumpff functions use their power series. */
const SERIES_BELOW = 0.01;

/** Stumpff function C(z) = (1 − cos √z) / z, continued through z ≤ 0. */
export function stumpffC(z: number): number {
  if (Math.abs(z) < SERIES_BELOW) {
    return 1 / 2 - z * (1 / 24 - z * (1 / 720 - z * (1 / 40320 - z / 3628800)));
  }
  // The half-angle forms avoid the cancellation in 1 − cos and cosh − 1.
  if (z > 0) {
    const s = Math.sin(Math.sqrt(z) / 2);
    return (2 * s * s) / z;
  }
  const s = Math.sinh(Math.sqrt(-z) / 2);
  return (2 * s * s) / -z;
}

/** Stumpff function S(z) = (√z − sin √z) / √z³, continued through z ≤ 0. */
export function stumpffS(z: number): number {
  if (Math.abs(z) < SERIES_BELOW) {
    return 1 / 6 - z * (1 / 120 - z * (1 / 5040 - z * (1 / 362880 - z / 39916800)));
  }
  if (z > 0) {
    const root = Math.sqrt(z);
    return (root - Math.sin(root)) / (root * z);
  }
  const root = Math.sqrt(-z);
  return (Math.sinh(root) - root) / (root * -z);
}

const NEWTON_MAX_ITERATIONS = 50;
/** Newton converges quadratically, so a step this small means the result is at rounding error. */
const NEWTON_STEP_TOLERANCE = 1e-11;

/**
 * Advances a two-body orbit by `dtS` seconds (which may be negative) using
 * universal variables, so ellipses, parabolas and hyperbolas share one path.
 * A zero `dtS` returns the input state untouched, bit for bit. With `mu` zero
 * (Milestone N, the Neighborhood) the path is the straight line r + v·dt.
 */
export const propagateKepler = (state: StateVector, mu: number, dtS: number): StateVector =>
  propagate(state, mu, dtS, 'newton');

/**
 * The same propagation using only the bracketed solver. The game never needs
 * to call this; it exists so tests can check the fallback path directly.
 */
export const propagateKeplerBracketed = (state: StateVector, mu: number, dtS: number): StateVector =>
  propagate(state, mu, dtS, 'bracketed');

function propagate(
  state: StateVector,
  mu: number,
  dtS: number,
  solver: 'newton' | 'bracketed',
): StateVector {
  if (dtS === 0) return state;
  // Milestone N: no gravity (the space between the stars) is a straight line. No caller before it passed μ = 0.
  if (mu === 0) return { r: vaddScaled(state.r, state.v, dtS), v: state.v };

  const r0 = vlen(state.r);
  const sqrtMu = Math.sqrt(mu);
  const radialSpeed0 = vdot(state.r, state.v) / r0;
  const alpha = 2 / r0 - vlenSq(state.v) / mu; // 1 / semi-major axis

  let dt = dtS;
  if (alpha > 0) {
    // Closed orbit: only the part of dt beyond whole periods matters.
    const periodS = TWO_PI / (sqrtMu * alpha ** 1.5);
    if (Number.isFinite(periodS) && Math.abs(dt) > periodS / 2) {
      dt -= periodS * Math.round(dt / periodS);
      if (dt === 0) return state;
    }
  }

  const a1 = (r0 * radialSpeed0) / sqrtMu;
  const a2 = 1 - alpha * r0;
  const target = sqrtMu * dt;

  const universalKepler = (chi: number): number => {
    const z = alpha * chi * chi;
    return a1 * chi * chi * stumpffC(z) + a2 * chi ** 3 * stumpffS(z) + r0 * chi - target;
  };

  let chi = initialGuess(alpha, sqrtMu, dt, r0, radialSpeed0, mu);
  let converged = false;
  for (let i = 0; solver === 'newton' && i < NEWTON_MAX_ITERATIONS; i += 1) {
    const z = alpha * chi * chi;
    const c = stumpffC(z);
    const s = stumpffS(z);
    const value = a1 * chi * chi * c + a2 * chi ** 3 * s + r0 * chi - target;
    // The derivative is the orbital radius at chi, so it is always positive.
    const slope = a1 * chi * (1 - z * s) + a2 * chi * chi * c + r0;
    const step = value / slope;
    chi -= step;
    if (!Number.isFinite(chi)) break;
    if (Math.abs(step) <= NEWTON_STEP_TOLERANCE * Math.abs(chi)) {
      converged = true;
      break;
    }
  }
  if (!converged) chi = solveBracketed(universalKepler, dt, r0);

  const z = alpha * chi * chi;
  const c = stumpffC(z);
  const s = stumpffS(z);
  const f = 1 - ((chi * chi) / r0) * c;
  const g = dt - (chi ** 3 * s) / sqrtMu;
  const r = vaddScaled(vscale(state.r, f), state.v, g);
  const rLen = vlen(r);
  const fDot = (sqrtMu / (rLen * r0)) * (alpha * chi ** 3 * s - chi);
  const gDot = 1 - ((chi * chi) / rLen) * c;
  const v = vaddScaled(vscale(state.r, fDot), state.v, gDot);
  return { r, v };
}

function initialGuess(
  alpha: number,
  sqrtMu: number,
  dt: number,
  r0: number,
  radialSpeed0: number,
  mu: number,
): number {
  const linear = sqrtMu * Math.abs(alpha) * dt;
  if (alpha >= 0) return linear;

  // Hyperbola: chi grows like log(dt), so the linear guess overshoots badly
  // for long coasts. Use the asymptotic form when it is usable and smaller.
  const sign = dt > 0 ? 1 : -1;
  const a = 1 / alpha;
  const argument =
    (-2 * mu * alpha * dt) / (r0 * radialSpeed0 + sign * Math.sqrt(-mu * a) * (1 - r0 * alpha));
  const asymptotic = sign * Math.sqrt(-a) * Math.log(argument);
  if (Number.isFinite(asymptotic) && asymptotic * sign > 0 && Math.abs(asymptotic) < Math.abs(linear)) {
    return asymptotic;
  }
  return linear;
}

/**
 * The fallback when Newton's method fails. The universal Kepler function
 * rises steadily with chi and has the sign of −dt at chi = 0, so the root is
 * found by widening a bracket away from zero and handing it to Brent's method.
 */
function solveBracketed(universalKepler: (chi: number) => number, dt: number, r0: number): number {
  const sign = dt > 0 ? 1 : -1;
  let far = sign * Math.sqrt(r0);
  for (let i = 0; i < 200; i += 1) {
    if (universalKepler(far) * sign > 0) {
      return findRoot(universalKepler, 0, far, { tolerance: 0 });
    }
    far *= 2;
  }
  // Milestone N (2026-12-13): only reached where the search above fails, so every orbit it solves keeps its exact result.
  const found = bracketBelowOverflow(universalKepler, sign, Math.sqrt(r0));
  if (found !== null) return found;
  throw new Error('propagateKepler: could not bracket the solution.');
}

/**
 * The fallback's fallback (Milestone N). On a very fast hyperbola round a light body (2,000 km/s past a red dwarf) the root is a
 * tiny chi, while the search above starts at √r0, where the hyperbolic functions already overflow (NaN), and only widens.
 * Here the search first shrinks until the function is finite, then widens, bisecting between the last finite point and the first
 * that overflows, until the sign changes; Brent's method then solves inside that bracket.
 */
function bracketBelowOverflow(universalKepler: (chi: number) => number, sign: number, start: number): number | null {
  let far = sign * start;
  for (let i = 0; i < 2000 && !Number.isFinite(universalKepler(far)); i += 1) far /= 2;
  if (!Number.isFinite(universalKepler(far))) return null;
  let low = 0;
  for (let i = 0; i < 4000; i += 1) {
    const value = universalKepler(far);
    if (Number.isFinite(value)) {
      if (value * sign > 0) return findRoot(universalKepler, low, far, { tolerance: 0 });
      low = far;
      far *= 2;
    } else {
      far = (low + far) / 2;
    }
  }
  return null;
}
