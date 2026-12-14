import { bodyRootStateAt, bodyStarStateAt, getBody, starOf } from '../bodies/system';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { toProper } from '../math/relativity';
import type { Vec2 } from '../math/vec2';
import { propagateKepler } from '../orbit/kepler';
import type { StackPart } from '../vessel/assemble';
import type { SimContext } from './context';
import {
  brakeAtS,
  COAST_ENTER_MS,
  COAST_ENTER_SHARE,
  COAST_EXIT_SHARE,
  DEPART_LINED_COS,
  flipGuidance,
  flipRefusal,
  flipThrust,
  holds,
  lineMissM,
  MIN_THRUST_TO_STAR_PULL,
  NEAR_SHARE,
  STAR_CLEAR_RADII,
  withoutCoast,
  type FlipBurnProgram,
  type FlipGuidance,
  type FlipRefusal,
} from './flipBurn';
import { vesselKinematics } from './kinematics';
import { arrivalPoint, interstellarTrip, REL_PROFILE_SHARE } from './relPlanner';
import type { VesselState } from './state';

/**
 * Milestone R: the flip and burn to another star system. Today's velocity-tracking law, in rapidity: the wanted rapidity toward the
 * arrival point (just inside the target star's sphere) is min(cruise rapidity, acosh(1 + 0.8·a·d/c²)), d the distance left, and the
 * push is along (wanted − actual) proper velocity, whose size is the throttle's measure (along the motion du/dt is the push itself,
 * so the throttle law of today's flip and burn holds unchanged). Leaving a planet it waits for the escape burn's side of the orbit
 * as today; once inside the target star's sphere it hands over to today's flip and burn, which flies to the planet and circles it.
 * A trip inside one star system never comes here.
 */

const C = SPEED_OF_LIGHT_MS;
/** The fastest cruise the program aims at (a share of c): atanh(1) is infinite. */
const MOST_CRUISE_SHARE = 1 - 1e-12;

/** Whether this program flies the relativistic law now: a target in another star system, not yet inside that system. */
export function relTripActive(vessel: VesselState, program: FlipBurnProgram, sim: SimContext): boolean {
  if (!sim.catalog.tuning.relativity) return false;
  if (!interstellarTrip(sim.bodies, vessel.bodyId, program.bodyId)) return false;
  return true;
}

/** The proper acceleration the program flies at (m/s²): the chosen one, held to what the engines give. */
export const tripAccelMS2 = (program: FlipBurnProgram, fullMS2: number): number => (program.accelMS2 !== undefined ? Math.min(program.accelMS2, fullMS2) : fullMS2);

const rapidityOfCruise = (program: FlipBurnProgram): number =>
  program.cruiseMS === undefined ? Infinity : Math.atanh(Math.min(program.cruiseMS / C, MOST_CRUISE_SHARE));

/** The ship's and the arrival point's states in the root frame, and the relative velocity to the target star. */
function tripState(r: Vec2, v: Vec2, bodyId: string, program: FlipBurnProgram, timeS: number, sim: SimContext) {
  const system = sim.bodies;
  const parent = bodyRootStateAt(system, bodyId, timeS);
  const star = starOf(system, program.bodyId)!;
  const starState = bodyRootStateAt(system, star.id, timeS);
  const ship = { x: parent.r.x + r.x, y: parent.r.y + r.y };
  const arrive = arrivalPoint(system, program.bodyId, ship, timeS);
  const d = { x: arrive.x - ship.x, y: arrive.y - ship.y };
  const distance = Math.hypot(d.x, d.y);
  const dHat = distance > 0 ? { x: d.x / distance, y: d.y / distance } : { x: 1, y: 0 };
  const w = { x: parent.v.x + v.x - starState.v.x, y: parent.v.y + v.y - starState.v.y };
  return { distance, dHat, w, closingMS: w.x * dHat.x + w.y * dHat.y };
}

