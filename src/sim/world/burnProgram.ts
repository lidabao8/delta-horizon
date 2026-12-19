import { airAt } from '../bodies/atmosphere';
import { getBody } from '../bodies/system';
import { angleDelta } from '../math/angles';
import type { Vec2 } from '../math/vec2';
import { burnTimeFor, enginesTogether } from '../vessel/deltaV';
import { feedPlan } from '../vessel/feed';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import type { Assembly, StackPart } from '../vessel/assemble';
import { NODE_DONE_BELOW_MS } from '../orbit/maneuver';
import { burnTurnRad, engineLit, engineStatus, engineSwitchedOff, netThrustN } from './advanceVessel';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { nodeInfo, nodeVector } from './maneuverInfo';
import { burnNode } from './nodes';
import { chargeOf } from './charge';
import { ignitionCost } from './fusionEngine';
import { extendedSet, powerSummary } from '../power/summary';
import type { VesselState } from './state';
import { vesselKinematics } from './kinematics';
import { flipThrust, type FlipBurnProgram, type FlipPhase, type FlipRefusal } from './flipBurn';
import { relTripActive, tripAccelMS2, tripBrakeAtS, tripGuidance, tripRefusal } from './relFlipBurn';
import { relTrip } from './relPlanner';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { currentStep, planRestEndAtS, planRests, planThrust, steerPlan, targetRelation, type PlanProgram, nodeStepMS } from './burnPlan';

/**
 * Burn programs (2026-12-05, `docs/design-constant-thrust.md` part 1): one simple instruction the sim carries out step by step for
 * the flown vessel, in physics and in burn warp. Each step it points the nose (SAS hold, or maneuver mode for a node) and sets the
 * throttle; the step that would pass the target is throttled back to land on it. The program ends, the throttle shut, when the
 * target is reached, when no engine can burn, or when the player takes the throttle or SAS. Steering is worked out from the orbit
 * at every step, so a long spiral works. Vessels without a program are never touched (the same object comes back).
 */
export type BurnProgram =
  /** Burn the first node: wait for its start, then burn it out. */
  | { readonly kind: 'node' }
  /** Prograde until the apoapsis is at least this high above the surface; `escape` instead: until the path leaves the sphere. */
  | {
      readonly kind: 'apoapsis';
      readonly altitudeM: number;
      readonly escape?: true;
    }
  /** Retrograde until the periapsis is at most this high. */
  | { readonly kind: 'periapsis'; readonly altitudeM: number }
  /** Toward a circle at the present height, whichever way that is. */
  | { readonly kind: 'circularize' }
  /** This much Δv (`leftMS` counts down) prograde or retrograde. */
  | {
      readonly kind: 'deltaV';
      readonly side: 'prograde' | 'retrograde';
      readonly leftMS: number;
    }
  /** Flip and burn to a body, with a coast at a cruise speed if one is set (`flipBurn.ts`). */
  | FlipBurnProgram
  /** A flight plan (2026-12-17): steps flown one after the other (`burnPlan.ts`). */
  | PlanProgram;

/** Every program but a plan: what a plan's program step runs. */
export type SingleProgram = Exclude<BurnProgram, PlanProgram>;

export type BurnProgramKind = BurnProgram['kind'];

/** Why a program ended. */
/** `noOrbit` (Milestone N): between the stars only Burn for Δv (and flip and burn's own refusal) applies; the rest need a conic. */
/** `noNavigation` (2026-12-19): a trip to another star waits for the Relativistic navigation research (Science and Career). */
export type BurnProgramEnd = 'done' | 'noEngine' | 'takenOver' | 'unreachable' | 'noOrbit' | 'noNavigation' | FlipRefusal;

/** A program is done with less than this left (m/s). */
export const PROGRAM_DONE_MS = 0.1;
/** In physics, the throttle stays nearly shut until the nose is this close to the aim (rad). */
const AIM_GATE_RAD = 0.1;
/** The throttle while turning to the aim: shut, or barely open for a hot fusion engine (zero throttle would put it out). */
const TURNING_FUSION_THROTTLE = 1e-3;

