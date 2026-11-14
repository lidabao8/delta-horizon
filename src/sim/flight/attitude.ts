import { angleDelta, clamp } from '../math/angles';

/**
 * How a vessel's attitude is driven during a step.
 * - torque: a fixed torque, from the player's steering (or none at all).
 * - sas: the stability system turning the nose toward a target direction.
 */
export type AttitudeControl =
  | { readonly kind: 'torque'; readonly torqueNm: number }
  | {
      readonly kind: 'sas';
      readonly targetRad: number;
      readonly naturalFrequencyRadS: number;
      readonly maxTorqueNm: number;
    };

export const NO_CONTROL: AttitudeControl = { kind: 'torque', torqueNm: 0 };

/**
 * The torque a vessel's control system actually gives. The raw torque would
 * spin a bare capsule up absurdly fast and barely turn a full rocket, so the
 * angular acceleration it gives (torque / inertia) is kept between
 * `minRadS2` and `maxRadS2`. A vessel with no torque at all (debris) gets none.
 */
export function limitedTorqueNm(rawTorqueNm: number, inertiaKgM2: number, minRadS2: number, maxRadS2: number): number {
  if (rawTorqueNm <= 0 || inertiaKgM2 <= 0) return 0;
  return clamp(rawTorqueNm / inertiaKgM2, minRadS2, maxRadS2) * inertiaKgM2;
}

/** Steering command (−1 to 1) times the reaction-wheel torque available. Positive turns counter-clockwise. */
export const steeringControl = (steer: number, availableTorqueNm: number): AttitudeControl => ({
  kind: 'torque',
  torqueNm: steer * availableTorqueNm,
});

/**
 * How hard SAS brakes when it plans its approach, as a fraction of the
 * torque available. Below 1 leaves a margin so it never arrives too fast.
 */
const BRAKING_MARGIN = 0.7;

/**
 * Angular acceleration (rad/s²) commanded by SAS.
 *
 * Close to the target this is the critically damped controller
 * ωₙ²·error − 2ωₙ·rate. Far from it, a heavy vessel with little torque could
 * not stop in time if it followed that law, so the turn rate is also capped
 * at the speed it can still brake from: √(2·a·|error|). The result is
 * clamped to the acceleration the reaction wheels can give.
 */
export function sasAcceleration(
  errorRad: number,
  rateRadS: number,
  naturalFrequencyRadS: number,
  maxAccelerationRadS2: number,
): number {
  const approachRate = (naturalFrequencyRadS * Math.abs(errorRad)) / 2;
  const brakingRate = Math.sqrt(2 * BRAKING_MARGIN * maxAccelerationRadS2 * Math.abs(errorRad));
  const wantedRate = Math.sign(errorRad) * Math.min(approachRate, brakingRate);
  return clamp(
    2 * naturalFrequencyRadS * (wantedRate - rateRadS),
    -maxAccelerationRadS2,
    maxAccelerationRadS2,
  );
}

/** Angular acceleration (rad/s²) from the control in force. There is no aerodynamic torque. */
export function angularAcceleration(
  control: AttitudeControl,
  angleRad: number,
  rateRadS: number,
  inertiaKgM2: number,
): number {
  if (inertiaKgM2 <= 0) return 0;
  if (control.kind === 'torque') return control.torqueNm / inertiaKgM2;
  return sasAcceleration(
    angleDelta(angleRad, control.targetRad),
    rateRadS,
    control.naturalFrequencyRadS,
    control.maxTorqueNm / inertiaKgM2,
  );
}

/**
 * The direction a turning vessel will come to rest at if SAS is asked to
 * stop it now. Hold mode aims here when the player lets go of the controls,
 * so the vessel stops smoothly instead of swinging back. It is the farther
 * of two distances: the one SAS needs to brake from this rate, and the one
 * its damping needs to settle without overshooting.
 */
export function sasRestAngle(
  angleRad: number,
  rateRadS: number,
  naturalFrequencyRadS: number,
  maxAccelerationRadS2: number,
): number {
  if (maxAccelerationRadS2 <= 0) return angleRad;
  const brakingRad = (rateRadS * rateRadS) / (2 * BRAKING_MARGIN * maxAccelerationRadS2);
  const settlingRad = Math.abs(rateRadS) / naturalFrequencyRadS;
  return angleRad + Math.sign(rateRadS) * Math.max(brakingRad, settlingRad);
}