/** The stopping profile's rapidity with `leftM` to go at proper acceleration `accelMS2`. */
const profileRapidity = (accelMS2: number, leftM: number): number => Math.acosh(1 + (REL_PROFILE_SHARE * accelMS2 * Math.max(0, leftM)) / (C * C));

/** The rapidity of a closing speed (m/s), negative when opening. */
const closingRapidity = (closingMS: number): number => Math.atanh(Math.max(-MOST_CRUISE_SHARE, Math.min(MOST_CRUISE_SHARE, closingMS / C)));

/**
 * The guidance toward another star system for a ship in physics at `timeS`, with full acceleration `fullMS2` and `spoolS` of
 * spool-up to allow for; null once inside the target star's sphere (today's flip and burn takes over there).
 */
export function relFlipGuidance(vessel: VesselState, program: FlipBurnProgram, timeS: number, fullMS2: number, spoolS: number, sim: SimContext): FlipGuidance | null {
  const system = sim.bodies;
  const star = starOf(system, program.bodyId);
  if (!star || holds(system, star.id, vessel.bodyId)) return null;
  const motion = vessel.motion as { r: Vec2; v: Vec2 };
  const here = getBody(system, vessel.bodyId);
  const accelMS2 = tripAccelMS2(program, fullMS2);
  const { distance, dHat, w, closingMS } = tripState(motion.r, motion.v, vessel.bodyId, program, timeS, sim);

  const brakeM = Math.max(0, distance - Math.max(0, closingMS) * spoolS);
  const profile = profileRapidity(accelMS2, brakeM);
  const cruise = rapidityOfCruise(program);
  const wantedU = C * Math.sinh(Math.min(cruise, profile));
  const u = toProper(w.x, w.y);
  const error = { x: dHat.x * wantedU - u.ux, y: dHat.y * wantedU - u.uy };
  let errorMS = Math.hypot(error.x, error.y);
  let aimRad = Math.atan2(error.y, error.x);

  // Leaving a planet or moon (still bound to it): today's escape burn, only on the side of the orbit where prograde points the way.
  const planet = !here.isStar && !here.isSpace;
  if (planet) {
    const energy = (motion.v.x ** 2 + motion.v.y ** 2) / 2 - here.mu / Math.hypot(motion.r.x, motion.r.y);
    if (energy < 0) {
      const progradeRad = Math.atan2(motion.v.y, motion.v.x);
      const lined = errorMS > 0 && Math.cos(progradeRad - aimRad) >= DEPART_LINED_COS;
      return {
        aimRad: progradeRad,
        errorMS: lined ? Infinity : 0,
        phase: 'depart',
        distanceM: distance,
        closingMS,
        next: lined ? withoutCoast(program) : { ...program, coasting: true },
      };
    }
    // Close to it, never push at it (as today's flip and burn).
    if (Number.isFinite(here.soiRadiusM)) {
      const rr = Math.hypot(motion.r.x, motion.r.y);
      const inward = -(Math.cos(aimRad) * motion.r.x + Math.sin(aimRad) * motion.r.y) / rr;
      const climbMS = (motion.v.x * motion.r.x + motion.v.y * motion.r.y) / rr;
      if (rr < NEAR_SHARE * here.soiRadiusM && inward > 0 && climbMS < errorMS) {
        aimRad = Math.atan2(Math.sin(aimRad) + (inward * motion.r.y) / rr, Math.cos(aimRad) + (inward * motion.r.x) / rr);
      }
    }
  }

  const closing = closingRapidity(closingMS);
  const brakePhase = profile <= Math.max(0, closing) && profile < cruise;
  if (Number.isFinite(cruise) && !brakePhase) {
    const cruiseU = C * Math.sinh(cruise);
    const coastingNow = program.coasting === true;
    const enter = !coastingNow && errorMS < Math.max(COAST_ENTER_MS, COAST_ENTER_SHARE * cruiseU) && profile > cruise;
    const stay = coastingNow && errorMS < COAST_EXIT_SHARE * cruiseU && profile > closing;
    if (enter || stay) {
      errorMS = 0;
      return { aimRad, errorMS, phase: 'coast', distanceM: distance, closingMS, next: { ...program, coasting: true } };
    }
  }
  return { aimRad, errorMS, phase: brakePhase ? 'brake' : 'accelerate', distanceM: distance, closingMS, next: withoutCoast(program) };
}