/** The radius a program aims for (m), or null for none. */
function targetRadiusM(program: BurnProgram, bodyRadiusM: number, soiRadiusM: number): number | null {
  if (program.kind === 'apoapsis') return program.escape ? soiRadiusM : bodyRadiusM + program.altitudeM;
  if (program.kind === 'periapsis') return Math.max(1, bodyRadiusM + program.altitudeM);
  return null;
}

/**
 * The speed along the present direction of flight that makes `R` an apsis (m/s), from energy and angular momentum:
 * s² = 2μ(1/r − 1/R) / (1 − k²/R²), with k = |r × v̂|. Null when no speed does.
 */
export function speedForApsisMS(r: Vec2, v: Vec2, radiusM: number, mu: number): number | null {
  const rr = Math.hypot(r.x, r.y);
  const speed = Math.hypot(v.x, v.y);
  if (speed <= 0) return null;
  const k = Math.abs(r.x * v.y - r.y * v.x) / speed;
  const denominator = 1 - (k / radiusM) ** 2;
  const s2 = (2 * mu * (1 / rr - 1 / radiusM)) / denominator;
  return Number.isFinite(s2) && s2 > 0 && denominator !== 0 ? Math.sqrt(s2) : null;
}

/** The velocity change that would make the orbit a circle at the present radius, in the present direction of travel. */
function circularizeVector(r: Vec2, v: Vec2, mu: number): Vec2 {
  const rr = Math.hypot(r.x, r.y);
  const h = r.x * v.y - r.y * v.x;
  const speed = Math.sqrt(mu / rr);
  const t = h >= 0 ? { x: -r.y / rr, y: r.x / rr } : { x: r.y / rr, y: -r.x / rr };
  return { x: t.x * speed - v.x, y: t.y * speed - v.y };
}

export interface ProgramAim {
  /** Signed Δv still to burn (m/s): an instant burn's worth now; 0 or less means reached (or passed). */
  readonly leftMS: number;
  /** The direction to push, or null while waiting. */
  readonly aimRad: number | null;
  /** Seconds until the burn starts (a node's start); 0 once it is time. */
  readonly waitS: number;
  /** The target cannot be reached by burning this way. */
  readonly unreachable?: true;
}

