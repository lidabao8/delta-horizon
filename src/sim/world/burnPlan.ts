import { getBody, type BodySystem } from '../bodies/system';
import { angleDelta } from '../math/angles';
import type { Vec2 } from '../math/vec2';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { propagateKepler } from '../orbit/kepler';
import type { Assembly, StackPart } from '../vessel/assemble';
import { vesselAssembly } from '../vessel/merged';
import { burnTurnRad } from './advanceVessel';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { arrivalM, flipThrust, holds, NEAR_SHARE, PROFILE_SHARE, relativeToTarget } from './flipBurn';
import type { VesselState } from './state';

/**
 * Flight plans (2026-12-17, the user: "plan and have the ship automatically execute maneuvers, such as full thrust to the halfway
 * point, automatically flip, then decelerate until near target, then coast before insertion burn, you should be able to plan the
 * thrust, direction etc, and see the path it goes"). A plan is a list of steps flown one after the other by the burn program
 * machinery (`burnProgram.ts`), for the flown vessel only:
 *
 *   burn    point one way (prograde, toward the target, against the velocity relative to the target...) at a chosen throttle,
 *           until a condition is met (a time, a Δv, half way to the target, within a distance of it, a speed relative to it)
 *   coast   engines off, the nose turned ahead for the next step, until a condition (or the point where the next step must brake);
 *           flown on rails at any warp, which stops a little before the coast ends
 *   brake   a guided stop at the target: it brakes along the stopping profile (its own throttle), takes out sideways drift, and
 *           arrives moving along a circle at the stop distance inside the target's sphere; it waits, engines off, while early
 *   program one of the single programs (Circularize, Escape, Raise apoapsis, Lower periapsis, Burn for Δv, Flip and burn, the node)
 *
 * Every step's end is judged at each physics or burn-warp step from the state then; nothing is scripted ahead, so the plan copes
 * with gravity and with what the engines really give. The map's path flies the same code ahead on a copy (`programPath.ts`).
 * Speeds and distances relative to the target are in the root frame, so a target round another star works (the stopping profile
 * is the relativistic one when relativity is on: it reduces to √(2·0.8a·d) at low speed).
 */

/** Where a burn step points. */
export type PlanAim = 'prograde' | 'retrograde' | 'radialOut' | 'radialIn' | 'toTarget' | 'fromTarget' | 'targetPrograde' | 'targetRetrograde';

/** When a burn or coast step ends. */
export type PlanUntil =
  /** After this many seconds (world time). */
  | { readonly kind: 'time'; readonly s: number }
  /** Until this world time (s): a point picked on the map's path (2026-12-17, format 34). */
  | { readonly kind: 'at'; readonly s: number }
  /** After this much Δv burned (burn steps only). */
  | { readonly kind: 'deltaV'; readonly ms: number }
  /** Half way from where the step began to the target's stop distance. */
  | { readonly kind: 'halfway' }
  /** This share (0 to 1) of the way from where the step began to the target's stop distance. */
  | { readonly kind: 'share'; readonly share: number }
  /** Within this distance of the target's center (m). */
  | { readonly kind: 'within'; readonly m: number }
  /** The speed relative to the target at least this (m/s). */
  | { readonly kind: 'speedAbove'; readonly ms: number }
  /** The speed relative to the target at most this (m/s). */
  | { readonly kind: 'speedBelow'; readonly ms: number }
  /** Coast steps only: when the next step must start braking to stop at the target. */
  | { readonly kind: 'brakePoint' };

/** A single program run as a plan step (never a plan). */
export type PlanStepProgram =
  | { readonly kind: 'node' }
  | { readonly kind: 'apoapsis'; readonly altitudeM: number; readonly escape?: true }
  | { readonly kind: 'periapsis'; readonly altitudeM: number }
  | { readonly kind: 'circularize' }
  | { readonly kind: 'deltaV'; readonly side: 'prograde' | 'retrograde'; readonly leftMS: number }
  | {
      readonly kind: 'flipBurn';
      readonly bodyId: string;
      readonly cruiseMS?: number;
      readonly coasting?: true;
      readonly accelMS2?: number;
      readonly interstellar?: true;
      readonly staged?: true;
    };

export type PlanStep =
  | { readonly kind: 'burn'; readonly aim: PlanAim; readonly throttle: number; readonly until: PlanUntil }
  | { readonly kind: 'coast'; readonly until: PlanUntil }
  /** `stopM`: the distance from the target's center to stop at; absent: the flip and burn's arrival distance. */
  | { readonly kind: 'brake'; readonly throttle: number; readonly stopM?: number }
  /**
   * A burn placed on the map like a maneuver node (2026-12-17): a Δv along prograde and radial out (m/s, either may be negative),
   * pushed at the same angle to prograde all through the burn, until the whole Δv is burned.
   */
  | { readonly kind: 'node'; readonly progradeMS: number; readonly radialMS: number; readonly throttle: number }
  | { readonly kind: 'program'; readonly program: PlanStepProgram };

