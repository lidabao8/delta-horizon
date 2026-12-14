import { bodyStateAt, getBody, type Body, type BodySystem } from '../bodies/system';
import type { StateVector } from './kepler';

/**
 * Milestone N: seconds until a straight line r + v·t first enters the sphere of radius `radiusM` around `centre`, or null if it
 * never does. Zero when it is already inside and moving inward. Exact: the root of |d + v·t|² = R², in the form that keeps
 * its precision when the line starts close to the sphere.
 */
export function lineSphereEntryS(state: StateVector, centre: { x: number; y: number }, radiusM: number): number | null {
  const dx = state.r.x - centre.x;
  const dy = state.r.y - centre.y;
  const b = dx * state.v.x + dy * state.v.y; // half the linear coefficient: d·v
  if (b >= 0) return null; // moving away (or sideways): it never comes closer
  const c = dx * dx + dy * dy - radiusM * radiusM;
  if (c <= 0) return 0;
  const a = state.v.x * state.v.x + state.v.y * state.v.y;
  // b² − a·c, written as a·R² − (d × v)² (Lagrange's identity), which does not cancel when the star is 10¹⁵ m away.
  const cross = dx * state.v.y - dy * state.v.x;
  const disc = a * radiusM * radiusM - cross * cross;
  if (disc < 0) return null;
  // t = (−b − √disc) / a, written as c / (−b + √disc), which has no cancellation since −b > 0.
  return c / (-b + Math.sqrt(disc));
}

/**
 * Milestone N: the next event on a coast through the space between the stars (a body with no mass). Ships move in straight
 * lines there, so the only event is entering a star's sphere of influence, found exactly; there is no impact, atmosphere,
 * sphere exit (space is the root) or search horizon. Null when no star lies ahead: the coast goes on forever.
 */
export function findNextEventInSpace(state: StateVector, body: Body, timeS: number, system: BodySystem): { kind: 'soiEntry'; inS: number; childId: string } | null {
  let best: { kind: 'soiEntry'; inS: number; childId: string } | null = null;
  for (const childId of body.childIds) {
    const child = getBody(system, childId);
    const inS = lineSphereEntryS(state, bodyStateAt(child, timeS).r, child.soiRadiusM);
    if (inS !== null && (!best || inS < best.inS)) best = { kind: 'soiEntry', inS, childId };
  }
  return best;
}