/** Where the program points and what it has left, for a vessel in physics at `timeS`. */
export function programAim(vessel: VesselState, program: BurnProgram, timeS: number, sim: SimContext): ProgramAim {
  if (vessel.motion.kind !== 'physics') return { leftMS: 0, aimRad: null, waitS: 0 };
  const { r, v } = vessel.motion;
  const body = getBody(sim.bodies, vessel.bodyId);
  const prograde = Math.atan2(v.y, v.x);
  switch (program.kind) {
    case 'node': {
      const node = burnNode(vessel);
      if (!node) return { leftMS: 0, aimRad: null, waitS: 0 };
      const info = nodeInfo(vessel, timeS, sim);
      const dv = nodeVector(vessel, node, timeS, sim);
      // The node is finished below 1 m/s: aim to leave about half of that.
      const leftMS = Math.hypot(dv.x, dv.y) - NODE_DONE_BELOW_MS / 2;
      const waitS = node.remaining ? 0 : Math.max(0, info?.startInS ?? info?.timeToNodeS ?? 0);
      return {
        leftMS: Math.max(leftMS, PROGRAM_DONE_MS * 1.01),
        aimRad: Math.atan2(dv.y, dv.x),
        waitS,
      };
    }
    case 'apoapsis': {
      const radiusM = targetRadiusM(program, body.radiusM, body.soiRadiusM)!;
      // The root body has no sphere to leave: escape is reaching escape speed.
      const speedMS = Number.isFinite(radiusM) ? speedForApsisMS(r, v, radiusM, body.mu) : Math.sqrt((2 * body.mu) / Math.hypot(r.x, r.y)) + PROGRAM_DONE_MS;
      const now = Math.hypot(v.x, v.y);
      // No speed makes it an apsis: the target is below the present height (already past it).
      if (speedMS === null) return { leftMS: 0, aimRad: prograde, waitS: 0 };
      return { leftMS: speedMS - now, aimRad: prograde, waitS: 0 };
    }
    case 'periapsis': {
      const radiusM = targetRadiusM(program, body.radiusM, body.soiRadiusM)!;
      const speedMS = speedForApsisMS(r, v, radiusM, body.mu);
      if (speedMS === null) return { leftMS: 0, aimRad: prograde + Math.PI, waitS: 0 };
      return {
        leftMS: Math.hypot(v.x, v.y) - speedMS,
        aimRad: prograde + Math.PI,
        waitS: 0,
      };
    }
    case 'circularize': {
      const dv = circularizeVector(r, v, body.mu);
      return {
        leftMS: Math.hypot(dv.x, dv.y),
        aimRad: Math.atan2(dv.y, dv.x),
        waitS: 0,
      };
    }
    case 'deltaV':
      return {
        leftMS: program.leftMS,
        aimRad: program.side === 'prograde' ? prograde : prograde + Math.PI,
        waitS: 0,
      };
    case 'flipBurn': {
      const engines = programEngines(vessel, vesselAssembly(vessel, sim.catalog));
      const { accelMS2, spoolS } = flipThrust(vessel, engines, sim);
      let guided = tripGuidance(vessel, program, timeS, accelMS2, spoolS, sim);
      return { leftMS: guided.errorMS, aimRad: guided.aimRad, waitS: 0 };
    }
    case 'plan':
      // A plan is steered step by step (`burnPlan.ts`), never by one aim.
      return { leftMS: 0, aimRad: null, waitS: 0 };
  }
}

/** The lit engines with propellant to draw on and not switched off: what a program can burn. */
export function programEngines(vessel: VesselState, assembly: Assembly): StackPart[] {
  if (vessel.isDebris) return [];
  return feedPlan(assembly, vessel.propellant)
    .engines.filter((engine) => engine.pool !== null && engineLit(vessel, engine.part) && !engineSwitchedOff(vessel, engine.part))
    .map((engine) => engine.part);
}

/** The vessel with no program, the throttle shut and SAS holding where it points, and the event saying why. */
export function endProgram(vessel: VesselState, timeS: number, reason: BurnProgramEnd): { vessel: VesselState; events: SimEvent[] } {
  const program = vessel.burnProgram;
  if (!program) return { vessel, events: [] };
  const { burnProgram: _dropped, ...rest } = vessel;
  const held = vessel.sasMode === 'off' ? {} : { sasMode: 'hold' as const, sasHoldAngleRad: vessel.angleRad };
  return {
    vessel: { ...rest, throttle: 0, ...held },
    events: [
      {
        type: 'burnProgramEnded',
        timeS,
        vesselId: vessel.id,
        kind: program.kind,
        reason,
      },
    ],
  };
}

/** The vessel without its program and with nothing else changed: for debris, pieces and vessels no longer flown. */
export function withoutProgram(vessel: VesselState): VesselState {
  if (!vessel.burnProgram) return vessel;
  const { burnProgram: _dropped, ...rest } = vessel;
  return rest;
}

/**
 * The flown vessel set up for a step of `dtS` under its program: nose aimed, throttle set; or with the program ended. `snap`
 * says the attitude will be held exactly at the aim (burn warp), so the throttle need not wait for the nose to come round.
 */