export interface PlanProgram {
  readonly kind: 'plan';
  /** The body the target-relative aims and ends refer to; absent: the plan has none (only orbit-relative steps). */
  readonly targetId?: string;
  readonly steps: readonly PlanStep[];
  /** The step flown now. */
  readonly index: number;
  /** The step's start (world time, s); absent until it begins (set at the first step of the sim after it is reached). */
  readonly stepStartS?: number;
  /** Δv the step has burned (m/s). */
  readonly stepBurnedMS?: number;
  /** Distance to the target's center when the step began (m). */
  readonly stepStartDistanceM?: number;
  /** A program step's program as it runs. */
  readonly inner?: PlanStepProgram;
  /** A brake step waiting, engines off (the vessel may go on rails). */
  readonly resting?: true;
}

/** At most this many steps in a plan. */
export const MAX_PLAN_STEPS = 12;

/** The ship relative to a target, root frame: `d` target − ship, `w` ship − target velocity, and their sizes along the line. */
export interface TargetRelation {
  readonly distanceM: number;
  readonly dHat: Vec2;
  readonly w: Vec2;
  readonly closingMS: number;
  readonly speedMS: number;
}

export function targetRelation(r: Vec2, v: Vec2, bodyId: string, targetId: string, timeS: number, system: BodySystem): TargetRelation {
  const { d, w } = relativeToTarget(r, v, bodyId, targetId, timeS, system);
  const distanceM = Math.hypot(d.x, d.y);
  const dHat = distanceM > 0 ? { x: d.x / distanceM, y: d.y / distanceM } : { x: 1, y: 0 };
  return { distanceM, dHat, w, closingMS: w.x * dHat.x + w.y * dHat.y, speedMS: Math.hypot(w.x, w.y) };
}

/** The speed (m/s) from which `accelMS2` stops in `leftM` with the profile's margin: relativistic when relativity is on. */
export function stopSpeedMS(accelMS2: number, leftM: number, relativistic: boolean): number {
  const x = PROFILE_SHARE * Math.max(0, accelMS2) * Math.max(0, leftM);
  if (!relativistic) return Math.sqrt(2 * x);
  // c·tanh(acosh(1 + x/c²)) = c·√(y(2 + y))/(1 + y), y = x/c²: exact at every speed, √(2x) at low ones.
  const y = x / (SPEED_OF_LIGHT_MS * SPEED_OF_LIGHT_MS);
  return (SPEED_OF_LIGHT_MS * Math.sqrt(y * (2 + y))) / (1 + y);
}

/** The step a plan flies now, or null when it is past its last. */
export const currentStep = (plan: PlanProgram): PlanStep | null => plan.steps[plan.index] ?? null;

/** Whether a step needs the plan's target (its aim or its end refers to it). */
export function stepNeedsTarget(step: PlanStep): boolean {
  if (step.kind === 'brake') return true;
  if (step.kind === 'program' || step.kind === 'node') return false;
  const until = step.until.kind;
  if (until === 'halfway' || until === 'share' || until === 'within' || until === 'speedAbove' || until === 'speedBelow' || until === 'brakePoint') return true;
  return step.kind === 'burn' && (step.aim === 'toTarget' || step.aim === 'fromTarget' || step.aim === 'targetPrograde' || step.aim === 'targetRetrograde');
}

/** Whether a plan's numbers make sense: steps there, throttles in (0, 1], ends positive and finite, a target where one is needed. */
export function validPlan(plan: PlanProgram, system: BodySystem): boolean {
  if (plan.steps.length === 0 || plan.steps.length > MAX_PLAN_STEPS || plan.index !== 0) return false;
  if (plan.stepStartS !== undefined || plan.inner !== undefined || plan.resting !== undefined) return false;
  if (plan.targetId !== undefined && !system.list.some((body) => body.id === plan.targetId)) return false;
  return plan.steps.every((step) => {
    if (stepNeedsTarget(step) && plan.targetId === undefined) return false;
    if (step.kind === 'burn' || step.kind === 'brake' || step.kind === 'node') {
      if (!(Number.isFinite(step.throttle) && step.throttle > 0 && step.throttle <= 1)) return false;
    }
    if (step.kind === 'node') return Number.isFinite(step.progradeMS) && Number.isFinite(step.radialMS);
    if (step.kind === 'brake') return step.stopM === undefined || (Number.isFinite(step.stopM) && step.stopM > 0);
    if (step.kind === 'program') {
      const program = step.program;
      if (program.kind === 'flipBurn') return system.list.some((body) => body.id === program.bodyId) && program.interstellar === undefined && program.coasting === undefined;
      if (program.kind === 'deltaV') return Number.isFinite(program.leftMS) && program.leftMS > 0;
      if (program.kind === 'apoapsis' || program.kind === 'periapsis') return Number.isFinite(program.altitudeM);
      return true;
    }
    const until = step.until;
    if (until.kind === 'deltaV' && step.kind === 'coast') return false;
    if (until.kind === 'time') return Number.isFinite(until.s) && until.s > 0;
    if (until.kind === 'at') return Number.isFinite(until.s);
    if (until.kind === 'deltaV' || until.kind === 'speedAbove' || until.kind === 'speedBelow') return Number.isFinite(until.ms) && until.ms >= 0;
    if (until.kind === 'within') return Number.isFinite(until.m) && until.m > 0;
    if (until.kind === 'share') return Number.isFinite(until.share) && until.share > 0 && until.share < 1;
    return true;
  });
}

