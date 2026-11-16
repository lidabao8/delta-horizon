import type { Vec2 } from '../math/vec2';
import { NO_CONTROL, steeringControl, type AttitudeControl } from './attitude';

/**
 * `target` and `antiTarget` point at and away from the flown vessel's target;
 * `radialIn` and `radialOut` toward and away from the body being orbited
 * (Milestone 7 step A5).
 */
export type SasMode = 'off' | 'hold' | 'prograde' | 'retrograde' | 'maneuver' | 'target' | 'antiTarget' | 'radialIn' | 'radialOut';

/** The order the SAS key steps through. */
export const SAS_MODES: readonly SasMode[] = ['off', 'hold', 'prograde', 'retrograde', 'maneuver', 'radialOut', 'radialIn', 'target', 'antiTarget'];

/** The modes that point at the target: a vessel that is not flown has none, so they become Hold when it is left. */
export const isTargetMode = (mode: SasMode): boolean => mode === 'target' || mode === 'antiTarget';

/**
 * The mode after `mode`. Maneuver mode is only offered while there is a
 * maneuver node to point at, the target modes only while there is a target,
 * and only the modes in `allowed` (what a career has researched) are offered at all.
 */
export function nextSasMode(mode: SasMode, hasNode = false, allowed: readonly SasMode[] = SAS_MODES, hasTarget = false): SasMode {
  const modes = SAS_MODES.filter(
    (candidate) => allowed.includes(candidate) && (hasNode || candidate !== 'maneuver') && (hasTarget || !isTargetMode(candidate)),
  );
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
  /** The vessel's position relative to the body's center: radial out points along it. */
  readonly position?: Vec2;
  /** The direction from the vessel to its target, or null with no target. */
  readonly targetDirectionRad?: number | null;
}

/** The direction SAS wants the nose to point, or null when SAS is off. */
export function sasTarget(inputs: SasInputs): number | null {
  if (inputs.mode === 'off') return null;
  if (inputs.mode === 'hold') return inputs.holdAngleRad;
  // With no node left to point at, maneuver mode just keeps its attitude.
  if (inputs.mode === 'maneuver') return inputs.burnDirectionRad ?? inputs.angleRad;
  // With no target left to point at, the target modes keep their attitude, as maneuver mode does.
  if (inputs.mode === 'target') return inputs.targetDirectionRad ?? inputs.angleRad;
  if (inputs.mode === 'antiTarget') return inputs.targetDirectionRad == null ? inputs.angleRad : inputs.targetDirectionRad + Math.PI;
  if (inputs.mode === 'radialOut' || inputs.mode === 'radialIn') {
    const position = inputs.position;
    if (!position || (position.x === 0 && position.y === 0)) return inputs.angleRad;
    const out = Math.atan2(position.y, position.x);
    return inputs.mode === 'radialOut' ? out : out + Math.PI;
  }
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
  /** The torque steering by hand may use when RCS helps (Milestone 7); SAS always uses `availableTorqueNm`. */
  steerTorqueNm: number | null = null,
): AttitudeControl {
  if (steer !== 0 && steerTorqueNm !== null && steerTorqueNm > 0) return steeringControl(steer, steerTorqueNm);
  if (availableTorqueNm <= 0) return NO_CONTROL;
  if (steer !== 0) return steeringControl(steer, availableTorqueNm);
  const targetRad = sasTarget(sas);
  if (targetRad === null) return NO_CONTROL;
  return { kind: 'sas', targetRad, naturalFrequencyRadS, maxTorqueNm: availableTorqueNm };
}