export function steerProgram(vessel: VesselState, timeS: number, dtS: number, sim: SimContext, snap: boolean): { vessel: VesselState; events: SimEvent[] } {
  const program = vessel.burnProgram;
  if (!program || vessel.motion.kind !== 'physics') return { vessel, events: [] };
  if (program.kind === 'plan') return steerPlan(vessel, program, timeS, dtS, sim, snap, PLAN_HOOKS);
  if (program.kind === 'node' && !burnNode(vessel)) return endProgram(vessel, timeS, 'done');
  if (program.kind === 'flipBurn') return steerFlipBurn(vessel, program, timeS, dtS, sim, snap);
  const aim = programAim(vessel, program, timeS, sim);
  if (aim.leftMS <= PROGRAM_DONE_MS || aim.aimRad === null) return endProgram(vessel, timeS, 'done');
  if (aim.waitS > 0) {
    // Waiting for a node's start: point at it, engines shut.
    return {
      vessel: { ...vessel, throttle: 0, sasMode: 'maneuver' },
      events: [],
    };
  }
  const assembly = vesselAssembly(vessel, sim.catalog);
  const engines = programEngines(vessel, assembly);
  if (engines.length === 0) return endProgram(vessel, timeS, 'noEngine');
  // A solid motor cannot be throttled or shut down: a program cannot steer a burn by it.
  if (engines.some((engine) => engine.def.engine?.solid)) return endProgram(vessel, timeS, 'unreachable');

  // The push is held on the aim (allowing for engines on their side), in physics by SAS hold and in burn warp exactly.
  const turnRad = burnTurnRad(vessel, assembly);
  const noseRad = aim.aimRad - turnRad;
  const steered: VesselState = {
    ...vessel,
    sasMode: 'hold',
    sasHoldAngleRad: noseRad,
  };

  // Full thrust as the engines give it now (spool-up and radiators included), at the present air pressure.
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r } = vessel.motion;
  const pressurePa = airAt(body, Math.hypot(r.x, r.y) - body.radiusM).pressurePa;
  const fullN = netThrustN(engineStatus({ ...steered, throttle: 1 }, assembly).burningEngines, pressurePa);
  const massKg = massProps(assembly, vessel.propellant).massKg;
  // No thrust yet (a fusion engine igniting): full throttle until it comes.
  let throttle = fullN > 0 ? Math.min(1, aim.leftMS / ((fullN / massKg) * dtS)) : 1;
  if (!snap && Math.abs(angleDelta(vessel.angleRad, noseRad)) > AIM_GATE_RAD) {
    const fusionHot = vessel.fusion !== undefined && Object.values(vessel.fusion).some((state) => state.status === 'hot');
    throttle = fusionHot ? TURNING_FUSION_THROTTLE : 0;
  }
  return { vessel: { ...steered, throttle }, events: [] };
}

/** What a plan's steps need of the single programs (passed in, so `burnPlan.ts` does not import this module). */
const PLAN_HOOKS = {
  steerSingle: (vessel: VesselState, timeS: number, dtS: number, sim: SimContext, snap: boolean) => steerProgram(vessel, timeS, dtS, sim, snap),
  engines: (vessel: VesselState, assembly: Assembly) => programEngines(vessel, assembly),
  end: (vessel: VesselState, timeS: number, reason: 'done' | 'noEngine' | 'unreachable') => endProgram(vessel, timeS, reason),
};

