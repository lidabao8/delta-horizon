import type { EngineDef, RcsDef } from '../data/partSchema';
import type { Tuning } from '../data/tuningSchema';
import type { FiringThruster } from '../flight/forces';
import type { Assembly } from '../vessel/assemble';
import { feedPlan, rcsThrusters, type FeedPlan } from '../vessel/feed';
import type { VesselState } from './state';
import { controlOffsetRad } from '../vessel/merged';

/**
 * RCS blocks in a step (Milestone 7 step A6). They fire for translation (the
 * arrow keys) and to help turn the vessel when it is steered by hand, never
 * for SAS. Only a flying vessel in physics fires them, never debris. A vessel
 * without blocks, or with no input, gets null here and flies exactly as before.
 *
 * Turning: by hand, the torque is the reaction wheels' (already limited to
 * the tuned range of angular acceleration) plus every fed block's torque,
 * capped at the top of that range. The blocks fire only for the share of
 * their torque that the cap lets through, so a light vessel already turning
 * as fast as allowed never fires them to turn.
 */

const asEngines = new WeakMap<RcsDef, EngineDef>();
/** An RCS block's thrust and specific impulse in the shape the engine formulas take. */
export function rcsEngineDef(rcs: RcsDef): EngineDef {
  let def = asEngines.get(rcs);
  if (!def) {
    def = { thrustVacN: rcs.thrustN, ispVacS: rcs.ispVacS, ispSlS: rcs.ispSlS };
    asEngines.set(rcs, def);
  }
  return def;
}

/** What the RCS does in a step, when it does anything. */
export interface RcsStep {
  /** The feed plan with the blocks in it: engines and blocks drawing on its pools. */
  readonly plan: FeedPlan;
  /** The blocks firing, with propellant to draw on. */
  readonly thrusters: readonly FiringThruster[];
  /** The torque steering by hand uses this step, or null when the blocks add nothing (the wheels' torque, as without RCS). */
  readonly steerTorqueNm: number | null;
}

/** The blocks of `plan` that have a pool to draw on, firing as asked. */
export function firingThrusters(plan: FeedPlan, along: number, across: number, turn: number): FiringThruster[] {
  return plan.thrusters
    .filter((thruster) => thruster.pool !== null)
    .map((thruster) => ({ def: rcsEngineDef(thruster.part.def.rcs!), along, across, turn, pool: thruster.pool! }));
}

/**
 * Whether RCS acts this step, and how. `wheelTorqueNm` is the vessel's
 * control torque without RCS (`controlTorqueNm`), `inertiaKgM2` its moment
 * of inertia; neither is needed unless the vessel is steered by hand.
 */
export function rcsStep(vessel: VesselState, assembly: Assembly, wheelTorqueNm: () => number, inertiaKgM2: () => number, tuning: Tuning): RcsStep | null {
  if (vessel.isDebris || vessel.motion.kind !== 'physics' || vessel.rcsOff) return null;
  if (rcsThrusters(assembly).length === 0) return null;
  // The arrow keys move toward the controlling capsule's nose and left (Milestone 7b): turned with it.
  const turned = vessel.controlPartId !== null && controlOffsetRad(vessel, assembly) !== 0;
  const along = turned ? -vessel.translate.along : vessel.translate.along;
  const across = turned ? -vessel.translate.across : vessel.translate.across;
  const translating = along !== 0 || across !== 0;
  const steering = vessel.steer !== 0;
  if (!translating && !steering) return null;

  const plan = feedPlan(assembly, vessel.propellant, true);
  const fed = plan.thrusters.filter((thruster) => thruster.pool !== null);
  if (fed.length === 0) return null;

  let used = 0;
  let steerTorqueNm: number | null = null;
  if (steering) {
    let rcsTorqueNm = 0;
    for (const thruster of fed) rcsTorqueNm += thruster.part.def.rcs!.torqueNm;
    const wheel = wheelTorqueNm();
    const capNm = tuning.turnAcceleration.maxRadS2 * inertiaKgM2();
    const total = Math.min(wheel + rcsTorqueNm, capNm);
    used = Math.max(0, Math.min(1, (total - wheel) / rcsTorqueNm));
    if (used > 0) steerTorqueNm = total;
  }
  if (!translating && used <= 0) return null;
  return { plan, thrusters: firingThrusters(plan, along, across, Math.abs(vessel.steer) * used), steerTorqueNm };
}
