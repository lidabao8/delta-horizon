import { getBody } from '../bodies/system';
import { inAtmosphere } from '../bodies/atmosphere';
import { FIXED_DT_S } from '../constants';
import { propagateKepler } from '../orbit/kepler';
import { elementsFromState } from '../orbit/elements';
import { vesselAssembly } from '../vessel/merged';
import { advanceVessel } from './advanceVessel';
import { burnStepAtS, heldAttitude } from './burnWarp';
import { countProgramStep, programAim, programBrakeAtS, steerProgram, type BurnProgram } from './burnProgram';
import { planRests } from './burnPlan';
import type { SimContext } from './context';
import { stepFusionEngines } from './fusionIgnition';
import { vesselKinematics } from './kinematics';
import { changeBody, soiTarget } from './soi';
import { nodeVector } from './maneuverInfo';
import { burnNode } from './nodes';
import { activeVessel, type VesselState, type WorldState } from './state';
import type { ThrustPathPoint } from './thrustPath';

/**
 * The finite-burn path of a burn program (2026-12-05, `docs/design-constant-thrust.md` part 2), for the map: the flown vessel is
 * flown ahead on a copy, with the same program code and step as burn warp (`burnStepAtS`, the nose held on the aim), from the
 * program's start until it ends, then coasted along the orbit it leaves. For a node without a program, `node` asks for the
 * path a "Burn the node" program would fly. Chemical engines are stepped the same way here (in flight they burn in physics at
 * 60 Hz), so their drawn path is close to the flown one but not identical.
 */
export interface ProgramPath {
  /** The burn, from its start to its end. */
  readonly burn: readonly ThrustPathPoint[];
  /** One orbit (or the way out of the sphere) after the burn, coasting. */
  readonly after: readonly ThrustPathPoint[];
  /** Whether the program reached its target within the steps allowed (false: cut short, the path shows how far it got). */
  readonly complete: boolean;
  /** A flight plan's steps where each began on the path, and (index = the step count) where the plan ended (2026-12-17). */
  readonly marks: readonly PlanMark[];
  /** For each step of a flight plan, how long its engine runs on the path (s), by step number (2026-12-17). */
  readonly stepBurnS: readonly number[];
}

/** Where a plan's step began on its path: its number, the world time, and the vessel's state relative to its body then. */
export interface PlanMark {
  readonly index: number;
  readonly timeS: number;
  readonly bodyId: string;
  readonly r: { readonly x: number; readonly y: number };
  readonly v: { readonly x: number; readonly y: number };
}

/** At most this many burn steps are flown ahead. */
const MAX_STEPS = 3000;

export function programPath(world: WorldState, sim: SimContext, asked: BurnProgram | null = null, maxSteps = MAX_STEPS): ProgramPath | null {
  const job = programPathJob(world, sim, asked, maxSteps);
  for (;;) {
    const next = job.next();
    if (next.done) return next.value;
  }
}

/** Steps flown between two pauses of a path job. */
const JOB_CHUNK = 50;

/**
 * The same path as a job (2026-12-17) that pauses every few dozen steps, so the map can fly a long plan ahead a little each frame
 * without a stall; it returns the path when done.
 */
