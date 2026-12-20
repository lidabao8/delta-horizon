import { bodyRootStateAt, bodyStarStateAt, getBody, starOf, type Body, type BodySystem } from '../bodies/system';
import type { Vec2 } from '../math/vec2';
import { propagateKepler } from '../orbit/kepler';
import { enginesTogether } from '../vessel/deltaV';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import type { SimContext } from './context';
import { deltaVLeft } from './flightPlanning';
import { vesselKinematics } from './kinematics';
import type { VesselState } from './state';
import type { StackPart } from '../vessel/assemble';

/**
 * Flip and burn (2026-12-05, the user: "constant thrust flip and burn between 2 planets like in the expanse", with a coast when
 * fuel is short). One velocity-tracking law flies the whole trip, worked out from the target's and the ship's states relative
 * to the root body (continuous across changes of sphere):
 *
 *   wanted velocity = toward the target × min(cruise speed, √(2 · 0.8a · distance left to the arrival point))
 *   push            = along (wanted − actual)
 *
 * It accelerates toward the target, takes out sideways drift, and flips by itself when the stopping profile says brake. With a
 * cruise speed it stops pushing once it is that fast: the coast, flown on rails at any warp; warp stops for the braking (`brakeAtS`).
 * It arrives stopped `arrivalM` from the target's center and then turns into a Circularize program. A ship whose sphere does not
 * hold the target first burns prograde out of it.
 */

export interface FlipBurnProgram {
  readonly kind: 'flipBurn';
  readonly bodyId: string;
  /** The fastest it closes on the target (m/s); absent: no limit, burn all the way. */
  readonly cruiseMS?: number;
  /** Coasting at the cruise speed, engines off: the vessel may go on rails. */
  readonly coasting?: true;
  /** Milestone R: the proper acceleration chosen for a trip to another star (m/s²); absent: what the engines give. */
  readonly accelMS2?: number;
  /**
   * Milestone R: the trip began in another star system (set by the program, never by a command). Arriving from that far, the
   * star is often between the ship and a fast inner planet; the trip then flies on instead of ending (see `tripRefusal`).
   */
  readonly interstellar?: true;
  /**
   * Milestone I (the Gloam fix): a trip from another star has stopped at its staging point near the target's orbit and found the
   * way in clear, so it flies today's flip and burn from here. Absent: it is still on its way to the staging point, or waiting there.
   */
  readonly staged?: true;
}

/** Share of the full acceleration the stopping profile counts on: the rest is margin for gravity and mass change. */
export const PROFILE_SHARE = 0.8;
/** Coasting begins within this of the wanted velocity (m/s, or share of the cruise speed, whichever is more)... */
export const COAST_ENTER_MS = 2;
export const COAST_ENTER_SHARE = 0.002;
/** ...and ends (a correcting burn) when drift grows past this share of the cruise speed. */
export const COAST_EXIT_SHARE = 0.05;
/** A coast is begun only if it would last at least this long (s): deep in a planet's well it would not, and burning on is better than relighting. */
const MIN_COAST_S = 600;
const MIN_COAST_SAMPLES = 12;
/** Arrived: within this share past the arrival distance and this close to the wanted velocity (m/s). */
const ARRIVE_SLACK = 1.05;
const ARRIVE_MS = 2;
/** Departing a sphere: a planet's own surroundings where the push may not point at it, as a share of its sphere. */
export const NEAR_SHARE = 0.2;
/** Departing, the escape burn runs only while prograde lies within about 37° of the way the ship must go (cos). */
export const DEPART_LINED_COS = 0.8;
/** The share of the Δv on board the default cruise speed leaves spare (for the arrival's circle and corrections). */
const CRUISE_SPARE = 0.25;

