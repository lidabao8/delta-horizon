import type { Vec2 } from '../math/vec2';
import { NO_CONTROL, steeringControl, type AttitudeControl } from './attitude';

/**
 * `target`, `antiTarget`, `radialIn` and `radialOut` (Milestone 7) are part
 * of the type and the save format from step A1; they can be chosen once step
 * A5 offers them.
 */
export type SasMode = 'off' | 'hold' | 'prograde' | 'retrograde' | 'maneuver' | 'target' | 'antiTarget' | 'radialIn' | 'radialOut';

/** The order the SAS key steps through. */
export const SAS_MODES: readonly SasMode[] = ['off', 'hold', 'prograde', 'retrograde', 'maneuver'];

/**
 * The mode after `mode`. Maneuver mode is only offered while there is a
 * maneuver node to point at, and only the modes in `allowed` (what a career
 * has researched) are offered at all.
 */
export function nextSasMode(mode: SasMode, hasNode = false, allowed: readonly SasMode[] = SAS_MODES): SasMode {
  const modes = SAS_MODES.filter((candidate) => allowed.includes(candidate) && (hasNode || candidate !== 'maneuver'));
  return modes[(modes.indexOf(mode) + 1) % modes.length] ?? 'off';
}

/** Which velocity prograde and retrograde follow: relative to the body's centre, or to its rotating surface. */
export type VelocityReference = 'orbit' | 'surface';

/** Below this speed a velocity has no useful direction, so SAS holds its attitude instead. */
const MIN_FOLLOW_SPEED_MS = 0.5;

export interface SasInputs {
  readonly mode: SasMode;
  /** The direction held in hold mode. */
  readonly holdAngleRad: number;
  /** The velocity prograde and retrograde follow, already in the chosen reference. */
  readonly velocity: Vec2;
  /** Where the nose points now. */
  readonly angleRad: number;
  /** The direction of the maneuver node's burn, or null when there is no node. */
  readonly burnDirectionRad?: number | null;
}

/** The direction SAS wants the nose to point, or null when SAS is off. */
export function sasTarget(inputs: SasInputs): number | null {
  if (inputs.mode === 'off') return null;
  if (inputs.mode === 'hold') return inputs.holdAngleRad;
  // With no node left to point at, maneuver mode just keeps its attitude.
  if (inputs.mode === 'maneuver') return inputs.burnDirectionRad ?? inputs.angleRad;
  // The target and radial modes have nothing to point at yet (Milestone 7 step A5): they keep the attitude.
  if (inputs.mode !== 'prograde' && inputs.mode !== 'retrograde') return inputs.angleRad;
  const speed = Math.hypot(inputs.velocity.x, inputs.velocity.y);
  if (speed < MIN_FOLLOW_SPEED_MS) return inputs.angleRad;
  const prograde = Math.atan2(inputs.velocity.y, inputs.velocity.x);
  return inputs.mode === 'prograde' ? prograde : prograde + Math.PI;
}

/**
 * The attitude control for a step. The player's steering always wins; with
 * hands off, SAS takes over if it is on and the vessel has torque to use.
 */
export function attitudeControl(
  steer: number,
  availableTorqueNm: number,
  naturalFrequencyRadS: number,
  sas: SasInputs,
): AttitudeControl {
  if (availableTorqueNm <= 0) return NO_CONTROL;
  if (steer !== 0) return steeringControl(steer, availableTorqueNm);
  const targetRad = sasTarget(sas);
  if (targetRad === null) return NO_CONTROL;
  return { kind: 'sas', targetRad, naturalFrequencyRadS, maxTorqueNm: availableTorqueNm };
}