/** A flip and burn's step: refused, coasting (engines off, nose held), turned into Circularize on arrival, or pushing. */
function steerFlipBurn(
  vessel: VesselState,
  program: FlipBurnProgram,
  timeS: number,
  dtS: number,
  sim: SimContext,
  snap: boolean,
): { vessel: VesselState; events: SimEvent[] } {
  const assembly = vesselAssembly(vessel, sim.catalog);
  const engines = programEngines(vessel, assembly);
  if (engines.length === 0) return endProgram(vessel, timeS, 'noEngine');
  // Milestone R: a trip to another star has its own refusals (one inside a system today's).
  const refusal = tripRefusal(vessel, program, timeS, engines, sim);
  if (refusal) return endProgram(vessel, timeS, refusal);
  // Fusion engines refused for want of fuel to light them: the trip cannot go on.
  if (
    engines.every((engine) => {
      const state = vessel.fusion?.[engine.instanceId];
      return state?.status === 'refused' && state.reason === 'fuel';
    })
  ) {
    return endProgram(vessel, timeS, 'noEngine');
  }
  const { accelMS2, spoolS } = flipThrust(vessel, engines, sim);
  let guided = tripGuidance(vessel, program, timeS, accelMS2, spoolS, sim);
  if (guided.next.kind === 'circularize') return steerProgram({ ...vessel, burnProgram: guided.next }, timeS, dtS, sim, snap);
  const turnRad = burnTurnRad(vessel, assembly);
  const fusionHot = vessel.fusion !== undefined && Object.values(vessel.fusion).some((state) => state.status === 'hot');
  // A coast shuts the engines down: it is begun only if the batteries can light them again (else the ship burns on, barely open).
  // Waiting for the escape burn's side of the orbit rests the same way.
  const resting = guided.phase === 'coast' || (guided.phase === 'depart' && guided.errorMS === 0);
  if (resting && (program.coasting === true || canRelight(vessel, engines, assembly))) {
    return {
      vessel: {
        ...vessel,
        burnProgram: guided.next,
        throttle: 0,
        sasMode: 'hold',
        sasHoldAngleRad: guided.aimRad - turnRad,
      },
      events: [],
    };
  }
  if (resting) guided = { ...guided, next: program };
  // Nothing to correct: keep the aim it had (a tiny error has no useful direction), barely open so a hot fusion engine stays lit.
  const settled = guided.errorMS < FLIP_DEAD_ZONE_MS;
  const noseRad = settled && vessel.sasMode === 'hold' ? vessel.sasHoldAngleRad : guided.aimRad - turnRad;
  const steered: VesselState = {
    ...vessel,
    burnProgram: guided.next,
    sasMode: 'hold',
    sasHoldAngleRad: noseRad,
  };
  let throttle = accelMS2 > 0 && Number.isFinite(guided.errorMS) ? Math.min(1, guided.errorMS / (accelMS2 * dtS)) : 1;
  // Milestone R: a chosen proper acceleration holds the push to it (the throttle opens as the propellant burns away).
  if (program.accelMS2 !== undefined && accelMS2 > 0) throttle = Math.min(throttle, program.accelMS2 / accelMS2);
  if (fusionHot) throttle = Math.max(throttle, TURNING_FUSION_THROTTLE);
  if (!snap && Math.abs(angleDelta(vessel.angleRad, noseRad)) > AIM_GATE_RAD) throttle = fusionHot ? TURNING_FUSION_THROTTLE : 0;
  return { vessel: { ...steered, throttle }, events: [] };
}

/** A coast is begun only with this many times the charge its fusion engines need to light again (the batteries may drain meanwhile). */
const RELIGHT_RESERVE = 1.5;

/** Whether the batteries hold enough charge to light the program's fusion engines again after a coast (always, with none). */
function canRelight(vessel: VesselState, engines: readonly StackPart[], assembly: Assembly): boolean {
  const neededJ = engines.reduce((sum, engine) => sum + (engine.def.engine?.fusion ? ignitionCost(engine.def).energyJ : 0), 0);
  if (neededJ <= 0) return true;
  return chargeOf(vessel, powerSummary(assembly, extendedSet(vessel.panels)).capacityJ) >= RELIGHT_RESERVE * neededJ;
}

/** Below this error (m/s) a flip and burn keeps its aim. */
const FLIP_DEAD_ZONE_MS = 1;

/** After a step under a Δv program: what the step burned is taken off what is left, from the thrust and the mass used. */
export function countProgramStep(before: VesselState, after: VesselState, dtS: number, sim: SimContext): VesselState {
  const program = after.burnProgram;
  if (program?.kind === 'plan') return countPlanStep(before, after, program, dtS, sim);
  if (!program || program.kind !== 'deltaV' || before.throttle <= 0 || before.motion.kind !== 'physics') return after;
  const gainedMS = stepGainMS(before, after, dtS, sim);
  return gainedMS > 0 ? { ...after, burnProgram: { ...program, leftMS: program.leftMS - gainedMS } } : after;
}