/** How far from the target's center the trip ends (m): a quarter of its sphere, kept above its air and inside half the sphere. */
export function arrivalM(body: Body, accelMS2 = Infinity): number {
  // Milestone T: Lantern and the Maw have no planets; a trip there ends in a circle at their own arrival orbit, or farther out
  // where the body's pull is under a tenth of the ship's push (as for a star in the way): a straight-line approach can't brake
  // against a pull stronger than that, and the circle can't be reached from a stop. A 1 g ship circles Lantern at about 1.4×10⁹ m
  // and the Maw at about 1.2×10¹³ m; from there the player flies in.
  if (body.compact?.arrivalOrbitM !== undefined) {
    const weakPullM = accelMS2 > 0 ? Math.sqrt((MIN_THRUST_TO_STAR_PULL * body.mu) / accelMS2) : Infinity;
    return Math.min(0.5 * body.soiRadiusM, Math.max(body.compact.arrivalOrbitM, weakPullM));
  }
  const sphere = Number.isFinite(body.soiRadiusM) ? body.soiRadiusM : body.radiusM * 100;
  const floor = body.radiusM + (body.atmosphere?.topAltitudeM ?? 0) + 50_000;
  return Math.min(0.5 * sphere, Math.max(0.25 * sphere, floor));
}

/**
 * The default cruise speed toward `targetId` (m/s): the fastest the Δv on board allows with a quarter to spare. Leaving a body whose
 * sphere does not hold the target costs its escape first, and the velocity it starts with (that body's, relative to the target)
 * must be turned onto the line. The cost of cruise c: |c·d̂ − w| to get up to speed, c to stop, and the corrections against the
 * gravity the straight line fights (its mean pull along the line, times the trip's time). 0: not enough Δv for any cruise.
 */
