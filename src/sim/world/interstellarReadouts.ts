/**
 * Milestone N: what the HUD shows between the stars in place of altitude, apoapsis and periapsis: the nearest star and its
 * distance, the speed relative to the Neighborhood (and as a fraction of c), and when the path enters the next star's sphere
 * (from the one event finder). Readouts only; nothing here changes how a vessel flies.
 */
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { findNextEventInSpace } from '../orbit/spaceEvents';
import { bodyStateAt, getBody } from '../bodies/system';
import type { SimContext } from './context';
import type { VesselState } from './state';
import { vesselKinematics } from './kinematics';

export interface InterstellarReadouts {
  readonly nearestStarId: string;
  readonly nearestStarName: string;
  /** From the star's centre (m). */
  readonly nearestStarDistanceM: number;
  /** Relative to the Neighborhood (m/s), and that as a share of the speed of light. */
  readonly speedMS: number;
  readonly fractionOfC: number;
  /** The star whose sphere the straight path enters next, and in how long (s); null when it meets none. */
  readonly next: { readonly starId: string; readonly starName: string; readonly inS: number } | null;
}

/** Null unless the vessel is between the stars. */
export function interstellarReadouts(vessel: VesselState, timeS: number, sim: SimContext): InterstellarReadouts | null {
  const body = getBody(sim.bodies, vessel.bodyId);
  if (!body.isSpace) return null;
  const { r, v } = vesselKinematics(vessel, timeS, sim);
  let nearest: { id: string; name: string; distanceM: number } | null = null;
  for (const childId of body.childIds) {
    const star = getBody(sim.bodies, childId);
    const at = bodyStateAt(star, timeS).r;
    const distanceM = Math.hypot(at.x - r.x, at.y - r.y);
    if (!nearest || distanceM < nearest.distanceM) nearest = { id: star.id, name: star.name, distanceM };
  }
  if (!nearest) return null;
  const speedMS = Math.hypot(v.x, v.y);
  const event = vessel.motion.kind === 'landed' ? null : findNextEventInSpace({ r, v }, body, timeS, sim.bodies);
  return {
    nearestStarId: nearest.id,
    nearestStarName: nearest.name,
    nearestStarDistanceM: nearest.distanceM,
    speedMS,
    fractionOfC: speedMS / SPEED_OF_LIGHT_MS,
    next: event ? { starId: event.childId, starName: getBody(sim.bodies, event.childId).name, inS: event.inS } : null,
  };
}
