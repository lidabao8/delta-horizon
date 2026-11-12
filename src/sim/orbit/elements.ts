import { TWO_PI, wrapPi } from '../math/angles';
import { vangle, vcross, vdot, vlen, vlenSq, vrot, type Vec2 } from '../math/vec2';
import { timeSincePeriapsis } from './anomaly';
import type { StateVector } from './kepler';

/** Below this eccentricity an orbit has no meaningful periapsis direction. */
const CIRCULAR_BELOW = 1e-9;

/** The size, shape and orientation of a conic. Enough to place a point on it at any true anomaly. */
export interface ConicShape {
  readonly mu: number;
  /** p = h²/μ. Unlike the semi-major axis it is finite for every conic. */
  readonly semiLatusRectumM: number;
  readonly eccentricity: number;
  /** Direction of periapsis, counter-clockwise from +x. */
  readonly argPeriapsisRad: number;
  /** +1 if the orbit runs counter-clockwise, −1 if clockwise. */
  readonly direction: 1 | -1;
}

/**
 * Classical elements of a 2D orbit. These are for display and for geometry;
 * the sim propagates state vectors, never elements.
 */
export interface OrbitElements extends ConicShape {
  /** Specific angular momentum, signed: positive is counter-clockwise. */
  readonly angularMomentum: number;
  /** Specific orbital energy v²/2 − μ/r. Negative for a closed orbit. */
  readonly energy: number;
  /** Negative for a hyperbola, infinite for a parabola. */
  readonly semiMajorAxisM: number;
  /** Angle from periapsis to the current position, measured in the direction of motion, in (−π, π]. */
  readonly trueAnomalyRad: number;
  readonly periapsisRadiusM: number;
  /** Infinite for an open orbit. */
  readonly apoapsisRadiusM: number;
  /** Infinite for an open orbit. */
  readonly periodS: number;
}

export function elementsFromState(state: StateVector, mu: number): OrbitElements {
  const { r, v } = state;
  const rLen = vlen(r);
  const vSq = vlenSq(v);
  const angularMomentum = vcross(r, v);
  const direction = angularMomentum >= 0 ? 1 : -1;
  const energy = vSq / 2 - mu / rLen;

  const rDotV = vdot(r, v);
  const eccentricityVector: Vec2 = {
    x: ((vSq - mu / rLen) * r.x - rDotV * v.x) / mu,
    y: ((vSq - mu / rLen) * r.y - rDotV * v.y) / mu,
  };
  const eccentricity = vlen(eccentricityVector);
  const circular = eccentricity < CIRCULAR_BELOW;
  // A circle has no periapsis, so measure from where the vessel is now.
  const argPeriapsisRad = circular ? vangle(r) : vangle(eccentricityVector);
  const trueAnomalyRad = circular ? 0 : wrapPi(direction * (vangle(r) - argPeriapsisRad));

  const semiLatusRectumM = (angularMomentum * angularMomentum) / mu;
  const closed = eccentricity < 1 && energy < 0;
  const semiMajorAxisM = -mu / (2 * energy);

  return {
    mu,
    semiLatusRectumM,
    eccentricity,
    argPeriapsisRad,
    direction,
    angularMomentum,
    energy,
    semiMajorAxisM,
    trueAnomalyRad,
    periapsisRadiusM: semiLatusRectumM / (1 + eccentricity),
    apoapsisRadiusM: closed ? semiLatusRectumM / (1 - eccentricity) : Infinity,
    periodS: closed ? TWO_PI * Math.sqrt(semiMajorAxisM ** 3 / mu) : Infinity,
  };
}

/** Distance from the focus at true anomaly `nuRad`. */
export const radiusAtTrueAnomaly = (shape: ConicShape, nuRad: number): number =>
  shape.semiLatusRectumM / (1 + shape.eccentricity * Math.cos(nuRad));

/** Position on the conic at true anomaly `nuRad`. */
export function positionAtTrueAnomaly(shape: ConicShape, nuRad: number): Vec2 {
  const radius = radiusAtTrueAnomaly(shape, nuRad);
  const angle = shape.argPeriapsisRad + shape.direction * nuRad;
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
}

/** Position and velocity on the conic at true anomaly `nuRad`. */
export function stateAtTrueAnomaly(shape: ConicShape, nuRad: number): StateVector {
  const { mu, semiLatusRectumM: p, eccentricity: e, direction } = shape;
  const speedScale = Math.sqrt(mu / p);
  // Perifocal axes: x toward periapsis, y a quarter turn ahead along the motion.
  const velocity: Vec2 = {
    x: -speedScale * Math.sin(nuRad),
    y: direction * speedScale * (e + Math.cos(nuRad)),
  };
  return {
    r: positionAtTrueAnomaly(shape, nuRad),
    v: vrot(velocity, shape.argPeriapsisRad),
  };
}

/** Semi-latus rectum from the semi-major axis and eccentricity of a closed orbit. */
export const semiLatusRectum = (semiMajorAxisM: number, eccentricity: number): number =>
  semiMajorAxisM * (1 - eccentricity * eccentricity);

/**
 * Seconds until the next periapsis passage, or null for an open orbit that
 * has already passed it.
 */
export function timeToPeriapsis(elements: OrbitElements): number | null {
  const sincePeriapsisS = timeSincePeriapsis(
    elements.semiLatusRectumM,
    elements.eccentricity,
    elements.mu,
    elements.trueAnomalyRad,
  );
  if (sincePeriapsisS <= 0) return -sincePeriapsisS;
  return Number.isFinite(elements.periodS) ? elements.periodS - sincePeriapsisS : null;
}

/** Seconds until the next apoapsis passage, or null for an open orbit, which has none. */
export function timeToApoapsis(elements: OrbitElements): number | null {
  if (!Number.isFinite(elements.periodS)) return null;
  const sincePeriapsisS = timeSincePeriapsis(
    elements.semiLatusRectumM,
    elements.eccentricity,
    elements.mu,
    elements.trueAnomalyRad,
  );
  const untilS = elements.periodS / 2 - sincePeriapsisS;
  return untilS >= 0 ? untilS : untilS + elements.periodS;
}