export function flipBurnCruiseMS(
  vessel: VesselState,
  targetId: string,
  timeS: number,
  sim: SimContext,
  deltaVMS = deltaVLeft(vessel, 0, sim).totalVacuumMS,
): number {
  const system = sim.bodies;
  const { r, v } = vesselKinematics(vessel, timeS, sim);
  const here = getBody(system, vessel.bodyId);
  const departs = !holds(system, vessel.bodyId, targetId);
  const radiusM = Math.hypot(r.x, r.y);
  const escapeMS = departs ? Math.max(0, Math.sqrt((2 * here.mu) / radiusM) - Math.hypot(v.x, v.y)) : 0;
  const budget = (1 - CRUISE_SPARE) * deltaVMS - escapeMS;
  if (budget <= 0) return 0;
  // Departing, the ship leaves with its body's velocity; otherwise with its own.
  const start = departs ? { r: { x: 0, y: 0 }, v: { x: 0, y: 0 } } : { r, v };
  const { d, w } = relative(start.r, start.v, vessel.bodyId, targetId, timeS, system);
  const distance = Math.max(Math.hypot(d.x, d.y), 1);
  const pullMS2 = meanPullMS2(vessel.bodyId, start.r, targetId, timeS, system);
  const cost = (cruise: number): number =>
    Math.hypot((d.x / distance) * cruise - w.x, (d.y / distance) * cruise - w.y) + cruise + (pullMS2 * distance) / cruise;
  // The cheapest cruise (the cost falls, then rises), then the fastest one the budget still covers.
  let lo = 1;
  let hi = budget;
  for (let iteration = 0; iteration < 80; iteration += 1) {
    const a = lo + (hi - lo) / 3;
    const b = hi - (hi - lo) / 3;
    if (cost(a) < cost(b)) hi = b;
    else lo = a;
  }
  const cheapest = (lo + hi) / 2;
  if (cost(cheapest) > budget) return 0;
  lo = cheapest;
  hi = budget;
  for (let iteration = 0; iteration < 60; iteration += 1) {
    const mid = (lo + hi) / 2;
    if (cost(mid) <= budget) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * The mean pull (m/s²) along the straight line from a ship (`r` around `bodyId`) to `targetId`, of the body whose sphere holds
 * them both (the star, between planets), sampled along the line.
 */
function meanPullMS2(bodyId: string, r: Vec2, targetId: string, timeS: number, system: BodySystem): number {
  let sourceId: string | null = bodyId;
  while (sourceId !== null && !holds(system, sourceId, targetId)) sourceId = getBody(system, sourceId).parentId;
  if (sourceId === null) return 0;
  const source = bodyRootStateAt(system, sourceId, timeS).r;
  const parent = bodyRootStateAt(system, bodyId, timeS).r;
  const target = bodyRootStateAt(system, targetId, timeS).r;
  const from = { x: parent.x + r.x - source.x, y: parent.y + r.y - source.y };
  const to = { x: target.x - source.x, y: target.y - source.y };
  const mu = getBody(system, sourceId).mu;
  const samples = 64;
  let sum = 0;
  for (let index = 0; index < samples; index += 1) {
    const share = (index + 0.5) / samples;
    const x = from.x + (to.x - from.x) * share;
    const y = from.y + (to.y - from.y) * share;
    sum += mu / Math.max(x * x + y * y, 1);
  }
  return sum / samples;
}

/** Whether `targetId` is `bodyId` or lies within its sphere (a moon of it, say). */
export function holds(system: BodySystem, bodyId: string, targetId: string): boolean {
  for (let id: string | null = targetId; id !== null; id = getBody(system, id).parentId) if (id === bodyId) return true;
  return false;
}

/** The full acceleration the engines give (m/s²), and the longest spool-up a cold fusion engine still needs (s). */
export function flipThrust(vessel: VesselState, engines: readonly StackPart[], sim: SimContext): { accelMS2: number; spoolS: number } {
  const assembly = vesselAssembly(vessel, sim.catalog);
  const { thrustN } = enginesTogether(engines, 0);
  const massKg = massProps(assembly, vessel.propellant).massKg;
  let spoolS = 0;
  for (const engine of engines) {
    const fusion = engine.def.engine?.fusion;
    if (fusion && vessel.fusion?.[engine.instanceId]?.status !== 'hot') spoolS = Math.max(spoolS, fusion.spoolS);
  }
  return { accelMS2: massKg > 0 ? thrustN / massKg : 0, spoolS };
}

export type FlipPhase = 'depart' | 'accelerate' | 'coast' | 'brake';

export interface FlipGuidance {
  /** Where to push. */
  readonly aimRad: number;
  /** How far the velocity is from the wanted one (m/s): the throttle's measure. */
  readonly errorMS: number;
  readonly phase: FlipPhase;
  /** Distance to the arrival point, and the speed closing on it (m, m/s). */
  readonly distanceM: number;
  readonly closingMS: number;
  /** The program as it goes on: coasting set or cleared, or turned into Circularize on arrival. */
  readonly next: FlipBurnProgram | { readonly kind: 'circularize' };
}

/** Relative state of the ship to the target, root frame: `d` target − ship, `w` ship − target velocity. */
function relative(r: Vec2, v: Vec2, bodyId: string, targetId: string, timeS: number, system: BodySystem): { d: Vec2; w: Vec2 } {
  const parent = bodyRootStateAt(system, bodyId, timeS);
  const target = bodyRootStateAt(system, targetId, timeS);
  return {
    d: { x: target.r.x - parent.r.x - r.x, y: target.r.y - parent.r.y - r.y },
    w: { x: parent.v.x + v.x - target.v.x, y: parent.v.y + v.y - target.v.y },
  };
}

/** The same, for other modules (flight plans, 2026-12-17). */
export const relativeToTarget = relative;

/** Why a flip and burn cannot be flown now, or null when it can ('sameBody' is judged when it is set, in the command). */
export type FlipRefusal = 'root' | 'interstellar' | 'sameBody' | 'starInWay' | 'planetInWay' | 'weakEngines' | 'notBurnWarp';

/** The closest the straight line from `a` to `b` passes to the origin (m). */
export function lineMissM(a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq > 0 ? Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / lengthSq)) : 0;
  return Math.hypot(a.x + t * dx, a.y + t * dy);
}

/** The straight line to the target must keep this many of the star's radii clear of it. */
export const STAR_CLEAR_RADII = 3;
/** The engines must push at least this many times the star's pull where the ship is. */
export const MIN_THRUST_TO_STAR_PULL = 10;

