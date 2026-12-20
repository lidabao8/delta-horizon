/**
 * Milestone N: what the HUD shows between the stars in place of altitude, apoapsis and periapsis: the nearest star and its
 * distance, the speed relative to the Neighborhood (and as a fraction of c), and when the path enters the next star's sphere
 * (from the one event finder). Readouts only; nothing here changes how a vessel flies.
 */
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { findNextEventInSpace } from '../orbit/spaceEvents';
import { bodyRootStateAt, bodyStateAt, getBody, starOf } from '../bodies/system';
import { gammaOf } from '../math/relativity';
import { realSpeedMS, relativisticGamma, shipTimeS } from './shipClock';
import type { SimContext } from './context';
import type { VesselState } from './state';
import { vesselKinematics } from './kinematics';
import { vesselAssembly } from '../vessel/merged';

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

/**
 * Milestone R: the clocks and the speed of light's effects for the flown vessel (`docs/milestone-r.md` §1.7). Shown while the
 * vessel is above the threshold or its clock is behind home time at all; null otherwise (every vessel of today's game).
 */
export interface RelativityReadouts {
  /** The ship's clock and home time (s), and how far the ship's clock is behind (s). */
  readonly shipTimeS: number;
  readonly homeTimeS: number;
  readonly lagS: number;
  /** γ and the speed as a share of c, relative to the vessel's body (1 and the speed's share below the threshold). */
  readonly gamma: number;
  readonly fractionOfC: number;
  /** Home days that pass for each day of the ship's clock (γ, written as a rate). */
  readonly homeDaysPerShipDay: number;
  /**
   * The star the trip is about (the burn program's, else the next ahead, else the nearest between the stars): its distance in
   * home measure, and as seen from the ship (the part along the motion relative to the star divided by γ). Null inside a
   * star's system with no trip to another star.
   */
  readonly star: { readonly id: string; readonly name: string; readonly homeM: number; readonly seenM: number } | null;
  /**
   * 2026-12-20 (the user: crew age): for a vessel with a crewed capsule whose clock is behind home time, how much the crew aged
   * since launch (ship time) and how much time passed at home in the same trip. Their difference is how much younger the crew is
   * than people at home. Null for a probe, before launch, or while the clock has never fallen behind.
   */
  readonly crew: { readonly agedS: number; readonly homeS: number; readonly youngerS: number } | null;
}

/** The crew's age on the trip (see `RelativityReadouts.crew`). */
export function crewAgeReadout(vessel: VesselState, timeS: number, sim: SimContext): RelativityReadouts['crew'] {
  const lagS = vessel.clockLagS ?? 0;
  if (!(lagS > 0) || vessel.launchedAtS === null) return null;
  if (!vesselAssembly(vessel, sim.catalog).allParts.some((part) => part.def.command && !part.def.command.uncrewed)) return null;
  const homeS = Math.max(0, timeS - vessel.launchedAtS);
  const agedS = Math.max(0, shipTimeS(vessel, timeS) - vessel.launchedAtS);
  return { agedS, homeS, youngerS: homeS - agedS };
}

export function relativityReadouts(vessel: VesselState, timeS: number, sim: SimContext): RelativityReadouts | null {
  if (!sim.catalog.tuning.relativity) return null;
  const gamma = relativisticGamma(vessel, timeS, sim);
  const lagS = vessel.clockLagS ?? 0;
  if (gamma === null && !(lagS > 0)) return null;
  const { r, v } = vesselKinematics(vessel, timeS, sim);
  // Milestone T: near a compact body the state velocity is proper velocity; the share of c shown is of the real speed.
  const speedMS = realSpeedMS(vessel, Math.hypot(v.x, v.y), sim);
  const system = sim.bodies;
  const own = starOf(system, vessel.bodyId);
  const program = vessel.burnProgram;
  // A flight plan's target counts as a flip and burn's would (2026-12-17).
  const tripBodyId = program?.kind === 'flipBurn' ? program.bodyId : program?.kind === 'plan' ? (program.inner?.kind === 'flipBurn' ? program.inner.bodyId : program.targetId) : undefined;
  const programStar = tripBodyId !== undefined ? starOf(system, tripBodyId) : undefined;
  let starId: string | null = programStar && programStar.id !== own?.id ? programStar.id : null;
  if (starId === null) {
    const space = interstellarReadouts(vessel, timeS, sim);
    starId = space ? (space.next?.starId ?? space.nearestStarId) : null;
  }
  let star: RelativityReadouts['star'] = null;
  if (starId !== null) {
    const parent = bodyRootStateAt(system, vessel.bodyId, timeS);
    const at = bodyRootStateAt(system, starId, timeS);
    const d = { x: at.r.x - parent.r.x - r.x, y: at.r.y - parent.r.y - r.y };
    const w = { x: parent.v.x + v.x - at.v.x, y: parent.v.y + v.y - at.v.y };
    const wMS = Math.hypot(w.x, w.y);
    const homeM = Math.hypot(d.x, d.y);
    let seenM = homeM;
    if (wMS > 0) {
      const along = (d.x * w.x + d.y * w.y) / wMS;
      const across = Math.sqrt(Math.max(0, homeM * homeM - along * along));
      seenM = Math.hypot(along / gammaOf(Math.min(wMS, SPEED_OF_LIGHT_MS * (1 - 1e-15))), across);
    }
    star = { id: starId, name: getBody(system, starId).name, homeM, seenM };
  }
  const g = gamma ?? 1;
  return { shipTimeS: shipTimeS(vessel, timeS), homeTimeS: timeS, lagS, gamma: g, fractionOfC: speedMS / SPEED_OF_LIGHT_MS, homeDaysPerShipDay: g, star, crew: crewAgeReadout(vessel, timeS, sim) };
}
