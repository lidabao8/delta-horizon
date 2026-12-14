/**
 * Milestone R (plan section 1.8): how the sky looks from a ship moving at a good share of the speed of light. Pure math, used per
 * star point by `stars.ts` (the background stars) and by `farStars.ts` (the other stars), rather than by a full-screen filter.
 *
 * - Aberration: a star at angle θ from the direction of motion is seen at θ′, with cos θ′ = (cos θ + β)/(1 + β cos θ), so the
 *   stars crowd toward the front.
 * - Doppler: D = 1/(γ(1 − β cos θ′)) scales each star's color temperature (T × D) and its brightness (by D⁴); ahead turns blue
 *   and bright, behind red and faint.
 *
 * Below the relativity threshold the flight scene passes no motion, and the sky is drawn exactly as before.
 */

/** The ship's motion as the sky sees it: its direction (rad, the sky's non-rotating y-up frame) and β = v/c (0 to below 1). */
export interface SkyMotion {
  readonly directionRad: number;
  readonly beta: number;
}

/** The angle from the direction of motion at which a star `thetaRad` off it is seen (both 0 to π), for speed `beta`. */
export function aberratedAngle(thetaRad: number, beta: number): number {
  if (beta === 0) return thetaRad;
  const c = Math.cos(thetaRad);
  return Math.acos(Math.min(1, Math.max(-1, (c + beta) / (1 + beta * c))));
}

/** The Doppler factor of a star seen `seenAngleRad` from the direction of motion: above 1 ahead (bluer), below 1 behind (redder). */
export function dopplerFactor(seenAngleRad: number, beta: number): number {
  if (beta === 0) return 1;
  const gamma = 1 / Math.sqrt(1 - beta * beta);
  return 1 / (gamma * (1 - beta * Math.cos(seenAngleRad)));
}

/** Where a star in direction `directionRad` (the sky's frame) is seen, and its Doppler factor, for a ship moving as `motion`. */
export function seenFromShip(directionRad: number, motion: SkyMotion): { directionRad: number; doppler: number } {
  // The signed angle from the direction of motion, in −π to π, so the star stays on its own side of the line of motion.
  let off = directionRad - motion.directionRad;
  off = Math.atan2(Math.sin(off), Math.cos(off));
  const seen = aberratedAngle(Math.abs(off), motion.beta);
  return { directionRad: motion.directionRad + Math.sign(off || 1) * seen, doppler: dopplerFactor(seen, motion.beta) };
}

/**
 * The tint (each channel 0 to 1) that turns a star's color at rest into its color at `doppler`: its blackbody hue at T × D over its
 * hue at T, scaled so the brightest channel is 1. At D = 1 it is exactly [1, 1, 1], so the sky does not jump at the threshold.
 */
export function dopplerTint(temperatureK: number, doppler: number, hue: (temperatureK: number) => readonly number[]): [number, number, number] {
  if (doppler === 1) return [1, 1, 1];
  const rest = hue(temperatureK);
  const seen = hue(temperatureK * doppler);
  const ratio = [0, 1, 2].map((i) => seen[i]! / Math.max(1, rest[i]!));
  const top = Math.max(...ratio, 1e-9);
  return ratio.map((r) => r / top) as [number, number, number];
}

/** A 0xRRGGBB color multiplied by a tint. */
export function tintColor(color: number, tint: readonly number[]): number {
  const r = Math.round(((color >> 16) & 0xff) * tint[0]!);
  const g = Math.round(((color >> 8) & 0xff) * tint[1]!);
  const b = Math.round((color & 0xff) * tint[2]!);
  return (r << 16) | (g << 8) | b;
}
