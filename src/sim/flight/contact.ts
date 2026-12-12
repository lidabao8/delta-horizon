import { bodyRotationAt, rotatingFrameVelocity } from '../bodies/rotation';
import type { Body } from '../bodies/system';
import { terrainHeightM } from '../bodies/terrain';
import { angleDelta } from '../math/angles';
import { vlenSq, type Vec2 } from '../math/vec2';
import type { ContactShape } from '../vessel/massProps';

/** Where a landed vessel is and how it is moving, in its body's non-rotating axes. */
export interface LandedPose {
  /** Position of the centre of mass. */
  readonly r: Vec2;
  /** Velocity of the surface point it stands on. */
  readonly v: Vec2;
  /** Nose direction: straight up along local vertical. */
  readonly angleRad: number;
  /** It turns with the ground. */
  readonly angularRateRadS: number;
}

/**
 * The pose of a vessel standing upright at body-fixed longitude
 * `longitudeRad`, its centre of mass `comHeightM` above the surface.
 *
 * With its contact `shape` (2026-12-11): on a slope it stands on the uphill edge, raised until no corner is below the ground. It
 * used to stand with its middle on the ground, an uphill corner buried, so a lift-off met the ground again on the next step and
 * landed it again, every step, for ever. On level ground (a launch pad) nothing changes.
 */
export function landedPose(body: Body, longitudeRad: number, comHeightM: number, timeS: number, shape?: ContactShape): LandedPose {
  const angleRad = bodyRotationAt(body, timeS) + longitudeRad;
  // Milestone LF: it stands on the terrain there (exactly the radius on a body with none).
  let radiusM = body.radiusM + terrainHeightM(body, longitudeRad) + comHeightM;
  const at = (radius: number): Vec2 => ({ x: radius * Math.cos(angleRad), y: radius * Math.sin(angleRad) });
  if (shape && body.terrain !== null && shape.length > 0) {
    const rotationRad = bodyRotationAt(body, timeS);
    // Raising it moves its corners' longitudes a hair, so settle it in a few passes.
    for (let pass = 0; pass < 4; pass += 1) {
      const buried = -lowestCorner(body, at(radiusM), angleRad, shape, rotationRad).altitudeM;
      if (buried <= BURIED_TOLERANCE_M) break;
      radiusM += buried;
    }
  }
  const r = at(radiusM);
  return { r, v: rotatingFrameVelocity(body, r), angleRad, angularRateRadS: body.rotationRateRadS };
}

/** A corner this little below the ground (m) counts as on it: rounding, not a buried corner. */
const BURIED_TOLERANCE_M = 1e-9;

/**
 * A landed vessel lifts off when its thrust along local vertical exceeds its
 * weight. Landed vessels stand upright, so all of the thrust is vertical.
 */
export const liftsOff = (thrustN: number, massKg: number, body: Body, r: Vec2): boolean =>
  thrustN > (massKg * body.mu) / vlenSq(r);

/** The limits a touchdown must stay within for the vessel to survive. */
export interface TouchdownLimits {
  /** Crash tolerance of the part that touches first (m/s). */
  readonly maxVerticalSpeedMS: number;
  readonly maxHorizontalSpeedMS: number;
  readonly maxTiltRad: number;
}

export interface Touchdown {
  /** Speed toward the ground, relative to the surface. Negative while rising. */
  readonly descentSpeedMS: number;
  /** Speed along the ground, relative to the surface (never negative). */
  readonly horizontalSpeedMS: number;
  /** Angle between the nose and local vertical (never negative). */
  readonly tiltRad: number;
  readonly safe: boolean;
}

/**
 * Altitude of the lowest corner of the vessel's contact shape, with the part
 * that owns it (the bottom part of that rectangle). The vessel touches the
 * ground when the altitude reaches zero.
 */
export function lowestCorner(
  body: Body,
  r: Vec2,
  angleRad: number,
  shape: ContactShape,
  /** Milestone LF: the body's rotation angle at that moment, to measure against its terrain; left out, against its radius. */
  rotationRad?: number,
): { readonly altitudeM: number; readonly partId: string } {
  const hills = body.terrain !== null && rotationRad !== undefined;
  const axisX = Math.cos(angleRad);
  const axisY = Math.sin(angleRad);
  let lowest = Infinity;
  let partId = '';
  for (const rect of shape) {
    for (const along of [rect.alongMinM, rect.alongMaxM]) {
      for (const across of [rect.acrossMinM, rect.acrossMaxM]) {
        // `across` runs a quarter turn counter-clockwise from the axis.
        const x = r.x + axisX * along - axisY * across;
        const y = r.y + axisY * along + axisX * across;
        const altitudeM = Math.hypot(x, y) - (hills ? body.radiusM + terrainHeightM(body, Math.atan2(y, x) - rotationRad!) : body.radiusM);
        if (altitudeM < lowest) {
          lowest = altitudeM;
          partId = rect.bottomPartId;
        }
      }
    }
  }
  return { altitudeM: lowest, partId };
}

/** Altitude of the lowest corner of the vessel's contact shape. */
export const lowestCornerAltitude = (body: Body, r: Vec2, angleRad: number, shape: ContactShape, rotationRad?: number): number =>
  lowestCorner(body, r, angleRad, shape, rotationRad).altitudeM;

/**
 * The touchdown check. Speeds are measured relative to the rotating surface;
 * the vessel survives only if descent speed, horizontal speed and tilt are
 * all within their limits.
 */
export function assessTouchdown(
  body: Body,
  r: Vec2,
  v: Vec2,
  angleRad: number,
  limits: TouchdownLimits,
): Touchdown {
  const ground = rotatingFrameVelocity(body, r);
  const relX = v.x - ground.x;
  const relY = v.y - ground.y;
  const radiusM = Math.hypot(r.x, r.y);
  const upX = r.x / radiusM;
  const upY = r.y / radiusM;

  const descentSpeedMS = -(relX * upX + relY * upY);
  const horizontalSpeedMS = Math.abs(relX * -upY + relY * upX);
  const tiltRad = Math.abs(angleDelta(Math.atan2(r.y, r.x), angleRad));
  return {
    descentSpeedMS,
    horizontalSpeedMS,
    tiltRad,
    safe:
      descentSpeedMS <= limits.maxVerticalSpeedMS &&
      horizontalSpeedMS <= limits.maxHorizontalSpeedMS &&
      tiltRad <= limits.maxTiltRad,
  };
}