export function* programPathJob(world: WorldState, sim: SimContext, asked: BurnProgram | null = null, maxSteps = MAX_STEPS): Generator<void, ProgramPath | null> {
  const flown = activeVessel(world);
  const program = asked ?? flown?.burnProgram ?? null;
  if (!flown || !program || flown.motion.kind === 'landed' || !sim.catalog.tuning.fusion) return null;
  let timeS = world.timeS;
  const now = vesselKinematics(flown, timeS, sim);
  let vessel: VesselState = { ...flown, burnProgram: program, motion: { kind: 'physics', r: now.r, v: now.v } };

  // A node not yet begun: coast on the orbit to its start.
  const waitS = programAim(vessel, program, timeS, sim).waitS;
  if (waitS > 0) {
    const body = getBody(sim.bodies, vessel.bodyId);
    const at = propagateKepler({ r: now.r, v: now.v }, body.mu, waitS);
    timeS += waitS;
    vessel = { ...vessel, motion: { kind: 'physics', r: at.r, v: at.v } };
  }

  // In the copy the node's burn has begun: its Δv is fixed in space from here, as it is in flight once thrust starts.
  const node = program.kind === 'node' ? burnNode(vessel) : null;
  if (node && !node.remaining) vessel = { ...vessel, nodes: [{ ...node, remaining: nodeVector(vessel, node, timeS, sim) }, ...vessel.nodes.slice(1)] };

  const burn: ThrustPathPoint[] = [];
  const mark = (lit = false, step?: number): void => {
    if (vessel.motion.kind === 'physics') burn.push({ x: vessel.motion.r.x, y: vessel.motion.r.y, bodyId: vessel.bodyId, timeS, ...(lit ? { lit } : {}), ...(step !== undefined ? { step } : {}) });
  };
  mark(false, program.kind === 'plan' ? program.index : undefined);
  // Where each step of a plan began: noted when the steered copy's step number moves on.
  const marks: PlanMark[] = [];
  const stepCount = program.kind === 'plan' ? program.steps.length : 0;
  const stepBurnS: number[] = Array.from({ length: stepCount }, () => 0);
  const noteStep = (steered: VesselState): void => {
    if (program.kind !== 'plan' || steered.motion.kind !== 'physics') return;
    const plan = steered.burnProgram;
    const index = plan?.kind === 'plan' ? plan.index : stepCount;
    const last = marks.length > 0 ? marks[marks.length - 1]!.index : -1;
    if (last === index) return;
    // Steps passed within one tick (a burn of no Δv yet, 2026-12-17: a new burn had no handles) get a mark each, at the same place.
    for (let at = index > last ? last + 1 : index; at <= index; at += 1) {
      marks.push({ index: at, timeS, bodyId: steered.bodyId, r: steered.motion.r, v: steered.motion.v });
    }
  };
  let complete = false;
  for (let step = 0; step < maxSteps; step += 1) {
    if (step > 0 && step % JOB_CHUNK === 0) yield;
    const aimed = steerProgram(vessel, timeS, FIXED_DT_S, sim, true).vessel;
    noteStep(aimed);
    if (!aimed.burnProgram) {
      complete = true;
      vessel = aimed;
      break;
    }
    // A flight plan's coast (or a brake step waiting) is flown along the orbit to where it acts again (2026-12-17), as rails warp does.
    if (aimed.burnProgram.kind === 'plan' && (planRests(aimed.burnProgram) || resting(aimed.burnProgram))) {
      const untilS = programBrakeAtS(aimed, timeS, sim);
      if (untilS === null) {
        // Nothing more within reach along the orbit: the path goes on as the coast after it.
        vessel = aimed;
        break;
      }
      const coasted = coastTo(aimed, timeS, Math.max(untilS, timeS + FIXED_DT_S), sim, burn, aimed.burnProgram.index);
      if (!coasted) break;
      vessel = coasted.vessel;
      timeS = coasted.timeS;
      continue;
    }
    const dtS = burnStepAtS({ ...aimed, throttle: 1 }, timeS, sim, world.rules.infinitePropellant === true);
    const given = steerProgram(vessel, timeS, dtS, sim, true).vessel;
    const lit = stepFusionEngines(given, vesselAssembly(given, sim.catalog), timeS, world.rules.infinitePropellant === true).vessel;
    const advanced = advanceVessel(heldAttitude(lit), timeS, dtS, sim, null, world.rules).vessel;
    if (!advanced || advanced.motion.kind !== 'physics') break;
    // Engine on in this step (2026-12-17): the map draws these parts of the path bright, and each step's burn time is summed.
    const firing = given.throttle > 0;
    const planStep = given.burnProgram?.kind === 'plan' ? given.burnProgram.index : undefined;
    if (firing && planStep !== undefined && planStep < stepCount) stepBurnS[planStep]! += dtS;
    fillBurnStep(lit, advanced, timeS, dtS, sim, burn, firing, planStep);
    vessel = countProgramStep(lit, advanced, dtS, sim);
    timeS += dtS;
    const target = soiTarget(vessel, timeS, sim);
    if (target !== null) {
      // The same moment in both spheres (2026-12-18, the user: "path disconnected at soi change"): the map joins the two there.
      mark(firing, planStep);
      vessel = changeBody(vessel, target, timeS, sim);
    }
    mark(firing, planStep);
    const body = getBody(sim.bodies, vessel.bodyId);
    const { r } = vessel.motion as { r: { x: number; y: number } };
    if (inAtmosphere(body, Math.hypot(r.x, r.y) - body.radiusM)) break;
  }
  if (burn.length < 2 || vessel.motion.kind !== 'physics') return null;
  return { burn, after: coast(vessel, timeS, sim), complete, marks, stepBurnS };
}