/** The flip and burn's guidance, to another star (Milestone R) or inside one system (today's, unchanged). */
export function tripGuidance(vessel: VesselState, program: FlipBurnProgram, timeS: number, fullMS2: number, spoolS: number, sim: SimContext): FlipGuidance {
  if (relTripActive(vessel, program, sim)) {
    const guided = relFlipGuidance(vessel, program, timeS, fullMS2, spoolS, sim);
    // The program remembers that it came from another star, for when it reaches the target's system.
    if (guided) return guided.next.kind === 'flipBurn' ? { ...guided, next: { ...guided.next, interstellar: true } } : guided;
  }
  return flipGuidance(vessel, program, timeS, tripAccelMS2(program, fullMS2), spoolS, sim);
}

/** Straight-line or Kepler propagation (a body with no gravity, the space between the stars, moves the ship in a straight line). */
function propagate(start: { r: Vec2; v: Vec2 }, mu: number, dtS: number): { r: Vec2; v: Vec2 } {
  if (mu <= 0) return { r: { x: start.r.x + start.v.x * dtS, y: start.r.y + start.v.y * dtS }, v: start.v };
  return propagateKepler(start, mu, dtS);
}

/**
 * When a coasting trip to another star must burn again (world time, s): to brake, or to correct a drift past `COAST_EXIT_SHARE`
 * of the cruise speed. Searched along the coast (a straight line between the stars). Null when neither comes.
 */
export function relBrakeAtS(vessel: VesselState, program: FlipBurnProgram, timeS: number, fullMS2: number, spoolS: number, sim: SimContext): number | null {
  const system = sim.bodies;
  const body = getBody(system, vessel.bodyId);
  const start = vesselKinematics(vessel, timeS, sim);
  const accelMS2 = tripAccelMS2(program, fullMS2);
  const cruise = rapidityOfCruise(program);
  const cruiseU = Number.isFinite(cruise) ? C * Math.sinh(cruise) : Infinity;
  const margin = (atS: number): number => {
    const at = propagate(start, body.mu, atS - timeS);
    const { distance, dHat, w, closingMS } = tripState(at.r, at.v, vessel.bodyId, program, atS, sim);
    const profile = profileRapidity(accelMS2, distance - Math.max(0, closingMS) * spoolS);
    const u = toProper(w.x, w.y);
    const wantedU = C * Math.sinh(Math.min(cruise, profile));
    const drift = Math.hypot(dHat.x * wantedU - u.ux, dHat.y * wantedU - u.uy);
    return Math.min(profile - Math.max(0, closingRapidity(closingMS)), Number.isFinite(cruiseU) ? COAST_EXIT_SHARE * cruiseU - drift : Infinity);
  };
  if (margin(timeS) <= 0) return timeS;
  const now = tripState(start.r, start.v, vessel.bodyId, program, timeS, sim);
  const horizonS = (2 * now.distance) / Math.max(now.closingMS, 1);
  const samples = 256;
  let before = timeS;
  for (let index = 1; index <= samples; index += 1) {
    const t = timeS + (horizonS * index) / samples;
    if (margin(t) <= 0) {
      let lo = before;
      let hi = t;
      for (let iteration = 0; iteration < 60; iteration += 1) {
        const mid = (lo + hi) / 2;
        if (margin(mid) > 0) lo = mid;
        else hi = mid;
      }
      return lo;
    }
    before = t;
  }
  return null;
}