/** The full acceleration the plan's engines give now (m/s²), and their spool-up still to come (s). */
export function planThrust(vessel: VesselState, engines: readonly StackPart[], sim: SimContext): { accelMS2: number; spoolS: number } {
  return flipThrust(vessel, engines, sim);
}

/** Where the plan's target stop is, from the target's center (m): a brake step's own distance, else the flip and burn's arrival. */
export function stopDistanceM(plan: PlanProgram, step: PlanStep | null, accelMS2: number, sim: SimContext): number {
  if (step?.kind === 'brake' && step.stopM !== undefined) return step.stopM;
  if (plan.targetId === undefined) return 0;
  return arrivalM(getBody(sim.bodies, plan.targetId), accelMS2);
}

/** The step after the current one that a coast hands over to (its throttle sets the braking it plans for). */
const nextStep = (plan: PlanProgram): PlanStep | null => plan.steps[plan.index + 1] ?? null;

/** What a step's end needs to know about the ship now. */
interface Measured {
  /** World time now (s). */
  readonly nowS: number;
  readonly elapsedS: number;
  readonly burnedMS: number;
  readonly relation: TargetRelation | null;
  readonly arriveM: number;
  /** For a coast to the brake point: the speed the next step may close at, at the most. */
  readonly brakeSpeedMS: number;
  /** For a coast before a brake step: whether that step would act now (brake, or take out drift), as it would wake from its rest. */
  readonly brakeActs: boolean | null;
}

/** Whether the end of a burn or coast step has come. */
function untilMet(until: PlanUntil, plan: PlanProgram, m: Measured): boolean {
  const rel = m.relation;
  switch (until.kind) {
    case 'time':
      return m.elapsedS >= until.s;
    case 'at':
      return m.nowS >= until.s;
    case 'deltaV':
      return m.burnedMS >= until.ms - PLAN_DONE_MS;
    case 'halfway':
    case 'share': {
      if (!rel || plan.stepStartDistanceM === undefined) return true;
      const startLeft = plan.stepStartDistanceM - m.arriveM;
      const share = until.kind === 'share' ? until.share : 0.5;
      return rel.distanceM - m.arriveM <= startLeft * (1 - share);
    }
    case 'within':
      return rel === null || rel.distanceM <= until.m;
    case 'speedAbove':
      return rel === null || rel.speedMS >= until.ms;
    case 'speedBelow':
      return rel === null || rel.speedMS <= until.ms;
    case 'brakePoint':
      // Before a brake step: when it would act, braking or taking out the sideways drift that gravity and the target's own motion
      // build up over a long coast (it then rests again, on rails, until it must act once more). Before a burn: when its push
      // could just stop the speed relative to the target. After a burn toward the target (2026-12-18, the user: the ready-made flip
      // at halfway "overshoots, build in a safety margin"): when the brake after it, counting on 80% of its thrust, must start; that
      // is a little before halfway (4/9 of the way with even thrust), so the brake keeps a fifth of its thrust spare for the flip and
      // for gravity, and the trip takes only a fraction of a percent longer.
      if (m.brakeActs !== null) return m.brakeActs;
      return rel === null || (rel.closingMS > 0 && rel.speedMS >= m.brakeSpeedMS);
  }
}

/** Below this left (m/s) a Δv end is met. */
const PLAN_DONE_MS = 0.1;
/** In physics the throttle stays shut until the nose is this close to the aim (rad), as for the single programs. */
const AIM_GATE_RAD = 0.1;
/** The throttle while turning with a hot fusion engine (zero would put it out). */
const TURNING_FUSION_THROTTLE = 1e-3;
/** A brake step rests (engines off) once within this of its wanted velocity (m/s, or share of the speed), and wakes past these. */
const REST_ENTER_MS = 2;
const REST_ENTER_SHARE = 0.002;
const REST_EXIT_MS = 20;
const REST_EXIT_SHARE = 0.05;
/** A brake step has arrived within this share past its stop distance and this close to its wanted velocity (m/s). */
const ARRIVE_SLACK = 1.05;
const ARRIVE_MS = 2;
/** A brake step that has stopped relative to the target short of it ends (m/s). */
const STOPPED_MS = 1;

