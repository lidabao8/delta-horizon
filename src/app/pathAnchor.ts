import type { Vec2 } from '../sim/math/vec2';
import type { ThrustPathPoint } from '../sim/world/thrustPath';

/**
 * A drawn path, put together across spheres (2026-12-18, the user: "path disconnected at soi change"). The path's points are each
 * relative to the body whose sphere they are in. The first stretch is drawn around that body where it is now; each later stretch is
 * drawn around where its body is (as seen from the stretch before) at the moment the path crosses into it, so the line stays joined,
 * as other games draw an encounter around a ghost of the world met. The points come back relative to the root (body id `ANCHORED`).
 */
export const ANCHORED = '';

/** One stretch of the path in one sphere: from which time, and where its body's centre is drawn. */
export interface PathLeg {
  readonly bodyId: string;
  readonly fromS: number;
  readonly origin: Vec2;
}

export function anchorPath(points: readonly ThrustPathPoint[], bodyNow: (bodyId: string) => Vec2): { points: ThrustPathPoint[]; legs: PathLeg[] } {
  const legs: PathLeg[] = [];
  const out: ThrustPathPoint[] = [];
  let origin: Vec2 | null = null;
  let previous: ThrustPathPoint | null = null;
  for (const point of points) {
    if (!origin || !previous) {
      origin = bodyNow(point.bodyId);
      legs.push({ bodyId: point.bodyId, fromS: point.timeS ?? Number.NEGATIVE_INFINITY, origin });
    } else if (point.bodyId !== previous.bodyId) {
      // The two points either side of the crossing are the same place at (nearly) the same moment.
      origin = { x: origin.x + previous.x - point.x, y: origin.y + previous.y - point.y };
      legs.push({ bodyId: point.bodyId, fromS: point.timeS ?? previous.timeS ?? Number.NEGATIVE_INFINITY, origin });
    }
    out.push({ ...point, x: origin.x + point.x, y: origin.y + point.y, bodyId: ANCHORED });
    previous = point;
  }
  return { points: out, legs };
}

/** The stretch of the path at `timeS` (in body `bodyId`, when given); null when none fits. */
export function legAt(legs: readonly PathLeg[], timeS: number, bodyId?: string): PathLeg | null {
  let found: PathLeg | null = null;
  for (const leg of legs) {
    if (leg.fromS > timeS + 1e-6) break;
    if (bodyId === undefined || leg.bodyId === bodyId) found = leg;
  }
  if (!found && bodyId !== undefined) found = legs.find((leg) => leg.bodyId === bodyId) ?? null;
  return found;
}

/**
 * The path from now on (2026-12-18, the user: in flight the path "only disappears behind the craft after a noticeable distance"): the
 * points already flown are dropped and the path starts at the vessel. A path without times is kept whole.
 */
export function pathFromNow(points: readonly ThrustPathPoint[], nowS: number, here: ThrustPathPoint | null): ThrustPathPoint[] {
  if (points.length === 0 || points[0]!.timeS === undefined || points[0]!.timeS >= nowS) return [...points];
  const next = points.findIndex((point) => point.timeS !== undefined && point.timeS > nowS);
  if (next < 0) return [];
  const rest = points.slice(next);
  const first = rest[0]!;
  return here ? [{ ...here, ...(first.step !== undefined ? { step: first.step } : {}), ...(first.lit ? { lit: true } : {}) }, ...rest] : rest;
}