/**
 * The coast after the burn, as points: one orbit, or on a path that leaves the sphere, on out of it and one orbit (or a long
 * while) around the body it goes to (2026-12-17, the user: at escape "the dashed orange line just disappears"). It ends where
 * it would hit a body or its air.
 */
function coast(vessel: VesselState, fromS: number, sim: SimContext): ThrustPathPoint[] {
  if (vessel.motion.kind !== 'physics') return [];
  const points: ThrustPathPoint[] = [{ x: vessel.motion.r.x, y: vessel.motion.r.y, bodyId: vessel.bodyId, timeS: fromS }];
  let current = vessel;
  let timeS = fromS;
  for (let leg = 0; leg < AFTER_LEGS; leg += 1) {
    const { r, v } = current.motion as { r: { x: number; y: number }; v: { x: number; y: number } };
    const elements = elementsFromState({ r, v }, getBody(sim.bodies, current.bodyId).mu);
    const spanS = Number.isFinite(elements.periodS) && elements.periodS > 0 ? elements.periodS : OPEN_SPAN_S;
    const went = coastAlong(current, timeS, timeS + spanS, sim, points, true);
    if (went.end !== 'changed') break;
    current = went.vessel;
    timeS = went.timeS;
  }
  return points;
}

/**
 * Points between the start and end of one long burn step, so a slow burn's path is as smooth as a coast's (2026-12-17): the
 * coast from the start, bent evenly onto the step's true end so the line stays joined.
 */
function fillBurnStep(from: VesselState, to: VesselState, fromS: number, dtS: number, sim: SimContext, points: ThrustPathPoint[], lit: boolean, step?: number): void {
  if (from.motion.kind !== 'physics' || to.motion.kind !== 'physics' || from.bodyId !== to.bodyId) return;
  const { r, v } = from.motion;
  const end = to.motion.r;
  const turnRad = Math.abs(Math.atan2(r.x * end.y - r.y * end.x, r.x * end.x + r.y * end.y));
  const count = Math.min(64, Math.ceil(turnRad / COAST_ARC_RAD));
  if (count < 2) return;
  const mu = getBody(sim.bodies, from.bodyId).mu;
  const coasted = propagateKepler({ r, v }, mu, dtS).r;
  const offset = { x: end.x - coasted.x, y: end.y - coasted.y };
  for (let index = 1; index < count; index += 1) {
    const share = index / count;
    const at = propagateKepler({ r, v }, mu, share * dtS).r;
    points.push({ x: at.x + share * offset.x, y: at.y + share * offset.y, bodyId: from.bodyId, timeS: fromS + share * dtS, ...(lit ? { lit } : {}), ...(step !== undefined ? { step } : {}) });
  }
}

/** Whether a plan's program step runs a program that rests (a coasting flip and burn). */
function resting(plan: BurnProgram & { kind: 'plan' }): boolean {
  const step = plan.steps[plan.index];
  return step?.kind === 'program' && plan.inner?.kind === 'flipBurn' && plan.inner.coasting === true;
}

/** Spheres a coast after the burn may pass into before it stops being drawn. */
const AFTER_LEGS = 3;
/** How long an open path (one that never comes back) is drawn for around the body it goes to. */
const OPEN_SPAN_S = 3e7;
/**
 * The most a drawn coast turns about its body between two points: half a degree of arc at the vessel's distance, wherever it is on
 * its orbit (2026-12-17, the user: a plan "in an elliptical orbit shows very few sided polygon steps"; points used to be even in
 * time, so they bunched at apoapsis and were far apart at periapsis).
 */
const COAST_ARC_RAD = Math.PI / 360;
/** At most this many points in one drawn coast; a coast of many orbits takes longer steps to stay inside it. */
const MAX_COAST_POINTS = 4000;
/** Bisections finding where a coast crosses a sphere's edge. */
const SOI_BISECTIONS = 24;

/**
 * The vessel coasted on its conic from `fromS` to `toS`, changing sphere where it crosses one (or stopping there, with
 * `stopOnChange`), with a point at each step; how it ended: at `toS`, at a change of sphere, or at the ground or the air.
 */
