import { wrapPi } from '../math/angles';
import { findRoot } from '../math/roots';

/** Orbits this close to e = 1 use the parabolic formula. */
const PARABOLIC_BAND = 1e-9;

/**
 * Time since periapsis (negative before it) at true anomaly `nuRad`, for a
 * conic with semi-latus rectum `p` and eccentricity `e`. For an ellipse the
 * result is in (−T/2, T/2].
 */
export function timeSincePeriapsis(pM: number, e: number, mu: number, nuRad: number): number {
  if (Math.abs(e - 1) < PARABOLIC_BAND) {
    // Barker's equation.
    const d = Math.tan(nuRad / 2);
    return 0.5 * Math.sqrt(pM ** 3 / mu) * (d + d ** 3 / 3);
  }
  const a = pM / (1 - e * e);
  if (e < 1) {
    const eccentricAnomaly =
      2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nuRad / 2), Math.sqrt(1 + e) * Math.cos(nuRad / 2));
    const meanAnomaly = eccentricAnomaly - e * Math.sin(eccentricAnomaly);
    return meanAnomaly / Math.sqrt(mu / a ** 3);
  }
  const hyperbolicAnomaly = 2 * Math.atanh(Math.sqrt((e - 1) / (e + 1)) * Math.tan(nuRad / 2));
  const meanAnomaly = e * Math.sinh(hyperbolicAnomaly) - hyperbolicAnomaly;
  return meanAnomaly / Math.sqrt(mu / (-a) ** 3);
}

/** True anomaly of an ellipse (e < 1) at mean anomaly `meanAnomalyRad`, in (−π, π]. */
export function trueAnomalyFromMean(e: number, meanAnomalyRad: number): number {
  const m = wrapPi(meanAnomalyRad);
  // E − e·sin E − M changes sign across [M − e, M + e].
  const eccentricAnomaly =
    e === 0 ? m : findRoot((x) => x - e * Math.sin(x) - m, m - e, m + e, { tolerance: 0 });
  return (
    2 *
    Math.atan2(
      Math.sqrt(1 + e) * Math.sin(eccentricAnomaly / 2),
      Math.sqrt(1 - e) * Math.cos(eccentricAnomaly / 2),
    )
  );
}

/** The largest true anomaly a hyperbola (e > 1) can reach: the direction of its asymptote. */
export const asymptoteTrueAnomaly = (e: number): number => Math.acos(-1 / e);
