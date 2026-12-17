import { getBody } from '../bodies/system';
import { inAtmosphere } from '../bodies/atmosphere';
import { FIXED_DT_S } from '../constants';
import { propagateKepler } from '../orbit/kepler';
import { elementsFromState } from '../orbit/elements';
import { vesselAssembly } from '../vessel/merged';
import { advanceVessel } from './advanceVessel';
import { burnStepAtS, heldAttitude } from './burnWarp';
import { countProgramStep, programAim, steerProgram, type BurnProgram } from './burnProgram';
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
}

/** At most this many burn steps are flown ahead. */
const MAX_STEPS = 3000;
/** Points drawn along the coast after the burn. */
const AFTER_POINTS = 96;

export function programPath(world: WorldState, sim: SimContext, asked: BurnProgram | null = null, maxSteps = MAX_STEPS): ProgramPath | null {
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
    if (vessel.motion.kind === 'physics') burn.push({ x: vessel.motion.r.x, y: vessel.motion.r.y, bodyId: vessel.bodyId });
  };
  mark();
  let complete = false;
  for (let step = 0; step < maxSteps; step += 1) {
    const aimed = steerProgram(vessel, timeS, FIXED_DT_S, sim, true).vessel;
    if (!aimed.burnProgram) {
      complete = true;
      vessel = aimed;
      break;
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
  return { burn, after: coast(vessel, sim), complete };
}

/** One orbit after the burn (or out to the edge of the sphere on an open path), as points. */
function coast(vessel: VesselState, sim: SimContext): ThrustPathPoint[] {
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
    points.push({ x: at.r.x, y: at.r.y, bodyId: vessel.bodyId });
  }
  return points;
}