/** Measures what the current step's end depends on. */
function measure(vessel: VesselState, plan: PlanProgram, timeS: number, accelMS2: number, spoolS: number, sim: SimContext): Measured {
  const motion = vessel.motion as { r: Vec2; v: Vec2 };
  const relation = plan.targetId === undefined ? null : targetRelation(motion.r, motion.v, vessel.bodyId, plan.targetId, timeS, sim.bodies);
  const step = currentStep(plan);
  const after = nextStep(plan);
  const brakeAccel = accelMS2 * (after && (after.kind === 'burn' || after.kind === 'brake' || after.kind === 'node') ? after.throttle : 1);
  // A coast, or a burn that ends at the brake point (2026-12-18), measures to where the step after it stops.
  const handsOver = step?.kind === 'coast' || (step?.kind === 'burn' && step.until.kind === 'brakePoint');
  const arriveM = stopDistanceM(plan, handsOver && after ? after : step, accelMS2, sim);
  const brakeSpeedMS = relation ? stopSpeedMS(brakeAccel, relation.distanceM - arriveM, sim.catalog.tuning.relativity !== undefined) : Infinity;
  let brakeActs: boolean | null = null;
  if (step?.kind === 'coast' && after?.kind === 'brake' && relation) {
    const guided = brakeGuidance(vessel, plan, after, timeS, accelMS2, spoolS, sim);
    const scale = Math.max(relation.closingMS, 0);
    brakeActs = guided.arrived || guided.profileMS <= relation.closingMS || guided.errorMS >= Math.max(REST_EXIT_MS, REST_EXIT_SHARE * scale);
  }
  return {
    nowS: timeS,
    elapsedS: timeS - (plan.stepStartS ?? timeS),
    burnedMS: plan.stepBurnedMS ?? 0,
    relation,
    arriveM,
    brakeSpeedMS,
    brakeActs,
  };
}

/** The plan with its current step begun now: the clock and Δv counters set, the distance taken, a program step's program loaded. */
function begin(vessel: VesselState, plan: PlanProgram, timeS: number, sim: SimContext): PlanProgram {
  const step = currentStep(plan);
  const motion = vessel.motion as { r: Vec2; v: Vec2 };
  const distanceM = plan.targetId === undefined ? undefined : targetRelation(motion.r, motion.v, vessel.bodyId, plan.targetId, timeS, sim.bodies).distanceM;
  const { inner: _inner, resting: _resting, stepStartDistanceM: _distance, ...rest } = plan;
  return {
    ...rest,
    stepStartS: timeS,
    stepBurnedMS: 0,
    ...(distanceM !== undefined ? { stepStartDistanceM: distanceM } : {}),
    ...(step?.kind === 'program' ? { inner: step.program } : {}),
  };
}

/** The plan moved on to its next step (begun at the next sim step). */
function advance(plan: PlanProgram): PlanProgram {
  const { inner: _inner, resting: _resting, stepStartS: _start, stepBurnedMS: _burned, stepStartDistanceM: _distance, ...rest } = plan;
  return { ...rest, index: plan.index + 1 };
}

/** The push's direction for a burn step's aim (rad), or null when it has none (no target, no speed). */
export function aimRadFor(aim: PlanAim, vessel: VesselState, plan: PlanProgram, timeS: number, accelMS2: number, sim: SimContext): number | null {
  const motion = vessel.motion as { r: Vec2; v: Vec2 };
  const { r, v } = motion;
  switch (aim) {
    case 'prograde':
      return Math.hypot(v.x, v.y) > 0 ? Math.atan2(v.y, v.x) : null;
    case 'retrograde':
      return Math.hypot(v.x, v.y) > 0 ? Math.atan2(-v.y, -v.x) : null;
    case 'radialOut':
      return Math.atan2(r.y, r.x);
    case 'radialIn':
      return Math.atan2(-r.y, -r.x);
    default:
      break;
  }
  if (plan.targetId === undefined) return null;
  const rel = targetRelation(r, v, vessel.bodyId, plan.targetId, timeS, sim.bodies);
  switch (aim) {
    case 'fromTarget':
      return Math.atan2(-rel.dHat.y, -rel.dHat.x);
    case 'targetPrograde':
      return rel.speedMS > 0 ? Math.atan2(rel.w.y, rel.w.x) : null;
    case 'targetRetrograde':
      return rel.speedMS > 0 ? Math.atan2(-rel.w.y, -rel.w.x) : null;
    case 'toTarget': {
      // Toward the target, taking out the sideways drift first: the push is along (wanted − actual), the wanted velocity the
      // closing speed now plus a margin (a minute of the push), so most of the push goes along the line once the drift is gone.
      const marginMS = Math.max(accelMS2 * 60, 1);
      const wantMS = Math.max(rel.closingMS, 0) + marginMS;
      const error = { x: rel.dHat.x * wantMS - rel.w.x, y: rel.dHat.y * wantMS - rel.w.y };
      let aimRad = Math.atan2(error.y, error.x);
      aimRad = clearOfHome(vessel, plan.targetId, aimRad, Math.hypot(error.x, error.y), sim);
      return aimRad;
    }
    default:
      return null;
  }
}

