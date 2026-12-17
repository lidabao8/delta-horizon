import { vlen, type Vec2 } from '../math/vec2';
import type { Body } from './system';

export interface AirState {
  readonly densityKgM3: number;
  readonly pressurePa: number;
}

const VACUUM: AirState = { densityKgM3: 0, pressurePa: 0 };

/** Height of position `r` (relative to the body's centre) above the surface. */
export const altitudeOf = (body: Body, r: Vec2): number => vlen(r) - body.radiusM;

/**
 * Air density and pressure at `altitudeM`. Both fall off exponentially with
 * the same scale height (holding steady above `thinAirFromM`), fade smoothly to zero near the top (`topFade`), and are
 * exactly zero at and above the top of the atmosphere and around a body that has none.
 */
export function airAt(body: Body, altitudeM: number): AirState {
  const atmosphere = body.atmosphere;
  if (!atmosphere || altitudeM >= atmosphere.topAltitudeM) return VACUUM;
  // Below the surface (which a vessel should never be) the air stays at sea-level values. A gas giant (Milestone F) has no
  // surface there: its air keeps thickening down to its floor.
  const lowestM = body.gasGiant ? -body.gasGiant.floorDepthM : 0;
  // Above `thinAirFromM` the air holds at its density there, up to the top (thin upper air that slowly drags on a skimming orbit).
  const heightM = Math.min(Math.max(altitudeM, lowestM), atmosphere.thinAirFromM ?? Infinity);
  const falloff = Math.exp(-heightM / atmosphere.scaleHeightM) * topFade(atmosphere, altitudeM);
  return {
    densityKgM3: atmosphere.seaLevelDensityKgM3 * falloff,
    pressurePa: atmosphere.seaLevelPressurePa * falloff,
  };
}

/**
 * 2026-12-17: the air thins smoothly to nothing at the top instead of stopping there (a step in drag, heat and the aero
 * effects as a vessel crossed it). It holds full strength up to `fadeFromM` (halfway up the thin layer, or 90% of the way
 * to the top without one), then fades with a smoothstep to exactly zero at the top.
 */
export function topFade(atmosphere: NonNullable<Body['atmosphere']>, altitudeM: number): number {
  const topM = atmosphere.topAltitudeM;
  const fromM = atmosphere.thinAirFromM !== undefined ? (atmosphere.thinAirFromM + topM) / 2 : topM * 0.9;
  if (altitudeM <= fromM) return 1;
  if (altitudeM >= topM) return 0;
  const t = (altitudeM - fromM) / (topM - fromM);
  return 1 - t * t * (3 - 2 * t);
}

/** True at altitudes inside the body's atmosphere. */
export const inAtmosphere = (body: Body, altitudeM: number): boolean =>
  body.atmosphere !== null && altitudeM < body.atmosphere.topAltitudeM;

/** Air temperature (K) at `altitudeM`, or null where there is no air or no temperature data. */
export function temperatureAt(body: Body, altitudeM: number): number | null {
  const atmosphere = body.atmosphere;
  if (!atmosphere?.temperature || altitudeM >= atmosphere.topAltitudeM) return null;
  const { seaLevelK, lapseKPerM, minK } = atmosphere.temperature;
  return Math.max(minK, seaLevelK - lapseKPerM * Math.max(altitudeM, 0));
}

const AIR_GAMMA_R = 1.4 * 287;

/** Speed of sound (m/s) at `altitudeM`, or null where it is not defined. */
export function speedOfSoundAt(body: Body, altitudeM: number): number | null {
  const kelvin = temperatureAt(body, altitudeM);
  return kelvin === null ? null : Math.sqrt(AIR_GAMMA_R * kelvin);
}

/** A drag multiplier curve of Mach number (`tuning.transonicDrag`). */
export interface MachCurve {
  readonly mach: readonly number[];
  readonly multiplier: readonly number[];
}

/** The curve's multiplier at `mach`: linear between points, flat beyond the ends. */
export function machMultiplier(curve: MachCurve, mach: number): number {
  const last = curve.mach.length - 1;
  if (mach <= curve.mach[0]!) return curve.multiplier[0]!;
  if (mach >= curve.mach[last]!) return curve.multiplier[last]!;
  let at = 1;
  while (curve.mach[at]! < mach) at += 1;
  const t = (mach - curve.mach[at - 1]!) / (curve.mach[at]! - curve.mach[at - 1]!);
  return curve.multiplier[at - 1]! + t * (curve.multiplier[at]! - curve.multiplier[at - 1]!);
}

/**
 * Mach number and dynamic pressure for air moving at `speedMS` past a vessel at `altitudeM`. One helper for the sim
 * and the HUD, so the readouts cannot drift from the forces.
 */
export function airFlow(body: Body, altitudeM: number, speedMS: number): { machNumber: number | null; dynamicPressurePa: number } {
  const sound = speedOfSoundAt(body, altitudeM);
  return {
    machNumber: sound === null ? null : speedMS / sound,
    dynamicPressurePa: 0.5 * airAt(body, altitudeM).densityKgM3 * speedMS * speedMS,
  };
}
