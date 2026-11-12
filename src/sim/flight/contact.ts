import { bodyRotationAt, rotatingFrameVelocity } from '../bodies/rotation';
import type { Body } from '../bodies/system';
import { vlenSq, type Vec2 } from '../math/vec2';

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
 */
export function landedPose(body: Body, longitudeRad: number, comHeightM: number, timeS: number): LandedPose {
  const angleRad = bodyRotationAt(body, timeS) + longitudeRad;
  const radiusM = body.radiusM + comHeightM;
  const r: Vec2 = { x: radiusM * Math.cos(angleRad), y: radiusM * Math.sin(angleRad) };
  return { r, v: rotatingFrameVelocity(body, r), angleRad, angularRateRadS: body.rotationRateRadS };
}

/**
 * A landed vessel lifts off when its thrust along local vertical exceeds its
 * weight. Landed vessels stand upright, so all of the thrust is vertical.
 */
export const liftsOff = (thrustN: number, massKg: number, body: Body, r: Vec2): boolean =>
  thrustN > (massKg * body.mu) / vlenSq(r);