/** A node step's Δv (m/s). */
export const nodeStepMS = (step: { readonly progradeMS: number; readonly radialMS: number }): number => Math.hypot(step.progradeMS, step.radialMS);

/** A node step's push (rad): at its angle to prograde now, with radial out away from the body; null with no Δv or no speed. */
export function nodeAimRad(step: { readonly progradeMS: number; readonly radialMS: number }, vessel: VesselState): number | null {
  const { r, v } = vessel.motion as { r: Vec2; v: Vec2 };
  const speed = Math.hypot(v.x, v.y);
  const distance = Math.hypot(r.x, r.y);
  if (nodeStepMS(step) === 0 || speed === 0 || distance === 0) return null;
  const x = (step.progradeMS * v.x) / speed + (step.radialMS * r.x) / distance;
  const y = (step.progradeMS * v.y) / speed + (step.radialMS * r.y) / distance;
  return Math.atan2(y, x);
}

/**
 * Leaving a planet for somewhere outside its sphere, never push at it while close (the flip and burn's rule): the part of the push
 * toward its center is dropped, unless the ship climbs away faster than the push could turn it back.
 */
function clearOfHome(vessel: VesselState, targetId: string, aimRad: number, errorMS: number, sim: SimContext): number {
  const here = getBody(sim.bodies, vessel.bodyId);
  if (holds(sim.bodies, vessel.bodyId, targetId) || !Number.isFinite(here.soiRadiusM)) return aimRad;
  const { r, v } = vessel.motion as { r: Vec2; v: Vec2 };
  const rr = Math.hypot(r.x, r.y);
  const inward = -(Math.cos(aimRad) * r.x + Math.sin(aimRad) * r.y) / rr;
  const climbMS = (v.x * r.x + v.y * r.y) / rr;
  if (rr < NEAR_SHARE * here.soiRadiusM && inward > 0 && climbMS < errorMS) {
    return Math.atan2(Math.sin(aimRad) + (inward * r.y) / rr, Math.cos(aimRad) + (inward * r.x) / rr);
  }
  return aimRad;
}

export interface BrakeGuidance {
  readonly aimRad: number;
  readonly errorMS: number;
  readonly arrived: boolean;
  readonly stoppedShort: boolean;
  /** The speed the stopping profile allows now, and the closing speed (m/s). */
  readonly profileMS: number;
}

/**
 * A brake step's guidance: the wanted velocity is toward the target at min(closing speed, stopping profile), so it only slows
 * (and takes out drift), never speeds up; inside the target's sphere and near the stop the speed of a circle there is blended in
 * sideways, the way the ship already drifts, so it arrives in orbit (as the flip and burn does).
 */
export function brakeGuidance(vessel: VesselState, plan: PlanProgram, step: PlanStep & { kind: 'brake' }, timeS: number, fullMS2: number, spoolS: number, sim: SimContext): BrakeGuidance {
  const motion = vessel.motion as { r: Vec2; v: Vec2 };
  const targetId = plan.targetId!;
  const rel = targetRelation(motion.r, motion.v, vessel.bodyId, targetId, timeS, sim.bodies);
  const accelMS2 = fullMS2 * step.throttle;
  const stopM = stopDistanceM(plan, step, accelMS2, sim);
  const leftM = Math.max(0, rel.distanceM - stopM - Math.max(0, rel.closingMS) * spoolS);
  const profileMS = stopSpeedMS(accelMS2, leftM, sim.catalog.tuning.relativity !== undefined);
  const speedMS = Math.min(profileMS, Math.max(0, rel.closingMS));
  let wanted = { x: rel.dHat.x * speedMS, y: rel.dHat.y * speedMS };
  const target = getBody(sim.bodies, targetId);
  if (vessel.bodyId === targetId && rel.distanceM < 2 * stopM) {
    const share = Math.min(1, Math.max(0, (2 * stopM - rel.distanceM) / stopM));
    const side = rel.dHat.x * rel.w.y - rel.dHat.y * rel.w.x > 0 ? -1 : 1;
    const tangent = { x: rel.dHat.y * side, y: -rel.dHat.x * side };
    const circleMS = Math.sqrt(target.mu / Math.max(stopM, 1)) * share;
    wanted = { x: wanted.x + tangent.x * circleMS, y: wanted.y + tangent.y * circleMS };
  }
  const error = { x: wanted.x - rel.w.x, y: wanted.y - rel.w.y };
  const errorMS = Math.hypot(error.x, error.y);
  const arrived = vessel.bodyId === targetId && rel.distanceM <= ARRIVE_SLACK * stopM && errorMS < ARRIVE_MS;
  const stoppedShort = !arrived && rel.speedMS < STOPPED_MS && rel.distanceM > ARRIVE_SLACK * stopM;
  return { aimRad: Math.atan2(error.y, error.x), errorMS, arrived, stoppedShort, profileMS };
}

