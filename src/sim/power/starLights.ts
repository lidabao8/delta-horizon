import { bodyStateAt, getBody, type Body, type BodySystem } from '../bodies/system';
import type { Vec2 } from '../math/vec2';

/**
 * Milestone T: the other star of a binary (the Twins). A star whose parent is a star, and a star with a star among its children,
 * each light the other's system. Empty for every single star (Halcyon, Cinder, Lantern, the Maw), so their light is unchanged.
 */
export function companionStars(system: BodySystem, star: Body): Body[] {
  const out: Body[] = [];
  if (star.parentId !== null) {
    const parent = getBody(system, star.parentId);
    if (parent.isStar) out.push(parent);
  }
  for (const childId of star.childIds) {
    const child = getBody(system, childId);
    if (child.isStar) out.push(child);
  }
  return out;
}

/** A companion's centre relative to `star`'s centre at `timeS`. */
function companionFromStar(star: Body, companion: Body, timeS: number): Vec2 {
  if (companion.parentId === star.id) return bodyStateAt(companion, timeS).r;
  const at = bodyStateAt(star, timeS).r;
  return { x: -at.x, y: -at.y };
}

/**
 * Σ luminosity / distance² (1/m²) of the companions of `star`, seen from `point` (relative to `star`'s centre). Multiply by the
 * reference distance squared for the flux in units of Halcyon's light at the home world. Zero for a single star.
 */
export function companionLightPerM2(system: BodySystem, star: Body, point: Vec2, timeS: number, companions = companionStars(system, star)): number {
  let sum = 0;
  for (const companion of companions) {
    const c = companionFromStar(star, companion, timeS);
    const d2 = (point.x - c.x) ** 2 + (point.y - c.y) ** 2;
    if (d2 > 0) sum += companion.luminosity / d2;
  }
  return sum;
}