export function flipRefusal(vessel: VesselState, program: FlipBurnProgram, timeS: number, engines: readonly StackPart[], sim: SimContext): FlipRefusal | null {
  const system = sim.bodies;
  // A star, or the space between the stars (Milestone N), is no place to arrive at, except a compact body with an arrival orbit
  // (Milestone T: Lantern and the Maw, which have no planets).
  const goal = getBody(system, program.bodyId);
  if ((goal.isStar && !arrivesAtStar(goal)) || goal.isSpace) return 'root';
  // Milestone N: a trip to another star system (or from the space between them) waits for Milestone R's planner.
  const star = starOf(system, vessel.bodyId);
  if (!star || star.id !== starOf(system, program.bodyId)?.id) return 'interstellar';
  if (engines.length > 0 && !engines.every((engine) => engine.def.engine?.burnWarp === true)) return 'notBurnWarp';
  if (vessel.motion.kind !== 'physics') return null;
  // Positions relative to the system's star (for Halcyon's system exactly the root-relative ones they always were).
  const parent = bodyStarStateAt(system, vessel.bodyId, timeS);
  const ship = {
    x: parent.r.x + vessel.motion.r.x,
    y: parent.r.y + vessel.motion.r.y,
  };
  const target = bodyStarStateAt(system, program.bodyId, timeS).r;
  // Only while the ship is out among the planets (inside the target's sphere the line no longer matters).
  if (!holds(system, program.bodyId, vessel.bodyId) && lineMissM(ship, target) < STAR_CLEAR_RADII * star.radiusM) return 'starInWay';
  // To a moon of the planet the ship orbits: the line must clear that planet and its air.
  const here = getBody(system, vessel.bodyId);
  if (vessel.bodyId !== star.id && vessel.bodyId !== program.bodyId && holds(system, vessel.bodyId, program.bodyId)) {
    const moon = bodyStarStateAt(system, program.bodyId, timeS).r;
    const local = { x: moon.x - parent.r.x, y: moon.y - parent.r.y };
    if (lineMissM(vessel.motion.r, local) < here.radiusM + (here.atmosphere?.topAltitudeM ?? 0) + 20_000) return 'planetInWay';
  }
  // Going into orbit round the star itself (Milestone T), its pull is what the ship comes to orbit in: no check against it.
  if (program.bodyId === star.id) return null;
  const { accelMS2 } = flipThrust(vessel, engines, sim);
  const pull = star.mu / Math.max(ship.x * ship.x + ship.y * ship.y, 1);
  if (accelMS2 < MIN_THRUST_TO_STAR_PULL * pull) return 'weakEngines';
  return null;
}

/** Milestone T: a star a flip and burn may end at, in a circle at its arrival orbit (Lantern, the Maw). */
export const arrivesAtStar = (body: Body): boolean => body.isStar && body.compact?.arrivalOrbitM !== undefined;

