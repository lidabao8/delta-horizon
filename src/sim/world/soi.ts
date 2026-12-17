import { bodyStateAt, getBody } from '../bodies/system';
import { addVelocities, fromProper, toProper } from '../math/relativity';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { nodesAfterSphereChange } from './nodes';
import { relativisticSpeedMS } from './shipClock';
import type { VesselState } from './state';

/**
 * Moves a vessel into the frame of another body: its parent (on leaving a
 * sphere of influence) or one of its children (on entering one). Its
 * absolute position and velocity do not change; only the body they are
 * measured from does. A vessel on rails gets a new orbit with the present
 * moment as its epoch.
 */
export function changeBody(vessel: VesselState, toBodyId: string, timeS: number, sim: SimContext): VesselState {
  const from = getBody(sim.bodies, vessel.bodyId);
  const to = getBody(sim.bodies, toBodyId);
  const { r, v: stateV } = vesselKinematics(vessel, timeS, sim);
  // Milestone T: inside a compact body's sphere the state velocity is proper velocity (1.4); leaving, it is read back as velocity.
  const v = from.compact && sim.catalog.tuning.relativity ? properToVelocity(stateV) : stateV;

  let shift: { r: { x: number; y: number }; v: { x: number; y: number } };
  let sign: 1 | -1;
  if (from.parentId === toBodyId) {
    // Leaving: add the old body's position and velocity around its parent.
    shift = bodyStateAt(from, timeS);
    sign = 1;
  } else if (to.parentId === from.id) {
    // Entering: subtract the new body's position and velocity.
    shift = bodyStateAt(to, timeS);
    sign = -1;
  } else {
    throw new Error(`${from.name} and ${to.name} are not parent and child.`);
  }
  const newR = { x: r.x + sign * shift.r.x, y: r.y + sign * shift.r.y };
  let newV = { x: v.x + sign * shift.v.x, y: v.y + sign * shift.v.y };
  // Milestone R: above the relativity threshold (before or after) velocities add as in special relativity, so a hand-off past a
  // moving body can never reach c. Below it the line above is today's, unchanged.
  const threshold = relativisticSpeedMS(sim.catalog.tuning);
  if (Math.hypot(v.x, v.y) >= threshold || Math.hypot(newV.x, newV.y) >= threshold) {
    newV = addVelocities({ x: sign * shift.v.x, y: sign * shift.v.y }, v);
  }
  // Milestone T: entering a compact body's sphere, the velocity becomes proper velocity, so the speed shown does not jump.
  if (to.compact && sim.catalog.tuning.relativity) newV = velocityToProper(newV);

  return {
    ...vessel,
    bodyId: toBodyId,
    // A node belongs to the orbit it was placed on: those planned around the old body go, those planned beyond this change stay.
    nodes: nodesAfterSphereChange(vessel.nodes, toBodyId),
    motion:
      vessel.motion.kind === 'rails'
        ? { kind: 'rails', r0: newR, v0: newV, t0: timeS }
        : { kind: 'physics', r: newR, v: newV },
  };
}

/**
 * The body a flying vessel should now belong to, or null if it stays where
 * it is. It leaves only while moving outward and enters only while moving
 * inward, so a vessel sitting on a boundary does not flip back and forth.
 */
export function soiTarget(vessel: VesselState, timeS: number, sim: SimContext): string | null {
  if (vessel.motion.kind === 'landed') return null;
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r, v } = vesselKinematics(vessel, timeS, sim);

  if (body.parentId !== null && Math.hypot(r.x, r.y) >= body.soiRadiusM && r.x * v.x + r.y * v.y > 0) {
    return body.parentId;
  }
  for (const childId of body.childIds) {
    const child = getBody(sim.bodies, childId);
    const state = bodyStateAt(child, timeS);
    const dx = r.x - state.r.x;
    const dy = r.y - state.r.y;
    if (Math.hypot(dx, dy) <= child.soiRadiusM && dx * (v.x - state.v.x) + dy * (v.y - state.v.y) < 0) {
      return childId;
    }
  }
  return null;
}

export const soiChangedEvent = (vessel: VesselState, toBodyId: string, timeS: number): SimEvent => ({
  type: 'soiChanged',
  timeS,
  vesselId: vessel.id,
  fromBodyId: vessel.bodyId,
  toBodyId,
});

const properToVelocity = (u: { x: number; y: number }): { x: number; y: number } => {
  const { vx, vy } = fromProper(u.x, u.y);
  return { x: vx, y: vy };
};

const velocityToProper = (v: { x: number; y: number }): { x: number; y: number } => {
  const { ux, uy } = toProper(v.x, v.y);
  return { x: ux, y: uy };
};
