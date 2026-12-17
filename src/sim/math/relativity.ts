/**
 * Milestone R: special relativity in one place, so the step, the clocks, the planner and the readouts all use the same formulas.
 * Speeds are in m/s, c is the real speed of light. "Proper velocity" u = γv (m/s) is what the relativistic step integrates: it
 * can grow without limit while v = u/√(1 + u²/c²) stays below c.
 */
import { SPEED_OF_LIGHT_MS } from './units';

const C = SPEED_OF_LIGHT_MS;
const C2 = C * C;

/**
 * The largest γ the sim holds (about 14.5 of rapidity, 14 ship years at 1 g). A speed is stored as v, and a double can only keep
 * v so close to c: past this, v would round to c itself. A push past it adds no more speed (a numerical limit, not tuning).
 */
export const MAX_GAMMA = 1e6;

/** γ for a speed (m/s). Infinity at or above c. */
export function gammaOf(speedMS: number): number {
  const beta2 = (speedMS * speedMS) / C2;
  return beta2 >= 1 ? Infinity : 1 / Math.sqrt(1 - beta2);
}

/**
 * 1 − 1/γ for a speed (m/s): how much slower a moving clock runs, per second of home time. Written as β²/(1 + √(1 − β²)) so it
 * keeps its precision at low speed (where 1 − 1/γ would cancel).
 */
export function clockLagRate(speedMS: number): number {
  const beta2 = (speedMS * speedMS) / C2;
  if (beta2 >= 1) return 1;
  return beta2 / (1 + Math.sqrt(1 - beta2));
}

/** γ from the size of a proper velocity u (m/s): √(1 + u²/c²). */
export const gammaOfProper = (properMS: number): number => Math.sqrt(1 + (properMS * properMS) / C2);

/** Velocity (x, y) → proper velocity u = γv (γ at most `MAX_GAMMA`). */
export function toProper(vx: number, vy: number): { ux: number; uy: number } {
  const gamma = Math.min(gammaOf(Math.hypot(vx, vy)), MAX_GAMMA);
  return { ux: gamma * vx, uy: gamma * vy };
}

/** Proper velocity → velocity v = u/√(1 + u²/c²): always below c. */
export function fromProper(ux: number, uy: number): { vx: number; vy: number } {
  const gamma = gammaOfProper(Math.hypot(ux, uy));
  return { vx: ux / gamma, vy: uy / gamma };
}

/** A proper velocity held to γ ≤ `MAX_GAMMA` (unchanged below it). */
export function capProper(ux: number, uy: number): { ux: number; uy: number } {
  const size = Math.hypot(ux, uy);
  const most = C * Math.sqrt(MAX_GAMMA * MAX_GAMMA - 1);
  if (size <= most) return { ux, uy };
  return { ux: (ux / size) * most, uy: (uy / size) * most };
}

/** Rapidity φ = atanh(β) of a speed (m/s). */
export const rapidityOf = (speedMS: number): number => Math.atanh(speedMS / C);

/** The speed (m/s) of a rapidity: c·tanh φ. */
export const speedOfRapidity = (rapidity: number): number => C * Math.tanh(rapidity);

/**
 * Relativistic addition of velocities: the velocity of something moving at `v` in a frame that itself moves at `frame` (both
 * relative to the same outer frame's axes). Never reaches c. For speeds far below c it is v + frame to within (v·frame)/c².
 */
export function addVelocities(frame: { x: number; y: number }, v: { x: number; y: number }): { x: number; y: number } {
  const f2 = frame.x * frame.x + frame.y * frame.y;
  if (f2 === 0) return { x: v.x, y: v.y };
  const gamma = gammaOf(Math.sqrt(f2));
  const dot = frame.x * v.x + frame.y * v.y;
  // Split v into the part along the frame's motion and the part across it.
  const alongX = (dot / f2) * frame.x;
  const alongY = (dot / f2) * frame.y;
  const scale = 1 / (1 + dot / C2);
  return {
    x: scale * (frame.x + alongX + (v.x - alongX) / gamma),
    y: scale * (frame.y + alongY + (v.y - alongY) / gamma),
  };
}