/** When a coasting flip and burn must burn again: to another star (Milestone R), or inside one system (today's, unchanged). */
export function tripBrakeAtS(vessel: VesselState, program: FlipBurnProgram, timeS: number, fullMS2: number, spoolS: number, sim: SimContext): number | null {
  if (relTripActive(vessel, program, sim)) {
    const star = starOf(sim.bodies, program.bodyId);
    const here = getBody(sim.bodies, vessel.bodyId);
    const { r, v } = vesselKinematics(vessel, timeS, sim);
    const bound = !here.isStar && !here.isSpace && (v.x ** 2 + v.y ** 2) / 2 - here.mu / Math.hypot(r.x, r.y) < 0;
    // Waiting to leave a planet: today's search for the escape burn's side of the orbit (the way to go is the same).
    if (bound) return brakeAtS(vessel, program, timeS, tripAccelMS2(program, fullMS2), spoolS, sim);
    if (star && !holds(sim.bodies, star.id, vessel.bodyId)) return relBrakeAtS(vessel, program, timeS, fullMS2, spoolS, sim);
  }
  return brakeAtS(vessel, program, timeS, tripAccelMS2(program, fullMS2), spoolS, sim);
}

/**
 * Why a trip to another star cannot be flown now, or null when it can; undefined when the trip is not to another star (today's
 * refusals then apply). The straight line must keep clear of the home star, and the engines must beat its pull.
 */
export function relFlipRefusal(vessel: VesselState, program: FlipBurnProgram, timeS: number, engines: readonly StackPart[], sim: SimContext): FlipRefusal | null | undefined {
  const system = sim.bodies;
  if (!interstellarTrip(system, vessel.bodyId, program.bodyId)) return undefined;
  if (!sim.catalog.tuning.relativity) return 'interstellar';
  const goal = getBody(system, program.bodyId);
  if (goal.isStar || goal.isSpace) return 'root';
  if (engines.length > 0 && !engines.every((engine) => engine.def.engine?.burnWarp === true)) return 'notBurnWarp';
  if (vessel.motion.kind !== 'physics') return null;
  const home = starOf(system, vessel.bodyId);
  if (!home) return null;
  // Positions relative to the home star.
  const parent = bodyStarStateAt(system, vessel.bodyId, timeS);
  const ship = { x: parent.r.x + vessel.motion.r.x, y: parent.r.y + vessel.motion.r.y };
  const homeAt = bodyRootStateAt(system, home.id, timeS).r;
  const arrive = arrivalPoint(system, program.bodyId, { x: homeAt.x + ship.x, y: homeAt.y + ship.y }, timeS);
  if (lineMissM(ship, { x: arrive.x - homeAt.x, y: arrive.y - homeAt.y }) < STAR_CLEAR_RADII * home.radiusM) return 'starInWay';
  const accelMS2 = tripAccelMS2(program, flipThrust(vessel, engines, sim).accelMS2);
  const pull = home.mu / Math.max(ship.x * ship.x + ship.y * ship.y, 1);
  if (accelMS2 < MIN_THRUST_TO_STAR_PULL * pull) return 'weakEngines';
  return null;
}

/**
 * Why the flip and burn cannot go on now, or null: a trip to another star has its own refusals; one inside a system today's. A trip
 * that came from another star flies on when the star is between the ship and the target: from that far in, a fast inner planet
 * passes behind the star again and again on the way (Gloam goes round Cinder in under three days), and a trip may not end there.
 */
export function tripRefusal(vessel: VesselState, program: FlipBurnProgram, timeS: number, engines: readonly StackPart[], sim: SimContext): FlipRefusal | null {
  const rel = relFlipRefusal(vessel, program, timeS, engines, sim);
  if (rel !== undefined) return rel;
  const refusal = flipRefusal(vessel, program, timeS, engines, sim);
  return refusal === 'starInWay' && program.interstellar === true ? null : refusal;
}
