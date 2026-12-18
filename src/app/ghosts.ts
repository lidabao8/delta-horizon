import { bodyRootStateAt, getBody, starOf } from '../sim/bodies/system';
import type { Vec2 } from '../sim/math/vec2';
import { propagateKepler } from '../sim/orbit/kepler';
import type { SimContext } from '../sim/world/context';
import { vesselKinematics } from '../sim/world/kinematics';
import type { VesselState, WorldState } from '../sim/world/state';

/** What a plan or a node aims at. */
export interface GhostTarget {
  readonly kind: 'body' | 'vessel';
  readonly id: string;
}
import type { ThrustPathPoint } from '../sim/world/thrustPath';

/**
 * Ghosts (2026-12-18, the user: "for both burn plans and regular maneuver nodes include a hologram of where planets and other orbiting
 * things will be while planning ... so it is easier to target"): where each world and craft will be at a moment on the planned path,
 * drawn in the same frame as that part of the path. A path stretch in a body's sphere is drawn around that body where it is now (or
 * where the path met it), so a ghost is that place plus where the other thing will be relative to the body at that moment.
 */
export interface MapGhost {
  readonly id: string;
  readonly kind: 'body' | 'vessel';
  readonly position: Vec2;
  readonly radiusM: number;
  readonly color: number;
  readonly target?: boolean;
  readonly label?: string;
}

/** The frame a path stretch is drawn in: its body, and where the body's centre is drawn (relative to the root). */
export interface GhostAnchor {
  readonly bodyId: string;
  readonly origin: Vec2;
}

const VESSEL_GHOST_COLOR = 0xd8e6ff;

/** Where a vessel will be at `atS`, relative to the root, if it keeps coasting; null when it can't be told (landed, no gravity). */
export function vesselRootAt(vessel: VesselState, nowS: number, atS: number, sim: SimContext): Vec2 | null {
  if (vessel.motion.kind === 'landed') return null;
  try {
    let local: Vec2;
    if (vessel.motion.kind === 'rails') local = vesselKinematics(vessel, atS, sim).r;
    else {
      const mu = getBody(sim.bodies, vessel.bodyId).mu;
      if (mu <= 0) return null;
      local = propagateKepler({ r: vessel.motion.r, v: vessel.motion.v }, mu, atS - nowS).r;
    }
    const centre = bodyRootStateAt(sim.bodies, vessel.bodyId, atS).r;
    return Number.isFinite(local.x + local.y) ? { x: centre.x + local.x, y: centre.y + local.y } : null;
  } catch {
    return null;
  }
}

/** Where a target (world or craft) will be at `atS`, relative to the root; null when it can't be told. */
export function targetRootAt(target: GhostTarget, world: WorldState, nowS: number, atS: number, sim: SimContext): Vec2 | null {
  if (target.kind === 'body') return bodyRootStateAt(sim.bodies, target.id, atS).r;
  const vessel = world.vessels.find((entry) => entry.id === target.id);
  return vessel ? vesselRootAt(vessel, nowS, atS, sim) : null;
}

/** The ghosts at `atS` for a path stretch drawn in `anchor`: every other world and craft around the same star. */
export function ghostsAt(
  world: WorldState,
  sim: SimContext,
  atS: number,
  anchor: GhostAnchor,
  colorOf: (bodyId: string) => number,
  target: GhostTarget | null,
): MapGhost[] {
  const star = starOf(sim.bodies, anchor.bodyId);
  const anchorAt = bodyRootStateAt(sim.bodies, anchor.bodyId, atS).r;
  const place = (rootAt: Vec2): Vec2 => ({ x: anchor.origin.x + rootAt.x - anchorAt.x, y: anchor.origin.y + rootAt.y - anchorAt.y });
  const ghosts: MapGhost[] = [];
  for (const body of sim.bodies.list) {
    if (body.isStar || body.isSpace || body.id === anchor.bodyId) continue;
    if (starOf(sim.bodies, body.id)?.id !== star?.id) continue;
    const isTarget = target?.kind === 'body' && target.id === body.id;
    ghosts.push({
      id: body.id,
      kind: 'body',
      position: place(bodyRootStateAt(sim.bodies, body.id, atS).r),
      radiusM: body.radiusM,
      color: colorOf(body.id),
      ...(isTarget ? { target: true } : {}),
    });
  }
  for (const vessel of world.vessels) {
    if (vessel.id === world.activeVesselId || vessel.isDebris) continue;
    if (starOf(sim.bodies, vessel.bodyId)?.id !== star?.id) continue;
    const at = vesselRootAt(vessel, world.timeS, atS, sim);
    if (!at) continue;
    const isTarget = target?.kind === 'vessel' && target.id === vessel.id;
    ghosts.push({ id: vessel.id, kind: 'vessel', position: place(at), radiusM: 0, color: VESSEL_GHOST_COLOR, ...(isTarget ? { target: true } : {}) });
  }
  return ghosts;
}

/**
 * The time on a path (points relative to their bodies, each with its time) when it passes nearest the target, and how near; null
 * when no point knows its time. Long paths are looked at every few points, then the best stretch point by point.
 */
export function closestOnPath(
  points: readonly ThrustPathPoint[],
  targetAt: (atS: number) => Vec2 | null,
  bodyAt: (bodyId: string, atS: number) => Vec2,
  maxLooks = 1500,
): { timeS: number; distanceM: number } | null {
  const timed = points.filter((point) => point.timeS !== undefined);
  if (timed.length === 0) return null;
  const distanceAt = (point: ThrustPathPoint): number => {
    const target = targetAt(point.timeS!);
    if (!target) return Number.POSITIVE_INFINITY;
    const centre = bodyAt(point.bodyId, point.timeS!);
    return Math.hypot(centre.x + point.x - target.x, centre.y + point.y - target.y);
  };
  const stride = Math.max(1, Math.ceil(timed.length / maxLooks));
  let best = -1;
  let bestM = Number.POSITIVE_INFINITY;
  for (let index = 0; index < timed.length; index += stride) {
    const distance = distanceAt(timed[index]!);
    if (distance < bestM) {
      bestM = distance;
      best = index;
    }
  }
  if (best < 0) return null;
  for (let index = Math.max(0, best - stride + 1); index < Math.min(timed.length, best + stride); index += 1) {
    const distance = distanceAt(timed[index]!);
    if (distance < bestM) {
      bestM = distance;
      best = index;
    }
  }
  return { timeS: timed[best]!.timeS!, distanceM: bestM };
}

/** The point of a drawn path (in root coordinates) at `atS`, between its two nearest timed points; null outside it. */
export function pathPointAt(points: readonly ThrustPathPoint[], atS: number): Vec2 | null {
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    if (a.timeS === undefined || b.timeS === undefined) continue;
    if (atS < a.timeS || atS > b.timeS) continue;
    const t = b.timeS > a.timeS ? (atS - a.timeS) / (b.timeS - a.timeS) : 0;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  return null;
}