/** The flip and burn's guidance for a ship in physics at `timeS`, with full acceleration `accelMS2` and `spoolS` of spool-up to allow for. */
export function flipGuidance(vessel: VesselState, program: FlipBurnProgram, timeS: number, accelMS2: number, spoolS: number, sim: SimContext): FlipGuidance {
  const system = sim.bodies;
  const motion = vessel.motion as { r: Vec2; v: Vec2 };
  const here = getBody(system, vessel.bodyId);
  const target = getBody(system, program.bodyId);
  const { d, w } = relative(motion.r, motion.v, vessel.bodyId, program.bodyId, timeS, system);
  const distance = Math.hypot(d.x, d.y);
  const dHat = distance > 0 ? { x: d.x / distance, y: d.y / distance } : { x: 1, y: 0 };
  const closingMS = w.x * dHat.x + w.y * dHat.y;
  const arriveM = arrivalM(target, accelMS2);
  const leftM = Math.max(0, distance - arriveM);

  // Wanted velocity: toward the target at the stopping profile's speed (less what spool-up will cost), at most the cruise speed.
  const brakeM = Math.max(0, leftM - Math.max(0, closingMS) * spoolS);
  const profileMS = Math.sqrt(2 * PROFILE_SHARE * accelMS2 * brakeM);
  const cruise = program.cruiseMS ?? Infinity;
  const speedMS = Math.min(cruise, profileMS);
  let wanted = { x: dHat.x * speedMS, y: dHat.y * speedMS };
  // Arriving: within twice the arrival distance inside the target's sphere, the sideways speed of a circle at the arrival distance
  // is blended in, so the ship arrives in orbit instead of stopping and falling. The side is the way it already drifts.
  if (vessel.bodyId === program.bodyId && distance < 2 * arriveM) {
    const share = Math.min(1, Math.max(0, (2 * arriveM - distance) / arriveM));
    const side = dHat.x * w.y - dHat.y * w.x > 0 ? -1 : 1;
    // Tangent to the circle, pointing the way the drift goes (seen from the target, the ship moves the opposite way round).
    const tangent = { x: dHat.y * side, y: -dHat.x * side };
    const circleMS = Math.sqrt(target.mu / arriveM) * share;
    wanted = {
      x: wanted.x + tangent.x * circleMS,
      y: wanted.y + tangent.y * circleMS,
    };
  }
  const error = { x: wanted.x - w.x, y: wanted.y - w.y };
  let errorMS = Math.hypot(error.x, error.y);
  let aimRad = Math.atan2(error.y, error.x);

  // Departure: still bound to a body whose sphere does not hold the target, burn prograde out of it first, but only on the side of
  // the orbit where prograde points the way the ship must go (else the escape throws it backward); elsewhere wait, engines resting.
  if (!holds(system, vessel.bodyId, program.bodyId)) {
    const energy = (motion.v.x ** 2 + motion.v.y ** 2) / 2 - here.mu / Math.hypot(motion.r.x, motion.r.y);
    if (energy < 0) {
      const progradeRad = Math.atan2(motion.v.y, motion.v.x);
      const lined = errorMS > 0 && Math.cos(progradeRad - aimRad) >= DEPART_LINED_COS;
      // Waiting is flown like a coast (engines off, rails allowed); warp stops when the escape burn lines up (`brakeAtS`).
      return {
        aimRad: progradeRad,
        errorMS: lined ? Infinity : 0,
        phase: 'depart',
        distanceM: leftM,
        closingMS,
        next: lined ? withoutCoast(program) : { ...program, coasting: true },
      };
    }
  }

  // Leaving a planet for somewhere outside its sphere, never push at it while close: the part of the push toward its center is
  // dropped, unless the ship climbs away faster than the push could turn it back (trimming an overshoot of the cruise speed).
  if (!holds(system, vessel.bodyId, program.bodyId) && Number.isFinite(here.soiRadiusM)) {
    const rr = Math.hypot(motion.r.x, motion.r.y);
    const inward = -(Math.cos(aimRad) * motion.r.x + Math.sin(aimRad) * motion.r.y) / rr;
    const climbMS = (motion.v.x * motion.r.x + motion.v.y * motion.r.y) / rr;
    if (rr < NEAR_SHARE * here.soiRadiusM && inward > 0 && climbMS < errorMS) {
      const push = {
        x: Math.cos(aimRad) + (inward * motion.r.x) / rr,
        y: Math.sin(aimRad) + (inward * motion.r.y) / rr,
      };
      aimRad = Math.atan2(push.y, push.x);
    }
  }

  const brakePhase = profileMS <= Math.max(0, closingMS) && profileMS < cruise;
  if (vessel.bodyId === program.bodyId && distance <= ARRIVE_SLACK * arriveM && errorMS < ARRIVE_MS) {
    return {
      aimRad,
      errorMS,
      phase: 'brake',
      distanceM: leftM,
      closingMS,
      next: { kind: 'circularize' },
    };
  }
  // The coast: at the cruise speed with nothing to correct, the engines rest until braking (or drift needs a correction).
  if (Number.isFinite(cruise) && !brakePhase) {
    const coastingNow = program.coasting === true;
    const enter =
      !coastingNow &&
      errorMS < Math.max(COAST_ENTER_MS, COAST_ENTER_SHARE * cruise) &&
      profileMS > cruise &&
      coastLasts(motion, vessel.bodyId, program, timeS, accelMS2, spoolS, sim);
    const stay = coastingNow && errorMS < COAST_EXIT_SHARE * cruise && profileMS > closingMS;
    if (enter || stay) {
      errorMS = 0;
      return {
        aimRad,
        errorMS,
        phase: 'coast',
        distanceM: leftM,
        closingMS,
        next: { ...program, coasting: true },
      };
    }
  }
  return {
    aimRad,
    errorMS,
    phase: brakePhase ? 'brake' : 'accelerate',
    distanceM: leftM,
    closingMS,
    next: withoutCoast(program),
  };
}