/** What the plan does this step: the vessel set up (nose, throttle, plan state) or the plan ended, and its events. */
export interface PlanSteer {
  readonly vessel: VesselState;
  readonly events: SimEvent[];
}

/** Hooks into `burnProgram.ts` (kept out of this file's imports so the two modules do not load each other). */
export interface PlanHooks {
  /** Steers a single program as `steerProgram` does. */
  readonly steerSingle: (vessel: VesselState, timeS: number, dtS: number, sim: SimContext, snap: boolean) => { vessel: VesselState; events: SimEvent[] };
  readonly engines: (vessel: VesselState, assembly: Assembly) => StackPart[];
  readonly end: (vessel: VesselState, timeS: number, reason: 'done' | 'noEngine' | 'unreachable') => { vessel: VesselState; events: SimEvent[] };
}

/** Whether a fusion engine is hot on the vessel (a throttle of exactly zero would put it out). */
const fusionHot = (vessel: VesselState): boolean => vessel.fusion !== undefined && Object.values(vessel.fusion).some((state) => state.status === 'hot');

/** One step of a plan for the flown vessel in physics (see `steerProgram`). */
export function steerPlan(vessel: VesselState, given: PlanProgram, timeS: number, dtS: number, sim: SimContext, snap: boolean, hooks: PlanHooks): PlanSteer {
  const events: SimEvent[] = [];
  let plan = given;
  let current: VesselState = vessel;
  const assembly = vesselAssembly(vessel, sim.catalog);
  const engines = hooks.engines(vessel, assembly);
  const { accelMS2, spoolS } = planThrust(vessel, engines, sim);
  // At most one pass per step: each pass either flies the step or moves on to the next.
  for (let guard = 0; guard <= plan.steps.length; guard += 1) {
    const step = currentStep(plan);
    if (!step) {
      const ended = hooks.end({ ...current, burnProgram: plan }, timeS, 'done');
      return { vessel: ended.vessel, events: [...events, ...ended.events] };
    }
    if (plan.stepStartS === undefined) {
      plan = begin(current, plan, timeS, sim);
      events.push({ type: 'burnPlanStep', timeS, vesselId: vessel.id, index: plan.index, count: plan.steps.length });
    }

    if (step.kind === 'program') {
      const inner = plan.inner ?? step.program;
      const result = hooks.steerSingle({ ...current, burnProgram: inner }, timeS, dtS, sim, snap);
      const after = result.vessel.burnProgram;
      if (after) {
        if (after.kind === 'plan') throw new Error('a plan inside a plan');
        return { vessel: { ...result.vessel, burnProgram: { ...plan, inner: after } }, events: [...events, ...result.events] };
      }
      const reason = result.events.find((event) => event.type === 'burnProgramEnded');
      if (!reason || reason.type !== 'burnProgramEnded' || reason.reason !== 'done') {
        // The step's program could not go on: the plan ends with it (its message says why).
        return { vessel: result.vessel, events: [...events, ...result.events] };
      }
      current = result.vessel;
      plan = advance(plan);
      continue;
    }

    const m = measure(current, plan, timeS, accelMS2, spoolS, sim);
    if (step.kind === 'burn' || step.kind === 'coast') {
      if (untilMet(step.until, plan, m)) {
        plan = advance(plan);
        continue;
      }
    }

    if (step.kind === 'coast') {
      // Engines off, the nose turned to where the next step will push (a flip done before the burn, not during it).
      const after = nextStep(plan);
      const turnRad = burnTurnRad(current, assembly);
      let holdRad: number | null = null;
      if (after?.kind === 'burn') holdRad = aimRadFor(after.aim, current, plan, timeS, accelMS2, sim);
      else if (after?.kind === 'node') holdRad = nodeAimRad(after, current);
      else if (after?.kind === 'brake' && plan.targetId !== undefined) holdRad = brakeGuidance(current, plan, after, timeS, accelMS2, spoolS, sim).aimRad;
      const noseRad = holdRad === null ? (current.sasMode === 'hold' ? current.sasHoldAngleRad : current.angleRad) : holdRad - turnRad;
      return { vessel: { ...current, burnProgram: plan, throttle: 0, sasMode: 'hold', sasHoldAngleRad: noseRad }, events };
    }

    if (engines.length === 0) return endWith(hooks, current, plan, timeS, 'noEngine', events);
    if (engines.some((engine) => engine.def.engine?.solid)) return endWith(hooks, current, plan, timeS, 'unreachable', events);
    const turnRad = burnTurnRad(current, assembly);
    const hot = fusionHot(current);

    if (step.kind === 'brake') {
      const guided = brakeGuidance(current, plan, step, timeS, accelMS2, spoolS, sim);
      if (guided.arrived || guided.stoppedShort) {
        plan = advance(plan);
        continue;
      }
      const rel = m.relation!;
      const scale = Math.max(rel.closingMS, 0);
      const early = guided.profileMS > rel.closingMS;
      const restingNow = plan.resting === true;
      // It rests only when well ahead of the profile (by as much as would wake it), so it does not rest and wake by turns while
      // it follows the profile down (a fusion engine would go out and relight every step).
      const ahead = guided.profileMS - rel.closingMS > Math.max(REST_EXIT_MS, REST_EXIT_SHARE * scale);
      const enter = !restingNow && ahead && guided.errorMS < Math.max(REST_ENTER_MS, REST_ENTER_SHARE * scale);
      const stay = restingNow && early && guided.errorMS < Math.max(REST_EXIT_MS, REST_EXIT_SHARE * scale);
      if (enter || stay) {
        const rested: PlanProgram = { ...plan, resting: true };
        return { vessel: { ...current, burnProgram: rested, throttle: 0, sasMode: 'hold', sasHoldAngleRad: guided.aimRad - turnRad }, events };
      }
      const { resting: _resting, ...awake } = plan;
      const noseRad = guided.aimRad - turnRad;
      let throttle = accelMS2 > 0 ? Math.min(step.throttle, guided.errorMS / (accelMS2 * dtS)) : step.throttle;
      if (hot) throttle = Math.max(throttle, TURNING_FUSION_THROTTLE);
      if (!snap && Math.abs(angleDelta(current.angleRad, noseRad)) > AIM_GATE_RAD) throttle = hot ? TURNING_FUSION_THROTTLE : 0;
      return { vessel: { ...current, burnProgram: awake, throttle, sasMode: 'hold', sasHoldAngleRad: noseRad }, events };
    }

    if (step.kind === 'node') {
      const leftMS = nodeStepMS(step) - m.burnedMS;
      const aimRad = leftMS <= PLAN_DONE_MS ? null : nodeAimRad(step, current);
      if (aimRad === null) {
        plan = advance(plan);
        continue;
      }
      const noseRad = aimRad - turnRad;
      let throttle = accelMS2 > 0 ? Math.min(step.throttle, leftMS / (accelMS2 * dtS)) : step.throttle;
      throttle = Math.max(0, throttle);
      if (hot) throttle = Math.max(throttle, TURNING_FUSION_THROTTLE);
      if (!snap && Math.abs(angleDelta(current.angleRad, noseRad)) > AIM_GATE_RAD) throttle = hot ? TURNING_FUSION_THROTTLE : 0;
      return { vessel: { ...current, burnProgram: plan, throttle, sasMode: 'hold', sasHoldAngleRad: noseRad }, events };
    }

    // A burn step.
    const aimRad = aimRadFor(step.aim, current, plan, timeS, accelMS2, sim);
    if (aimRad === null) {
      // Nothing to point along (no speed relative to what the aim follows): the step is done.
      plan = advance(plan);
      continue;
    }
    const noseRad = aimRad - turnRad;
    let throttle = step.throttle;
    // The step that would pass a Δv or a time end is throttled back to land on it.
    if (step.until.kind === 'deltaV' && accelMS2 > 0) throttle = Math.min(throttle, (step.until.ms - m.burnedMS) / (accelMS2 * dtS));
    if (step.until.kind === 'time') throttle = Math.min(throttle, (step.throttle * (step.until.s - m.elapsedS)) / dtS);
    throttle = Math.max(0, throttle);
    if (hot) throttle = Math.max(throttle, TURNING_FUSION_THROTTLE);
    if (!snap && Math.abs(angleDelta(current.angleRad, noseRad)) > AIM_GATE_RAD) throttle = hot ? TURNING_FUSION_THROTTLE : 0;
    return { vessel: { ...current, burnProgram: plan, throttle, sasMode: 'hold', sasHoldAngleRad: noseRad }, events };
  }
  const ended = hooks.end({ ...current, burnProgram: plan }, timeS, 'done');
  return { vessel: ended.vessel, events: [...events, ...ended.events] };
}

