import type { Vec2 } from '../../sim/math/vec2';
import { isSideways, type Assembly } from '../../sim/vessel/assemble';

/**
 * A vessel's outline for the re-entry and aero effects (drawn in `flowFx.ts`): the convex hull of its parts, placed in the
 * world. Drawing only.
 */

/** The outline of a vessel's parts in its drawing frame (x across, y along, metres from the core's base): a convex hull. */
const hulls = new WeakMap<Assembly, Vec2[]>();

export function vesselOutline(assembly: Assembly): Vec2[] {
  const known = hulls.get(assembly);
  if (known) return known;
  const points: Vec2[] = [];
  for (const part of [...assembly.allParts, ...assembly.sideParts]) {
    const x = -part.acrossM;
    const sideways = isSideways(part);
    const halfAcross = (sideways ? part.heightM : part.diameterM) / 2;
    const halfAlong = (sideways ? part.diameterM : part.heightM) / 2;
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) points.push({ x: x + dx * halfAcross, y: part.centreM + dy * halfAlong });
  }
  const hull = convexHull(points);
  hulls.set(assembly, hull);
  return hull;
}

function convexHull(points: Vec2[]): Vec2[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Vec2[] = [];
  for (const p of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}




/** Places a vessel's outline in the world: drawing frame (x across, y along) to world metres around the camera focus. */
export function placeOutline(outline: readonly Vec2[], centre: Vec2, angleRad: number, comAcrossM: number, comM: number): Vec2[] {
  const theta = angleRad - Math.PI / 2;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return outline.map((p) => {
    const x = p.x + comAcrossM;
    const y = p.y - comM;
    return { x: centre.x + x * c - y * s, y: centre.y + x * s + y * c };
  });
}
