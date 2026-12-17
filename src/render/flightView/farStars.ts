/**
 * Milestone N: the other stars in the flight view's sky, as fixed colored points in their real direction (they are far too far
 * for parallax). From Gloam, Halcyon is a bright yellow point; from Cradle, Cinder a faint red one. Pure numbers; `stars.ts` draws.
 */
import { LIGHT_YEAR_M } from '../../sim/math/units';
import { blackbodyHue } from '../blackbody';
import { seenFromShip, skyBrightness, skyColorDoppler, type SkyMotion } from './aberration';

export interface FarStar {
  /** Direction from the vessel (rad, the non-rotating frame, y up). */
  readonly directionRad: number;
  readonly color: number;
  /** Dot radius (px) and alpha. */
  readonly radiusPx: number;
  readonly alpha: number;
}

/** How a star looks from `distanceM` away: brighter the more luminous and the nearer (by the log of its apparent brightness). */
export function farStarLook(luminosity: number, distanceM: number): { radiusPx: number; alpha: number } {
  const ly = Math.max(1e-3, distanceM / LIGHT_YEAR_M);
  // Apparent brightness against Halcyon seen from one light-year: 0 at 1, +1 per tenfold brighter.
  const magnitude = Math.log10(Math.max(1e-12, luminosity / (ly * ly)));
  const t = Math.min(1, Math.max(0, (magnitude + 3) / 4));
  return { radiusPx: 1.1 + 2.4 * t, alpha: 0.45 + 0.55 * t };
}

/** A star's point color: its blackbody hue, a little lighter (a point of light looks paler than its surface). */
export function farStarColor(temperatureK: number): number {
  const [r, g, b] = blackbodyHue(temperatureK);
  const mix = (v: number): number => Math.round(v + (255 - v) * 0.2);
  return (mix(r) << 16) | (mix(g) << 8) | mix(b);
}

/**
 * The tint a star's light gives a vessel's lit faces: its blackbody hue against Halcyon's (so Halcyon's light stays exactly white,
 * [1, 1, 1], and a cooler star's is warmer), each channel at most 1.
 */
export function starLightTint(temperatureK: number, referenceK = 5_800): [number, number, number] {
  const hue = blackbodyHue(temperatureK);
  const reference = blackbodyHue(referenceK);
  return [0, 1, 2].map((i) => Math.min(1, hue[i]! / Math.max(1, reference[i]!))) as [number, number, number];
}

/**
 * Milestone R: a star as seen from the vessel. With no `motion` (below the relativity threshold) it is exactly Milestone N's point.
 * Moving, its direction is aberrated toward the front, and its color and brightness shifted as the background stars are
 * (`skyColorDoppler`, `skyBrightness`).
 */
export function seenFarStar(directionRad: number, distanceM: number, luminosity: number, temperatureK: number, motion: SkyMotion | null): FarStar {
  if (motion === null) return { directionRad, color: farStarColor(temperatureK), ...farStarLook(luminosity, distanceM) };
  const seen = seenFromShip(directionRad, motion);
  return {
    directionRad: seen.directionRad,
    color: farStarColor(temperatureK * skyColorDoppler(seen.doppler)),
    ...farStarLook(luminosity * skyBrightness(seen.doppler), distanceM),
  };
}
