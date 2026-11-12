export interface RootOptions {
  /** Stop when the bracket is narrower than this (in units of x). */
  readonly tolerance?: number;
  readonly maxIterations?: number;
}

/**
 * Finds x in [lo, hi] where f(x) = 0, using Brent's method. f(lo) and f(hi)
 * must have opposite signs (or one of them must be zero); otherwise this
 * throws, because there is no bracket to search.
 *
 * Brent's method never leaves the bracket, so it cannot diverge the way
 * Newton's method can. It is the fallback for the Kepler solver and the
 * workhorse for event times.
 */
export function findRoot(
  f: (x: number) => number,
  lo: number,
  hi: number,
  options: RootOptions = {},
): number {
  const tolerance = options.tolerance ?? 1e-12;
  const maxIterations = options.maxIterations ?? 200;

  let a = lo;
  let b = hi;
  let fa = f(a);
  let fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (!(Math.sign(fa) * Math.sign(fb) < 0)) {
    throw new RangeError(
      `findRoot: no sign change between x = ${lo} (f = ${fa}) and x = ${hi} (f = ${fb}).`,
    );
  }

  let c = b;
  let fc = fb;
  let d = b - a;
  let e = d;

  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    if ((fb > 0 && fc > 0) || (fb < 0 && fc < 0)) {
      // The root is between a and b: make c the far end of the bracket.
      c = a;
      fc = fa;
      d = b - a;
      e = d;
    }
    if (Math.abs(fc) < Math.abs(fb)) {
      // Keep b as the best estimate so far.
      a = b;
      b = c;
      c = a;
      fa = fb;
      fb = fc;
      fc = fa;
    }

    const tol = 2 * Number.EPSILON * Math.abs(b) + 0.5 * tolerance;
    const half = 0.5 * (c - b);
    if (Math.abs(half) <= tol || fb === 0) return b;

    if (Math.abs(e) >= tol && Math.abs(fa) > Math.abs(fb)) {
      // Try interpolation: secant with two points, inverse quadratic with three.
      const s = fb / fa;
      let p: number;
      let q: number;
      if (a === c) {
        p = 2 * half * s;
        q = 1 - s;
      } else {
        const qa = fa / fc;
        const r = fb / fc;
        p = s * (2 * half * qa * (qa - r) - (b - a) * (r - 1));
        q = (qa - 1) * (r - 1) * (s - 1);
      }
      if (p > 0) q = -q;
      p = Math.abs(p);
      const limit = Math.min(3 * half * q - Math.abs(tol * q), Math.abs(e * q));
      if (2 * p < limit) {
        e = d;
        d = p / q;
      } else {
        // Interpolation would step too far or too slowly: bisect.
        d = half;
        e = d;
      }
    } else {
      d = half;
      e = d;
    }

    a = b;
    fa = fb;
    b += Math.abs(d) > tol ? d : half >= 0 ? tol : -tol;
    fb = f(b);
  }

  throw new Error(`findRoot: did not converge in ${maxIterations} iterations.`);
}
