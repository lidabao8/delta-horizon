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
 * the same scale height, and are exactly zero at and above the top of the
 * atmosphere and around a body that has none.
 */
export function airAt(body: Body, altitudeM: number): AirState {
  const atmosphere = body.atmosphere;
  if (!atmosphere || altitudeM >= atmosphere.topAltitudeM) return VACUUM;
  // Below the surface (which a vessel should never be) the air stays at sea-level values.
  const falloff = Math.exp(-Math.max(altitudeM, 0) / atmosphere.scaleHeightM);
  return {
    densityKgM3: atmosphere.seaLevelDensityKgM3 * falloff,
    pressurePa: atmosphere.seaLevelPressurePa * falloff,
  };
}

/** True at altitudes inside the body's atmosphere. */
export const inAtmosphere = (body: Body, altitudeM: number): boolean =>
  body.atmosphere !== null && altitudeM < body.atmosphere.topAltitudeM;