function endWith(hooks: PlanHooks, vessel: VesselState, plan: PlanProgram, timeS: number, reason: 'noEngine' | 'unreachable', events: SimEvent[]): PlanSteer {
  const ended = hooks.end({ ...vessel, burnProgram: plan }, timeS, reason);
  return { vessel: ended.vessel, events: [...events, ...ended.events] };
}

/** Whether the plan rests now (engines off, the vessel may go on rails): a coast, or a brake step waiting. */
export function planRests(plan: PlanProgram): boolean {
  const step = currentStep(plan);
  return step?.kind === 'coast' || (step?.kind === 'brake' && plan.resting === true);
}

/**
 * When a resting plan must act again (world time, s), or null when not within the horizon searched: a coast's end, or the moment a
 * waiting brake step must brake (or correct its drift). Searched along the vessel's conic, with the target's own motion; rails
 * warp stops a little before it.
 */
const restCache = new WeakMap<object, { key: string; atS: number | null }>();

export function planRestEndAtS(vessel: VesselState, plan: PlanProgram, timeS: number, fullMS2: number, spoolS: number, sim: SimContext): number | null {
  const step = currentStep(plan);
  if (!step || !planRests(plan)) return null;
  if (step.kind === 'coast' && step.until.kind === 'time') return (plan.stepStartS ?? timeS) + step.until.s;
  if (step.kind === 'coast' && step.until.kind === 'at') return Math.max(step.until.s, timeS);
  const motion = vessel.motion;
  let start: { r: Vec2; v: Vec2 };
  let fromS: number;
  if (motion.kind === 'physics') {
    start = { r: motion.r, v: motion.v };
    fromS = timeS;
  } else if (motion.kind === 'rails') {
    start = { r: motion.r0, v: motion.v0 };
    fromS = motion.t0;
  } else return null;
  const key = `${plan.index}|${plan.stepStartS}|${fullMS2}|${spoolS}`;
  const cached = restCache.get(motion);
  let atS: number | null;
  if (cached && cached.key === key) atS = cached.atS;
  else {
    atS = searchRestEnd(start, fromS, vessel, plan, step, fullMS2, spoolS, sim);
    restCache.set(motion, { key, atS });
  }
  return atS === null ? null : Math.max(atS, timeS);
}