/** A plan's step: a burn or node step counts the Δv it burned; a program step's Burn for Δv counts down as on its own. */
function countPlanStep(before: VesselState, after: VesselState, plan: PlanProgram, dtS: number, sim: SimContext): VesselState {
  const step = currentStep(plan);
  if (step?.kind === 'program' && plan.inner) {
    const counted = countProgramStep({ ...before, burnProgram: plan.inner }, { ...after, burnProgram: plan.inner }, dtS, sim).burnProgram;
    return counted && counted.kind !== 'plan' ? { ...after, burnProgram: { ...plan, inner: counted } } : after;
  }
  if ((step?.kind !== 'burn' && step?.kind !== 'node') || before.throttle <= 0 || before.motion.kind !== 'physics') return after;
  return { ...after, burnProgram: { ...plan, stepBurnedMS: (plan.stepBurnedMS ?? 0) + stepGainMS(before, after, dtS, sim) } };
}

/** The Δv a step burned (m/s), from the thrust and the mass used (0 with no thrust). */
function stepGainMS(before: VesselState, after: VesselState, dtS: number, sim: SimContext): number {
  if (before.motion.kind !== 'physics') return 0;
  const assembly = vesselAssembly(before, sim.catalog);
  const body = getBody(sim.bodies, before.bodyId);
  const { r } = before.motion;
  const thrustN = netThrustN(engineStatus(before, assembly).burningEngines, airAt(body, Math.hypot(r.x, r.y) - body.radiusM).pressurePa);
  if (thrustN <= 0) return 0;
  const m0 = massProps(assembly, before.propellant).massKg;
  const m1 = massProps(vesselAssembly(after, sim.catalog), after.propellant).massKg;
  // Rocket equation over the step at a steady flow; with nothing used (infinite propellant), thrust over mass.
  return m1 < m0 ? ((thrustN * dtS) / (m0 - m1)) * Math.log(m0 / m1) : (thrustN * dtS) / m0;
}

/** What the HUD shows for a running program. */
export interface ProgramReadout {
  readonly program: BurnProgram;
  /** Δv to go (m/s), an instant burn's worth now. */
  readonly leftMS: number;
  /** Seconds until it starts burning (a node's start), 0 once burning. */
  readonly waitS: number;
  /** Seconds of burning left at full throttle, or null with no engine. */
  readonly burnTimeS: number | null;
  /** For a flip and burn: its phase, the distance to the arrival point (m), the closing speed (m/s), and when braking starts during a coast. */
  readonly flip?: {
    readonly phase: FlipPhase;
    readonly distanceM: number;
    readonly closingMS: number;
    readonly brakeInS: number | null;
  };
  /** For a flight plan: the step flown (counted from 0) of how many, and its figures. */
  readonly plan?: PlanReadout;
}

export interface PlanReadout {
  readonly index: number;
  readonly count: number;
  /** Seconds and Δv (m/s) the step has run for. */
  readonly elapsedS: number;
  readonly burnedMS: number;
  /** Distance to the target's center (m) and speed relative to it (m/s, and closing along the line), or null with no target. */
  readonly distanceM: number | null;
  readonly speedMS: number | null;
  readonly closingMS: number | null;
  /** Resting (a coast, or a brake step waiting): seconds until it acts again, or null when not found. */
  readonly restEndInS: number | null;
  readonly resting: boolean;
}