function coastAlong(
  given: VesselState,
  fromS: number,
  toS: number,
  sim: SimContext,
  points: ThrustPathPoint[],
  stopOnChange = false,
  step?: number,
): { vessel: VesselState; timeS: number; end: 'time' | 'changed' | 'ground' } {
  const tag = step !== undefined ? { step } : {};
  let vessel = given;
  let timeS = fromS;
  const shortestS = (toS - fromS) / MAX_COAST_POINTS;
  const along = (from: VesselState, dtS: number): VesselState => {
    const { r, v } = from.motion as { r: { x: number; y: number }; v: { x: number; y: number } };
    const at = propagateKepler({ r, v }, getBody(sim.bodies, from.bodyId).mu, dtS);
    return { ...from, motion: { kind: 'physics', r: at.r, v: at.v } };
  };
  for (let count = 0; count < MAX_COAST_POINTS + 16 && timeS < toS; count += 1) {
    const { r, v } = vessel.motion as { r: { x: number; y: number }; v: { x: number; y: number } };
    const speed = Math.hypot(v.x, v.y);
    const arcS = speed > 0 ? (COAST_ARC_RAD * Math.hypot(r.x, r.y)) / speed : toS - timeS;
    const dtS = Math.min(Math.max(arcS, shortestS, 1e-3), toS - timeS);
    let next = along(vessel, dtS);
    let nextS = timeS + dtS;
    let changed = false;
    if (soiTarget(next, nextS, sim) !== null) {
      // Find the crossing: the last time still inside, then step over it.
      let lowS = 0;
      let highS = dtS;
      for (let i = 0; i < SOI_BISECTIONS; i += 1) {
        const midS = (lowS + highS) / 2;
        if (soiTarget(along(vessel, midS), timeS + midS, sim) !== null) highS = midS;
        else lowS = midS;
      }
      next = along(vessel, highS);
      nextS = timeS + highS;
      const target = soiTarget(next, nextS, sim);
      if (target !== null) {
        // The last point inside, so the line reaches the edge, then the first one in the new sphere.
        const inside = along(vessel, lowS);
        const { r: edge } = inside.motion as { r: { x: number; y: number } };
        points.push({ x: edge.x, y: edge.y, bodyId: inside.bodyId, timeS: timeS + lowS, ...tag });
        next = changeBody(next, target, nextS, sim);
        changed = true;
      }
    }
    vessel = next;
    timeS = nextS;
    const body = getBody(sim.bodies, vessel.bodyId);
    const { r: at } = vessel.motion as { r: { x: number; y: number } };
    const heightM = Math.hypot(at.x, at.y) - body.radiusM;
    if (heightM < 0 || inAtmosphere(body, heightM)) return { vessel, timeS, end: 'ground' };
    points.push({ x: at.x, y: at.y, bodyId: vessel.bodyId, timeS, ...tag });
    if (changed && stopOnChange) return { vessel, timeS, end: 'changed' };
  }
  return { vessel, timeS, end: 'time' };
}

/** The vessel coasted from `fromS` to `toS` (see `coastAlong`), with its points; null when it would hit the body or its air first. */
function coastTo(given: VesselState, fromS: number, toS: number, sim: SimContext, points: ThrustPathPoint[], step?: number): { vessel: VesselState; timeS: number } | null {
  const result = coastAlong(given, fromS, toS, sim, points, false, step);
  return result.end === 'ground' ? null : { vessel: result.vessel, timeS: result.timeS };
}

/** How long one step of a flight plan lasts on its path, and how long its engine runs in that time (s). */
export interface PlanStepSpan {
  readonly index: number;
  readonly startS: number;
  /** From the step's start to the next step's start; null where the path ends first. */
  readonly spanS: number | null;
  readonly burnS: number;
}

/** Each marked step's time on the path (2026-12-17, the user: "show the duration of each step with flip and burn"). */
export function planStepSpans(path: ProgramPath): PlanStepSpan[] {
  const starts = new Map<number, number>();
  for (const mark of path.marks) if (!starts.has(mark.index)) starts.set(mark.index, mark.timeS);
  const spans: PlanStepSpan[] = [];
  for (const [index, startS] of starts) {
    if (index >= path.stepBurnS.length) continue;
    const nextS = starts.get(index + 1);
    spans.push({ index, startS, spanS: nextS === undefined ? null : nextS - startS, burnS: path.stepBurnS[index] ?? 0 });
  }
  return spans;
}
