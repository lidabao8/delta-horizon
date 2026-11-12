import { wrapPi } from '../math/angles';
import { vangle, type Vec2 } from '../math/vec2';
import type { StateVector } from '../orbit/kepler';
import type { Body } from './system';

/** Direction of the body's own +x axis at time `timeS`, counter-clockwise from inertial +x. */
export const bodyRotationAt = (body: Body, timeS: number): number =>
  wrapPi(body.rotationAtEpochRad + body.rotationRateRadS * timeS);

/**
 * Velocity of the body's rotating frame at position `r` (relative to the
 * body's centre): ω × r. This is how fast the surface and the atmosphere are
 * moving there.
 */
export const rotatingFrameVelocity = (body: Body, r: Vec2): Vec2 => ({
  x: -body.rotationRateRadS * r.y,
  y: body.rotationRateRadS * r.x,
});

/**
 * Position and velocity, in the body's non-rotating axes, of the point fixed
 * to the body at `longitudeRad` and `altitudeM` above the surface.
 */
export function surfaceStateAt(
  body: Body,
  longitudeRad: number,
  timeS: number,
  altitudeM = 0,
): StateVector {
  const angle = bodyRotationAt(body, timeS) + longitudeRad;
  const radius = body.radiusM + altitudeM;
  const r: Vec2 = { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
  return { r, v: rotatingFrameVelocity(body, r) };
}

/** Body-fixed longitude of position `r` at time `timeS`, in (−π, π]. */
export const longitudeAt = (body: Body, r: Vec2, timeS: number): number =>
  wrapPi(vangle(r) - bodyRotationAt(body, timeS));