const REST_SAMPLES = 160;

function searchRestEnd(
  start: { r: Vec2; v: Vec2 },
  fromS: number,
  vessel: VesselState,
  plan: PlanProgram,
  step: PlanStep,
  fullMS2: number,
  spoolS: number,
  sim: SimContext,
): number | null {
  const body = getBody(sim.bodies, vessel.bodyId);
  const at = (t: number): { r: Vec2; v: Vec2 } => propagateKepler(start, body.mu, t - fromS);
  const margin = (t: number): number => {
    const state = at(t);
    const probe: VesselState = { ...vessel, motion: { kind: 'physics', r: state.r, v: state.v } };
    if (step.kind === 'brake') {
      const guided = brakeGuidance(probe, plan, step, t, fullMS2, spoolS, sim);
      const rel = targetRelation(state.r, state.v, vessel.bodyId, plan.targetId!, t, sim.bodies);
      const scale = Math.max(rel.closingMS, 0);
      return Math.min(guided.profileMS - rel.closingMS, Math.max(REST_EXIT_MS, REST_EXIT_SHARE * scale) - guided.errorMS);
    }
    if (step.kind !== 'coast') return -1;
    const m = measure(probe, plan, t, fullMS2, spoolS, sim);
    return untilMet(step.until, plan, { ...m, nowS: t, elapsedS: t - (plan.stepStartS ?? fromS) }) ? -1 : 1;
  };
  // The horizon: twice the time to the target at the closing speed now (or a long while), held inside the sphere it coasts in.
  let horizonS = 3e7;
  if (plan.targetId !== undefined) {
    const rel = targetRelation(start.r, start.v, vessel.bodyId, plan.targetId, fromS, sim.bodies);
    horizonS = Math.min(3e9, Math.max(3600, (2 * rel.distanceM) / Math.max(rel.closingMS, rel.speedMS * 0.1, 1)));
  }
  const soiM = Number.isFinite(body.soiRadiusM) ? body.soiRadiusM : Infinity;
  if (margin(fromS) <= 0) return fromS;
  let before = fromS;
  for (let index = 1; index <= REST_SAMPLES; index += 1) {
    const t = fromS + (horizonS * index) / REST_SAMPLES;
    const state = at(t);
    const distanceM = Math.hypot(state.r.x, state.r.y);
    // Out of the sphere, or into the body: the conic no longer holds; the search goes on from there once it is crossed.
    if (distanceM > soiM || distanceM < body.radiusM) return null;
    if (margin(t) <= 0) {
      let lo = before;
      let hi = t;
      for (let iteration = 0; iteration < 40; iteration += 1) {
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