/**
 * The relativistic rocket equation: the change of rapidity a rocket gets from mass ratio m₀/m₁ with exhaust speed `exhaustMS`
 * (in the rocket's frame, far below c for every engine before Milestone A): Δφ = (v_e/c)·ln(m₀/m₁).
 */
export const rapidityGain = (exhaustMS: number, massRatio: number): number => (exhaustMS / C) * Math.log(massRatio);

/** The mass ratio m₀/m₁ a change of rapidity `deltaRapidity` needs with exhaust speed `exhaustMS`. */
/**
 * Milestone A: an exhaust at least this share of light speed is shown by its speed from rest, c·tanh((v_e/c)·ln(m₀/m₁)), not by
 * v_e·ln(m₀/m₁), which would pass c. Every engine before Milestone A is under 0.2% of c, so its readouts are unchanged.
 */
export const RELATIVISTIC_EXHAUST_SHARE = 0.01;

export const massRatioFor = (exhaustMS: number, deltaRapidity: number): number => Math.exp((deltaRapidity * C) / exhaustMS);

/**
 * Constant proper acceleration `accelMS2` from rest along a line (hyperbolic motion), reaching rapidity φ: the distance covered,
 * the ship time and the home time it takes. d = (c²/a)(cosh φ − 1), τ = (c/a)φ, t = (c/a)sinh φ.
 */
export function hyperbolicLeg(accelMS2: number, rapidity: number): { distanceM: number; shipS: number; homeS: number } {
  const scale = C / accelMS2;
  return { distanceM: C * scale * (Math.cosh(rapidity) - 1), shipS: scale * rapidity, homeS: scale * Math.sinh(rapidity) };
}

/** The rapidity hyperbolic motion at `accelMS2` reaches over `distanceM` from rest: acosh(1 + a·d/c²). */
export const rapidityOverDistance = (accelMS2: number, distanceM: number): number => Math.acosh(1 + (accelMS2 * distanceM) / C2);

export interface FlipBurnTimes {
  /** The top speed (m/s), its rapidity and γ. */
  readonly topSpeedMS: number;
  readonly topRapidity: number;
  readonly topGamma: number;
  /** Ship time and home time (s) for the whole trip: speed up, coast (if any), slow down. */
  readonly shipS: number;
  readonly homeS: number;
  /** Ship and home time (s) of the coast between the burns; 0 when there is none. */
  readonly coastShipS: number;
  readonly coastHomeS: number;
}

/**
 * A flip-and-burn trip of `distanceM` from rest to rest at proper acceleration `accelMS2`: speed up to the cruise speed (or half
 * way, whichever comes first), coast, flip and slow down. `cruiseMS` null: no coast, burn the whole way.
 */
export function flipBurnTimes(distanceM: number, accelMS2: number, cruiseMS: number | null): FlipBurnTimes {
  const halfRapidity = rapidityOverDistance(accelMS2, distanceM / 2);
  const topRapidity = cruiseMS === null ? halfRapidity : Math.min(halfRapidity, rapidityOf(cruiseMS));
  const leg = hyperbolicLeg(accelMS2, topRapidity);
  const coastM = Math.max(0, distanceM - 2 * leg.distanceM);
  const topSpeedMS = speedOfRapidity(topRapidity);
  const topGamma = Math.cosh(topRapidity);
  const coastHomeS = topSpeedMS > 0 ? coastM / topSpeedMS : 0;
  const coastShipS = coastHomeS / topGamma;
  return {
    topSpeedMS,
    topRapidity,
    topGamma,
    shipS: 2 * leg.shipS + coastShipS,
    homeS: 2 * leg.homeS + coastHomeS,
    coastShipS,
    coastHomeS,
  };
}
