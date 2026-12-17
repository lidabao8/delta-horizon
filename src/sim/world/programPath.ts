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
/** Points drawn along the coast after the burn. */
const AFTER_POINTS = 96;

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
  const mark = (): void => {
    if (vessel.motion.kind === 'physics') burn.push({ x: vessel.motion.r.x, y: vessel.motion.r.y, bodyId: vessel.bodyId, timeS });
  };
  mark();
  // Where each step of a plan began: noted when the steered copy's step number moves on.
  const marks: PlanMark[] = [];
  const stepCount = program.kind === 'plan' ? program.steps.length : 0;
  const noteStep = (steered: VesselState): void => {
    if (program.kind !== 'plan' || steered.motion.kind !== 'physics') return;
    const plan = steered.burnProgram;
    const index = plan?.kind === 'plan' ? plan.index : stepCount;
    if (marks.length > 0 && marks[marks.length - 1]!.index === index) return;
    marks.push({ index, timeS, bodyId: steered.bodyId, r: steered.motion.r, v: steered.motion.v });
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
      const coasted = coastTo(aimed, timeS, Math.max(untilS, timeS + FIXED_DT_S), sim, burn);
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
    vessel = countProgramStep(lit, advanced, dtS, sim);
    timeS += dtS;
    const target = soiTarget(vessel, timeS, sim);
    if (target !== null) vessel = changeBody(vessel, target, timeS, sim);
    mark();
    const body = getBody(sim.bodies, vessel.bodyId);
    const { r } = vessel.motion as { r: { x: number; y: number } };
    if (inAtmosphere(body, Math.hypot(r.x, r.y) - body.radiusM)) break;
  }
  if (burn.length < 2 || vessel.motion.kind !== 'physics') return null;
  return { burn, after: coast(vessel, timeS, sim), complete, marks };
}

/** One orbit after the burn (or out to the edge of the sphere on an open path), as points. */
function coast(vessel: VesselState, fromS: number, sim: SimContext): ThrustPathPoint[] {
  if (vessel.motion.kind !== 'physics') return [];
  const body = getBody(sim.bodies, vessel.bodyId);
  const state = { r: vessel.motion.r, v: vessel.motion.v };
  const elements = elementsFromState(state, body.mu);
  const points: ThrustPathPoint[] = [];
  // A closed orbit: one period; an open one: until it leaves the sphere, at most a long while.
  const spanS = Number.isFinite(elements.periodS) ? elements.periodS : 3e7;
  for (let index = 0; index <= AFTER_POINTS; index += 1) {
    const at = propagateKepler(state, body.mu, (spanS * index) / AFTER_POINTS);
    const distanceM = Math.hypot(at.r.x, at.r.y);
    if (distanceM > body.soiRadiusM || distanceM < body.radiusM) break;
    points.push({ x: at.r.x, y: at.r.y, bodyId: vessel.bodyId, timeS: fromS + (spanS * index) / AFTER_POINTS });
  }
  return points;
}

/** Whether a plan's program step runs a program that rests (a coasting flip and burn). */
function resting(plan: BurnProgram & { kind: 'plan' }): boolean {
  const step = plan.steps[plan.index];
  return step?.kind === 'program' && plan.inner?.kind === 'flipBurn' && plan.inner.coasting === true;
}

/** Coast chunks drawn along a resting plan's orbit. */
const COAST_POINTS = 48;
/** Bisections finding where a coast crosses a sphere's edge. */
const SOI_BISECTIONS = 24;

/**
 * The vessel coasted on its conic from `fromS` to `toS`, changing sphere where it crosses one, with a point at each chunk; null when
 * it would hit the body or its air first.
 */
function coastTo(given: VesselState, fromS: number, toS: number, sim: SimContext, points: ThrustPathPoint[]): { vessel: VesselState; timeS: number } | null {
  let vessel = given;
  let timeS = fromS;
  const chunkS = (toS - fromS) / COAST_POINTS;
  const along = (from: VesselState, dtS: number): VesselState => {
    const { r, v } = from.motion as { r: { x: number; y: number }; v: { x: number; y: number } };
    const at = propagateKepler({ r, v }, getBody(sim.bodies, from.bodyId).mu, dtS);
    return { ...from, motion: { kind: 'physics', r: at.r, v: at.v } };
  };
  for (let chunk = 0; chunk < COAST_POINTS + 8 && timeS < toS; chunk += 1) {
    const dtS = Math.min(chunkS, toS - timeS);
    let next = along(vessel, dtS);
    let nextS = timeS + dtS;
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
      if (target !== null) next = changeBody(next, target, nextS, sim);
    }
    vessel = next;
    timeS = nextS;
    const body = getBody(sim.bodies, vessel.bodyId);
    const { r } = vessel.motion as { r: { x: number; y: number } };
    const heightM = Math.hypot(r.x, r.y) - body.radiusM;
    if (heightM < 0 || inAtmosphere(body, heightM)) return null;
    points.push({ x: r.x, y: r.y, bodyId: vessel.bodyId, timeS });
  }
  return { vessel, timeS };
}
