/**
 * Milestone R (plan section 1.8): how the sky looks from a ship moving at a good share of the speed of light. Pure math, used per
 * star point by `stars.ts` (the background stars) and by `farStars.ts` (the other stars), rather than by a full-screen filter.
 *
 * - Aberration: a star at angle θ from the direction of motion is seen at θ′, with cos θ′ = (cos θ + β)/(1 + β cos θ), so the
 *   stars crowd toward the front.
 * - Doppler: D = 1/(γ(1 − β cos θ′)); ahead turns blue and bright, behind red and dimmer. The sky draws it more strongly than the
 *   real law (see `skyColorDoppler` and `skyBrightness`), so the shift is plain to see.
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

/**
 * How the game draws the shifted sky (2026-12-17, the user: "Cant see redshifted stars when near lightspeed"). Gameplay before
 * realism: with the real laws the stars behind fade by D⁴ until they drop out, and a real redshift only warms a hot star a little,
 * so the back of the sky went black. The color shift uses D² in place of D (twice as strong in temperature, so a star behind turns
 * clearly orange to red and one ahead clearly blue), and a star behind never dims below `SKY_DIM_FLOOR` of its brightness at rest.
 * Both are smooth in D, with no step, and exactly 1 at D = 1. Aberration (where each star is seen) is unchanged.
 */
export const SKY_COLOR_SHIFT_POWER = 2;
export const SKY_DIM_FLOOR = 0.45;
/** At most this much brighter ahead. */
const SKY_BRIGHT_CAP = 6;

/** The Doppler factor the sky's colors are drawn with: D to the power `SKY_COLOR_SHIFT_POWER`. */
export function skyColorDoppler(doppler: number): number {
  return doppler ** SKY_COLOR_SHIFT_POWER;
}

/** How much brighter (above 1) or dimmer (below 1) a star is drawn at Doppler factor D: D² ahead, at least the floor behind. */
export function skyBrightness(doppler: number): number {
  const d2 = doppler * doppler;
  return doppler >= 1 ? Math.min(SKY_BRIGHT_CAP, d2) : SKY_DIM_FLOOR + (1 - SKY_DIM_FLOOR) * d2;
}

/** A 0xRRGGBB color multiplied by a tint. */
export function tintColor(color: number, tint: readonly number[]): number {
  const r = Math.round(((color >> 16) & 0xff) * tint[0]!);
  const g = Math.round(((color >> 8) & 0xff) * tint[1]!);
  const b = Math.round((color & 0xff) * tint[2]!);
  return (r << 16) | (g << 8) | b;
}
