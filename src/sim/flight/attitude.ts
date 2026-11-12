/**
 * How a vessel's attitude is being driven during a step. Step 7 adds the SAS
 * modes; until then the only input is the player's steering.
 */
export interface AttitudeControl {
  /** Torque from the steering command (N·m). Positive turns counter-clockwise. */
  readonly torqueNm: number;
}

export const NO_CONTROL: AttitudeControl = { torqueNm: 0 };

/** Steering command (−1 to 1) times the reaction-wheel torque available. */
export const steeringControl = (steer: number, availableTorqueNm: number): AttitudeControl => ({
  torqueNm: steer * availableTorqueNm,
});

/** Angular acceleration (rad/s²) from the control torque. There is no aerodynamic torque. */
export const angularAcceleration = (control: AttitudeControl, inertiaKgM2: number): number =>
  inertiaKgM2 > 0 ? control.torqueNm / inertiaKgM2 : 0;
