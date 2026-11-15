import { bodyRootStateAt, getBody } from '../bodies/system';
import { angleDelta } from '../math/angles';
import type { Vec2 } from '../math/vec2';
import type { SimContext } from './context';
import { vesselsInRange } from './fleet';
import { vesselKinematics } from './kinematics';
import { activeVessel, findVessel, type Target, type VesselState, type WorldState } from './state';

/**
 * The flown vessel's target (Milestone 7 step A2): another vessel or a
 * body. Everything here is read-only except `withLiveWorldTarget`, which
 * drops a target that no longer applies.
 */

/**
 * The target as it stands: null when none is set, when it was set for a
 * vessel that is no longer the one flown, or when the vessel it names is
 * gone. Every reader goes through this, so a stale target is never shown or
 * aimed at, even before the next tick clears it.
 */
export function liveTarget(world: WorldState): Target | null {
  const target = world.target;
  if (!target || target.vesselId !== world.activeVesselId) return null;
  if (target.kind === 'vessel' && !findVessel(world, target.id)) return null;
  return target;
}

/** The world without a target that no longer applies. Run at the top of every tick. */
export const withLiveWorldTarget = (world: WorldState): WorldState =>
  world.target !== null && liveTarget(world) === null ? { ...world, target: null } : world;

/** What the HUD's target strip and the attitude dial show. */
export interface TargetReadouts {
  readonly kind: Target['kind'];
  readonly id: string;
  readonly name: string;
  /** Between centers of mass; for a body, from the vessel's center of mass to its surface (m). */
  readonly distanceM: number;
  /** Speed of the two relative to each other (m/s). */
  readonly relativeSpeedMS: number;
  /** Speed along the line between them: positive while closing, negative while parting (m/s). */
  readonly closingRateMS: number;
  /** Direction from the vessel to the target, counter-clockwise from +x. */
  readonly bearingRad: number;
  /** The same direction measured from the vessel's local vertical, as the attitude dial's other markers are. */
  readonly directionFromVerticalRad: number;
  /** The direction the target moves relative to the vessel, from local vertical; null when nearly at rest. */
  readonly relativeVelocityFromVerticalRad: number | null;
}

/** Position and velocity of `other` relative to the vessel, exact when both are around the same body. */
function relativeState(vessel: VesselState, target: Target, world: WorldState, sim: SimContext): { r: Vec2; v: Vec2; name: string; surfaceM: number } | null {
  const own = vesselKinematics(vessel, world.timeS, sim);
  if (target.kind === 'vessel') {
    const other = findVessel(world, target.id);
    if (!other) return null;
    const theirs = vesselKinematics(other, world.timeS, sim);
    if (other.bodyId === vessel.bodyId) {
      return { r: { x: theirs.r.x - own.r.x, y: theirs.r.y - own.r.y }, v: { x: theirs.v.x - own.v.x, y: theirs.v.y - own.v.y }, name: other.name, surfaceM: 0 };
    }
    const a = bodyRootStateAt(sim.bodies, vessel.bodyId, world.timeS);
    const b = bodyRootStateAt(sim.bodies, other.bodyId, world.timeS);
    return {
      r: { x: b.r.x + theirs.r.x - (a.r.x + own.r.x), y: b.r.y + theirs.r.y - (a.r.y + own.r.y) },
      v: { x: b.v.x + theirs.v.x - (a.v.x + own.v.x), y: b.v.y + theirs.v.y - (a.v.y + own.v.y) },
      name: other.name,
      surfaceM: 0,
    };
  }
  const body = sim.bodies.bodies[target.id];
  if (!body) return null;
  // The body being orbited is at the origin of the vessel's own frame.
  if (body.id === vessel.bodyId) return { r: { x: -own.r.x, y: -own.r.y }, v: { x: -own.v.x, y: -own.v.y }, name: body.name, surfaceM: body.radiusM };
  const a = bodyRootStateAt(sim.bodies, vessel.bodyId, world.timeS);
  const b = bodyRootStateAt(sim.bodies, body.id, world.timeS);
  return {
    r: { x: b.r.x - (a.r.x + own.r.x), y: b.r.y - (a.r.y + own.r.y) },
    v: { x: b.v.x - (a.v.x + own.v.x), y: b.v.y - (a.v.y + own.v.y) },
    name: body.name,
    surfaceM: body.radiusM,
  };
}

/** Below this relative speed its direction means nothing (m/s). */
const MIN_RELATIVE_SPEED_MS = 0.05;

/** The readouts for the flown vessel's target, or null without a live target. Changes nothing. */
export function targetReadouts(world: WorldState, sim: SimContext): TargetReadouts | null {
  const vessel = activeVessel(world);
  const target = liveTarget(world);
  if (!vessel || !target) return null;
  const relative = relativeState(vessel, target, world, sim);
  if (!relative) return null;
  const centersM = Math.hypot(relative.r.x, relative.r.y);
  const relativeSpeedMS = Math.hypot(relative.v.x, relative.v.y);
  const own = vesselKinematics(vessel, world.timeS, sim);
  const verticalRad = Math.atan2(own.r.y, own.r.x);
  const bearingRad = Math.atan2(relative.r.y, relative.r.x);
  return {
    kind: target.kind,
    id: target.id,
    name: relative.name,
    distanceM: centersM - relative.surfaceM,
    relativeSpeedMS,
    closingRateMS: centersM > 0 ? -(relative.r.x * relative.v.x + relative.r.y * relative.v.y) / centersM : 0,
    bearingRad,
    directionFromVerticalRad: angleDelta(verticalRad, bearingRad),
    relativeVelocityFromVerticalRad:
      relativeSpeedMS > MIN_RELATIVE_SPEED_MS ? angleDelta(verticalRad, Math.atan2(relative.v.y, relative.v.x)) : null,
  };
}

/**
 * The target the "next target" key chooses: the vessels in physics range in
 * a stable order, one after another, then none. Null clears the target.
 */
export function nextTargetInRange(world: WorldState, sim: SimContext): { kind: 'vessel'; id: string } | null {
  const candidates = vesselsInRange(world, sim);
  const current = liveTarget(world);
  const at = current?.kind === 'vessel' ? candidates.findIndex((vessel) => vessel.id === current.id) : -1;
  const next = candidates[at + 1];
  return next ? { kind: 'vessel', id: next.id } : null;
}

/** The body a target of kind `body` names, for callers that need its data. */
export const targetBody = (target: Target, sim: SimContext) => (target.kind === 'body' ? getBody(sim.bodies, target.id) : null);
