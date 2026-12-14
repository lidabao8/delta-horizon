import { bodyRotationAt, rotatingFrameVelocity } from '../bodies/rotation';
import type { Body } from '../bodies/system';
import { terrainHeightM } from '../bodies/terrain';
import { angleDelta } from '../math/angles';
import { vlenSq, type Vec2 } from '../math/vec2';
import type { ContactShape } from '../vessel/massProps';
import { footPoint, footSpringNPerM, groundAt, restingDropM, verticalEffectiveKg, type Foot } from './suspension';

/**
 * A standing vessel's legs with shock struts (2026-12-12): it sinks on them until their springs carry its weight. `hardShape` is
 * its contact shape without those legs (it may sink only until that shape reaches the ground).
 */
export interface StandingSprings {
  readonly feet: readonly Foot[];
  readonly hardShape: ContactShape;
  readonly massKg: number;
  readonly inertiaKgM2: number;
  readonly maxNaturalFrequencyRadS: number;
}

/** Where a landed vessel is and how it is moving, in its body's non-rotating axes. */
export interface LandedPose {
  /** Position of the centre of mass. */
  readonly r: Vec2;
  /** Velocity of the surface point it stands on. */
  readonly v: Vec2;
  /** Nose direction: local vertical, turned by the landed tilt (upright when it has none). */
  readonly angleRad: number;
  /** It turns with the ground. */
  readonly angularRateRadS: number;
}

/**
 * The pose of a vessel standing at body-fixed longitude `longitudeRad`, its
 * centre of mass `comHeightM` above the surface.
 *
 * With its contact `shape` (2026-12-11): on a slope it stands on the uphill edge, raised until no corner is below the ground. It
 * used to stand with its middle on the ground, an uphill corner buried, so a lift-off met the ground again on the next step and
 * landed it again, every step, for ever. On level ground (a launch pad) nothing changes.
 *
 * `tiltRad` (2026-12-12): the turn from local vertical (counter-clockwise positive) it touched down with, kept while it stands, so
 * a landing no longer snaps it upright. A tilted vessel is settled with its lowest corner exactly on the ground, raised or
 * lowered (with a shape); an upright one (tilt 0, every vessel spawned on a pad) is placed exactly as before.
 */
export function landedPose(
  body: Body,
  longitudeRad: number,
  comHeightM: number,
  timeS: number,
  shape?: ContactShape,
  tiltRad = 0,
  /** Legs with shock struts (2026-12-12): placed with its lowest point on the ground, it then sinks on them until they carry its weight. */
  springs?: StandingSprings,
): LandedPose {
  const verticalRad = bodyRotationAt(body, timeS) + longitudeRad;
  const angleRad = tiltRad === 0 ? verticalRad : verticalRad + tiltRad;
  // Milestone LF: it stands on the terrain there (exactly the radius on a body with none).
  let radiusM = body.radiusM + terrainHeightM(body, longitudeRad) + comHeightM;
  const at = (radius: number): Vec2 => ({ x: radius * Math.cos(verticalRad), y: radius * Math.sin(verticalRad) });
  if (shape && shape.length > 0 && tiltRad !== 0) {
    const rotationRad = bodyRotationAt(body, timeS);
    // Its lowest corner rests on the ground, wherever tilting put it; moving it shifts that corner's longitude a hair, so a few passes.
    for (let pass = 0; pass < 6; pass += 1) {
      const altitudeM = lowestCorner(body, at(radiusM), angleRad, shape, body.terrain !== null ? rotationRad : undefined).altitudeM;
      if (Math.abs(altitudeM) <= BURIED_TOLERANCE_M) break;
      radiusM -= altitudeM;
    }
  } else if (shape && body.terrain !== null && shape.length > 0) {
    const rotationRad = bodyRotationAt(body, timeS);
    // Raising it moves its corners' longitudes a hair, so settle it in a few passes.
    for (let pass = 0; pass < 4; pass += 1) {
      const buried = -lowestCorner(body, at(radiusM), angleRad, shape, rotationRad).altitudeM;
      if (buried <= BURIED_TOLERANCE_M) break;
      radiusM += buried;
    }
  }
  if (springs && springs.feet.length > 0) {
    const rotationRad = body.terrain !== null ? bodyRotationAt(body, timeS) : undefined;
    const springsNPerM = springs.feet.map((foot) =>
      footSpringNPerM(foot, verticalEffectiveKg(foot, angleRad, verticalRad, springs.massKg, springs.inertiaKgM2), springs.maxNaturalFrequencyRadS),
    );
    const weightN = (springs.massKg * body.mu) / (radiusM * radiusM);
    const startM = radiusM;
    radiusM -= restingDropM(springs.feet, springsNPerM, weightN, (dropM) => {
      const r = at(startM - dropM);
      return {
        footDepthsM: springs.feet.map((foot) => groundAt(body, footPoint(r, angleRad, foot), rotationRad).depthM),
        hardAltitudeM: springs.hardShape.length > 0 ? lowestCorner(body, r, angleRad, springs.hardShape, rotationRad).altitudeM + SINK_TOLERANCE_M : Infinity,
      };
    });
  }
  const r = at(radiusM);
  return { r, v: rotatingFrameVelocity(body, r), angleRad, angularRateRadS: body.rotationRateRadS };
}

/** A corner this little below the ground (m) counts as on it: rounding, not a buried corner. */
const BURIED_TOLERANCE_M = 1e-9;
/** A hard corner this little below the ground (m) still lets a vessel sink on its struts (it was placed there to rounding). */
const SINK_TOLERANCE_M = 1e-6;

/**
 * A landed vessel lifts off when its thrust along local vertical exceeds its
 * weight. An upright vessel's thrust is all vertical; a tilted one (2026-12-12,
 * `tiltRad` from local vertical) counts only the part along local vertical, so
 * it never lifts off without climbing, only to land again on the next step.
 */
export const liftsOff = (thrustN: number, massKg: number, body: Body, r: Vec2, tiltRad = 0): boolean =>
  (tiltRad === 0 ? thrustN : thrustN * Math.cos(tiltRad)) > (massKg * body.mu) / vlenSq(r);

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
  // 2026-12-13: a gas giant has no ground at its cloud tops: its floor lies `floorDepthM` below (as rails warp and prediction
  // already had it, `surfaceRadiusM`). Measured against the radius, a vessel crashed at the cloud tops and never reached the
  // depths where the air crushes it.
  const groundRadiusM = body.gasGiant ? body.radiusM - body.gasGiant.floorDepthM : body.radiusM;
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
        const altitudeM = Math.hypot(x, y) - (hills ? body.radiusM + terrainHeightM(body, Math.atan2(y, x) - rotationRad!) : groundRadiusM);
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