export const withoutCoast = (program: FlipBurnProgram): FlipBurnProgram => {
  if (!program.coasting) return program;
  const { coasting: _dropped, ...rest } = program;
  return rest;
};

/**
 * When a coasting ship must burn again (world time, s): to brake, or to correct a coast that gravity has bent too far. Searched along
 * its coast (its own orbit and the target's, both analytic); null when neither comes. Rails warp stops a little before it.
 */
const brakeCache = new WeakMap<object, { key: string; atS: number | null }>();

export function brakeAtS(vessel: VesselState, program: FlipBurnProgram, timeS: number, accelMS2: number, spoolS: number, sim: SimContext): number | null {
  const motion = vessel.motion;
  if (motion.kind === 'physics') return searchBrake({ r: motion.r, v: motion.v }, timeS, null, vessel.bodyId, program, accelMS2, spoolS, sim).atS;
  if (motion.kind !== 'rails') return null;
  // On rails the search is a pure function of the saved orbit: windows of one horizon each, counted from its epoch, so a reload
  // or a new tick finds the same time, and a window with no stop in it is searched again once the ship is past it.
  const body = getBody(sim.bodies, vessel.bodyId);
  const epoch = { r: motion.r0, v: motion.v0 };
  const horizonS = searchBrake(epoch, motion.t0, null, vessel.bodyId, program, accelMS2, spoolS, sim, true).horizonS;
  const windowIndex = Number.isFinite(horizonS) && horizonS > 0 ? Math.max(0, Math.floor((timeS - motion.t0) / horizonS)) : 0;
  const key = `${program.bodyId}|${program.cruiseMS}|${accelMS2}|${spoolS}|${windowIndex}`;
  const cached = brakeCache.get(motion);
  let atS: number | null;
  if (cached && cached.key === key) atS = cached.atS;
  else {
    const anchorS = motion.t0 + windowIndex * horizonS;
    const start = windowIndex === 0 ? epoch : propagateKepler(epoch, body.mu, anchorS - motion.t0);
    atS = searchBrake(start, anchorS, horizonS, vessel.bodyId, program, accelMS2, spoolS, sim).atS;
    brakeCache.set(motion, { key, atS });
  }
  // A stop already passed in this window is due now.
  return atS === null ? null : Math.max(atS, timeS);
}

/**
 * The first time after `fromS` (the ship at `start` then) that a coast must end, searched over `horizonS` (or the horizon worked out
 * here: one orbit while waiting to depart, else twice the time to get there at the cruise speed). With `horizonOnly`, no search.
 */
function searchBrake(
  start: { r: Vec2; v: Vec2 },
  fromS: number,
  givenHorizonS: number | null,
  bodyId: string,
  program: FlipBurnProgram,
  accelMS2: number,
  spoolS: number,
  sim: SimContext,
  horizonOnly = false,
): { atS: number | null; horizonS: number } {
  const system = sim.bodies;
  const body = getBody(system, bodyId);
  const cruise = program.cruiseMS ?? Infinity;
  const energy = (start.v.x ** 2 + start.v.y ** 2) / 2 - body.mu / Math.hypot(start.r.x, start.r.y);
  const departing = energy < 0 && !holds(system, bodyId, program.bodyId);
  let horizonS = givenHorizonS;
  if (horizonS === null) {
    if (departing) horizonS = 2 * Math.PI * Math.sqrt((-body.mu / (2 * energy)) ** 3 / body.mu);
    else {
      const { d, w } = relative(start.r, start.v, bodyId, program.bodyId, fromS, system);
      const distance = Math.hypot(d.x, d.y);
      const closing = (w.x * d.x + w.y * d.y) / Math.max(distance, 1);
      // A coast that never closes in still drifts, and is corrected.
      horizonS = (2 * distance) / Math.max(closing, Number.isFinite(cruise) ? cruise : 1, 1);
    }
  }
  if (horizonOnly) return { atS: null, horizonS };
  // Waiting to depart: the escape burn's time, when prograde lines up with the way to go.
  const margin = departing
    ? (atS: number): number => {
        const at = propagateKepler(start, body.mu, atS - fromS);
        return DEPART_LINED_COS - departCos(at, bodyId, program, atS, accelMS2, spoolS, sim);
      }
    : coastMargin(start, bodyId, program, fromS, accelMS2, spoolS, sim);
  if (margin(fromS) <= 0) return { atS: fromS, horizonS };
  const samples = 256;
  let before = fromS;
  for (let index = 1; index <= samples; index += 1) {
    const t = fromS + (horizonS * index) / samples;
    if (margin(t) <= 0) {
      let lo = before;
      let hi = t;
      for (let iteration = 0; iteration < 48; iteration += 1) {
        const mid = (lo + hi) / 2;
        if (margin(mid) > 0) lo = mid;
        else hi = mid;
      }
      return { atS: lo, horizonS };
    }
    before = t;
  }
  return { atS: null, horizonS };
}