export function programReadout(given: VesselState, timeS: number, sim: SimContext): ProgramReadout | null {
  // A flip and burn coasting on rails is read as if in physics where it is now.
  const vessel: VesselState =
    given.motion.kind === 'rails' && (given.burnProgram?.kind === 'flipBurn' || given.burnProgram?.kind === 'plan')
      ? {
          ...given,
          motion: {
            kind: 'physics',
            ...pick(vesselKinematics(given, timeS, sim)),
          },
        }
      : given;
  const program = vessel.burnProgram;
  if (!program || vessel.motion.kind !== 'physics') return program ? { program, leftMS: 0, waitS: 0, burnTimeS: null } : null;
  if (program.kind === 'plan') return planReadout(given, vessel, program, timeS, sim);
  const aim = programAim(vessel, program, timeS, sim);
  const leftMS = Math.max(0, aim.leftMS);
  const assembly = vesselAssembly(vessel, sim.catalog);
  const engines = programEngines(vessel, assembly);
  let burnTimeS: number | null = null;
  if (engines.length > 0) {
    const { flowKgS, ispS } = enginesTogether(engines, 0);
    if (flowKgS > 0) burnTimeS = burnTimeFor(leftMS, massProps(assembly, vessel.propellant).massKg, ispS, flowKgS);
  }
  if (program.kind === 'flipBurn') {
    const { accelMS2, spoolS } = flipThrust(vessel, engines, sim);
    let guided = tripGuidance(vessel, program, timeS, accelMS2, spoolS, sim);
    // Δv to go, roughly: to reach the speed it is heading for (the cruise, or the profile's peak half way), then to stop.
    const peakMS = Math.min(program.cruiseMS ?? Infinity, Math.sqrt(PROFILE_PEAK_SHARE * accelMS2 * guided.distanceM));
    let toGoMS = guided.phase === 'accelerate' || guided.phase === 'depart' ? Math.max(0, peakMS - guided.closingMS) + peakMS : Math.max(0, guided.closingMS);
    // Milestone R: to another star the same, in rapidity: c·Δφ is the Δv the rocket equation takes (m₀/m₁ = exp(c·Δφ/v_e)).
    if (relTripActive(vessel, program, sim)) {
      const peak = relTrip(guided.distanceM, tripAccelMS2(program, accelMS2) || Number.MIN_VALUE, program.cruiseMS ?? null).topRapidity;
      const closing = Math.atanh(Math.max(-0.999999, Math.min(0.999999, guided.closingMS / SPEED_OF_LIGHT_MS)));
      toGoMS = SPEED_OF_LIGHT_MS * (guided.phase === 'accelerate' || guided.phase === 'depart' ? Math.max(0, peak - closing) + peak : Math.max(0, closing));
    }
    let flipBurnTimeS: number | null = null;
    if (engines.length > 0) {
      const { flowKgS, ispS } = enginesTogether(engines, 0);
      if (flowKgS > 0) flipBurnTimeS = burnTimeFor(toGoMS, massProps(assembly, vessel.propellant).massKg, ispS, flowKgS);
    }
    const brakeIn = guided.phase === 'coast' ? tripBrakeAtS(vessel, program, timeS, accelMS2, spoolS, sim) : null;
    return {
      program,
      leftMS: toGoMS,
      waitS: 0,
      burnTimeS: flipBurnTimeS,
      flip: {
        phase: guided.phase,
        distanceM: guided.distanceM,
        closingMS: guided.closingMS,
        brakeInS: brakeIn === null ? null : brakeIn - timeS,
      },
    };
  }
  return { program, leftMS, waitS: aim.waitS, burnTimeS };
}

