import { bodyStarStateAt, bodyStateAt, getBody, starOf, type BodySystem } from '../bodies/system';
import { vlen, type Vec2 } from '../math/vec2';
import { companionLightPerM2, companionStars } from './starLights';

/**
 * Sunlight at a place (Milestone 9). The star is the one whose system the place is in (Milestone N: `starOf`; between the stars
 * there is none, so no light). A vessel is in shadow when a body stands on the straight line from it to the star's centre: the
 * body it is at, that body's moons, and (for a moon's vessel) its parent planet. Light falls with the square of the distance from
 * the star: the star's luminosity (Halcyon's is 1) at the reference distance (the home world's orbit).
 */
export interface Sunlight {
  /** (reference distance / distance from the star)², whether or not the vessel is in shadow. */
  readonly flux: number;
  readonly lit: boolean;
}

/** Whether the segment from `p` to `q` passes through the sphere of radius `radiusM` centred on `c`. */
export function segmentHitsSphere(p: Vec2, q: Vec2, c: Vec2, radiusM: number): boolean {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return false;
  const ux = dx / length;
  const uy = dy / length;
  const wx = c.x - p.x;
  const wy = c.y - p.y;
  const along = wx * ux + wy * uy;
  const perp2 = wx * wx + wy * wy - along * along;
  if (perp2 >= radiusM * radiusM) return false;
  const half = Math.sqrt(radiusM * radiusM - perp2);
  return along + half > 0 && along - half < length;
}

/** The light a vessel at `r` (relative to body `bodyId`'s centre) gets at world time `timeS`. */
export function sunlightAt(system: BodySystem, bodyId: string, r: Vec2, timeS: number, referenceDistanceM: number): Sunlight {
  const host = getBody(system, bodyId);
  const star = starOf(system, bodyId);
  // Milestone N: between the stars nothing lights a vessel (the stars are points far away).
  if (!star) return { flux: 0, lit: false };
  const hostRoot = bodyStarStateAt(system, bodyId, timeS).r;
  const distanceM = vlen({ x: hostRoot.x + r.x, y: hostRoot.y + r.y });
  const fromHalcyon = distanceM > 0 ? (referenceDistanceM / distanceM) ** 2 : 0;
  let flux = star.luminosity === 1 ? fromHalcyon : star.luminosity * fromHalcyon;
  // Milestone T: in a binary (the Twins) the other star adds its light. Single stars have no companion: flux is unchanged.
  const companions = companionStars(system, star);
  if (companions.length > 0) {
    flux += referenceDistanceM ** 2 * companionLightPerM2(system, star, { x: hostRoot.x + r.x, y: hostRoot.y + r.y }, timeS, companions);
  }
  // The star's own surroundings are never shadowed.
  if (host.isStar) return { flux, lit: true };
  // The star's centre, in the host's frame.
  const sun: Vec2 = { x: -hostRoot.x, y: -hostRoot.y };
  const blockedBy = (centre: Vec2, radiusM: number): boolean => segmentHitsSphere(r, sun, centre, radiusM);
  if (blockedBy({ x: 0, y: 0 }, host.radiusM)) return { flux, lit: false };
  for (const childId of host.childIds) {
    const child = getBody(system, childId);
    if (blockedBy(bodyStateAt(child, timeS).r, child.radiusM)) return { flux, lit: false };
  }
  if (host.parentId !== null) {
    const parent = getBody(system, host.parentId);
    if (!parent.isStar) {
      const away = bodyStateAt(host, timeS).r;
      if (blockedBy({ x: -away.x, y: -away.y }, parent.radiusM)) return { flux, lit: false };
    }
  }
  return { flux, lit: true };
}