/**
 * Positive while a coast from `start` (the ship's state at `timeS`) may go on at a later time: the stopping profile still above the
 * closing speed, and the drift from the wanted velocity (gravity bends a coast) still under the share that calls for a correcting burn.
 */
function coastMargin(
  start: { r: Vec2; v: Vec2 },
  bodyId: string,
  program: FlipBurnProgram,
  timeS: number,
  accelMS2: number,
  spoolS: number,
  sim: SimContext,
): (atS: number) => number {
  const system = sim.bodies;
  const body = getBody(system, bodyId);
  const arriveM = arrivalM(getBody(system, program.bodyId), accelMS2);
  const cruise = program.cruiseMS ?? Infinity;
  return (atS) => {
    const at = propagateKepler(start, body.mu, atS - timeS);
    const { d, w } = relative(at.r, at.v, bodyId, program.bodyId, atS, system);
    const distance = Math.max(Math.hypot(d.x, d.y), 1);
    const closing = (w.x * d.x + w.y * d.y) / distance;
    const left = Math.max(0, distance - arriveM - Math.max(0, closing) * spoolS);
    const profile = Math.sqrt(2 * PROFILE_SHARE * accelMS2 * left);
    const speed = Math.min(cruise, profile);
    const drift = Math.hypot((d.x / distance) * speed - w.x, (d.y / distance) * speed - w.y);
    return Math.min(profile - Math.max(0, closing), Number.isFinite(cruise) ? COAST_EXIT_SHARE * cruise - drift : Infinity);
  };
}

/** Whether a coast begun now would last at least `MIN_COAST_S` (sampled), so the engines are not shut down and relit over and over. */
function coastLasts(
  start: { r: Vec2; v: Vec2 },
  bodyId: string,
  program: FlipBurnProgram,
  timeS: number,
  accelMS2: number,
  spoolS: number,
  sim: SimContext,
): boolean {
  const margin = coastMargin(start, bodyId, program, timeS, accelMS2, spoolS, sim);
  for (let index = 1; index <= MIN_COAST_SAMPLES; index += 1) {
    if (margin(timeS + (MIN_COAST_S * index) / MIN_COAST_SAMPLES) <= 0) return false;
  }
  return true;
}

/** Departing: the cosine between prograde and the push the ship needs (toward the wanted velocity), at a state around its body. */
function departCos(
  at: { r: Vec2; v: Vec2 },
  bodyId: string,
  program: FlipBurnProgram,
  timeS: number,
  accelMS2: number,
  spoolS: number,
  sim: SimContext,
): number {
  const { d, w } = relative(at.r, at.v, bodyId, program.bodyId, timeS, sim.bodies);
  const distance = Math.max(Math.hypot(d.x, d.y), 1);
  const closing = (w.x * d.x + w.y * d.y) / distance;
  const left = Math.max(0, distance - arrivalM(getBody(sim.bodies, program.bodyId), accelMS2) - Math.max(0, closing) * spoolS);
  const speed = Math.min(program.cruiseMS ?? Infinity, Math.sqrt(2 * PROFILE_SHARE * accelMS2 * left));
  const error = {
    x: (d.x / distance) * speed - w.x,
    y: (d.y / distance) * speed - w.y,
  };
  const size = Math.hypot(error.x, error.y) * Math.hypot(at.v.x, at.v.y);
  return size > 0 ? (error.x * at.v.x + error.y * at.v.y) / size : 1;
}