/** A plan's readout: a program step reads as its program does; a burn step shows the Δv left of a Δv end. */
function planReadout(given: VesselState, vessel: VesselState, plan: PlanProgram, timeS: number, sim: SimContext): ProgramReadout {
  const step = currentStep(plan);
  const motion = vessel.motion as { r: Vec2; v: Vec2 };
  const relation = plan.targetId === undefined ? null : targetRelation(motion.r, motion.v, vessel.bodyId, plan.targetId, timeS, sim.bodies);
  const assembly = vesselAssembly(vessel, sim.catalog);
  const engines = programEngines(vessel, assembly);
  const { accelMS2, spoolS } = planThrust(vessel, engines, sim);
  const restEndAtS = planRests(plan) ? planRestEndAtS(given, plan, timeS, accelMS2, spoolS, sim) : null;
  const figures: PlanReadout = {
    index: plan.index,
    count: plan.steps.length,
    elapsedS: plan.stepStartS === undefined ? 0 : timeS - plan.stepStartS,
    burnedMS: plan.stepBurnedMS ?? 0,
    distanceM: relation?.distanceM ?? null,
    speedMS: relation?.speedMS ?? null,
    closingMS: relation?.closingMS ?? null,
    restEndInS: restEndAtS === null ? null : restEndAtS - timeS,
    resting: planRests(plan),
  };
  if (step?.kind === 'program') {
    const inner = programReadout({ ...given, burnProgram: plan.inner ?? step.program }, timeS, sim);
    if (inner) return { ...inner, program: plan, plan: figures };
  }
  let leftMS = 0;
  if (step?.kind === 'burn' && step.until.kind === 'deltaV') leftMS = Math.max(0, step.until.ms - figures.burnedMS);
  if (step?.kind === 'node') leftMS = Math.max(0, nodeStepMS(step) - figures.burnedMS);
  if (step?.kind === 'brake' && relation) leftMS = Math.max(0, relation.closingMS);
  let burnTimeS: number | null = null;
  if (engines.length > 0) {
    const { flowKgS, ispS } = enginesTogether(engines, 0);
    if (flowKgS > 0) burnTimeS = burnTimeFor(leftMS, massProps(assembly, vessel.propellant).massKg, ispS, flowKgS);
  }
  return { program: plan, leftMS, waitS: 0, burnTimeS, plan: figures };
}

/** The profile's peak speed half way, √(2 · 0.8a · d/2) = √(0.8a · d). */
const PROFILE_PEAK_SHARE = 0.8;

/** Whether a program is burning now (not waiting for a node): such a vessel stays in physics, as a thrusting one does. */
export function programBurning(vessel: VesselState, timeS: number, sim: SimContext): boolean {
  const program = vessel.burnProgram;
  if (!program) return false;
  if (program.kind === 'plan') {
    if (planRests(program)) return false;
    const inner = currentStep(program)?.kind === 'program' ? program.inner : undefined;
    return inner ? programBurning({ ...vessel, burnProgram: inner }, timeS, sim) : true;
  }
  if (program.kind === 'flipBurn') return !program.coasting;
  if (program.kind !== 'node') return true;
  const node = burnNode(vessel);
  if (!node) return false;
  if (node.remaining) return true;
  const info = nodeInfo(vessel, timeS, sim);
  return (info?.startInS ?? info?.timeToNodeS ?? 0) <= sim.catalog.tuning.warpStopBeforeBurnS;
}

/** When a coasting flip and burn should start braking (world time, s), or null: rails warp stops a little before it. */
export function programBrakeAtS(vessel: VesselState, timeS: number, sim: SimContext): number | null {
  const program = vessel.burnProgram;
  if (program?.kind === 'plan') {
    const engines = programEngines(vessel, vesselAssembly(vessel, sim.catalog));
    const { accelMS2, spoolS } = planThrust(vessel, engines, sim);
    if (planRests(program)) return planRestEndAtS(vessel, program, timeS, accelMS2, spoolS, sim);
    const inner = currentStep(program)?.kind === 'program' ? program.inner : undefined;
    return inner ? programBrakeAtS({ ...vessel, burnProgram: inner }, timeS, sim) : null;
  }
  if (!program || program.kind !== 'flipBurn' || !program.coasting) return null;
  const engines = programEngines(vessel, vesselAssembly(vessel, sim.catalog));
  const { accelMS2, spoolS } = flipThrust(vessel, engines, sim);
  return tripBrakeAtS(vessel, program, timeS, accelMS2, spoolS, sim);
}

const pick = (state: { readonly r: Vec2; readonly v: Vec2 }): { r: Vec2; v: Vec2 } => ({ r: state.r, v: state.v });
