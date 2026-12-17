import { airAt, machMultiplier, speedOfSoundAt } from '../bodies/atmosphere';
import { bodyRotationAt, longitudeAt, rotatingFrameVelocity } from '../bodies/rotation';
import { longitudeOf, terrainHeightM } from '../bodies/terrain';
import { getBody, type Body } from '../bodies/system';
import { limitedTorqueNm, sasRestAngle } from '../flight/attitude';
import { assessTouchdown, liftsOff, lowestCorner, lowestCornerAltitude } from '../flight/contact';
import { G0_MS2 } from '../constants';
import { angleDelta, clamp } from '../math/angles';
import { heatFluxWm2, leadingParts, plumeWatts, stepHeat, surfaceHeatFluxWm2 } from '../flight/heat';
import { landedEffects } from './surfaceHeat';
import { crushedPart, jointLoads, overPressure, partThrusts, worstJoint } from '../flight/structure';
import { dragAreaAt, enginesBySide, type BurningEngine, type DragAreas, type FlightParams, type FlightVars } from '../flight/forces';
import { integrateFlightSegment } from '../flight/flightSegment';
import { compactSchwarzschildM } from './shipClock';
import { beamDuty, beamFluxOverStepWm2, beamPeakFluxWm2, pulsarOf } from './pulsarBeam';
import type { FlightField, LaserBeam } from '../flight/fieldForces';
import { flightField, fieldPushing } from './fieldParams';
import { wearDust } from './dust';
import { parachutePull, drogueAreaM2, drogueOpenBelowM, drogueSafeSpeedMS, fullParachuteAreaM2, parachuteDragAreaM2, parachuteWait, safeParachuteSpeedMS, type ParachuteState, type ParachuteWait } from '../flight/parachute';
import { attitudeControl, type SasMode, type VelocityReference } from '../flight/sas';
import type { Tuning } from '../data/tuningSchema';
import type { Vec2 } from '../math/vec2';
import { isSideways, massParts, partAcrossDirection, partDirection, type Assembly, type StackPart } from '../vessel/assemble';
import { dragProfile } from '../vessel/drag';
import { fullMassFlowKgS, ispAt, thrustAt } from '../vessel/engine';
import { NODE_DONE_BELOW_MS } from '../orbit/maneuver';
import { contactShape, hasLegs, legTipAngleRad, massProps, type MassProps } from '../vessel/massProps';
import { footPoint, groundAt, hullPoints, stepFeet, type Foot } from '../flight/suspension';
import { activeFeet, hardContactShape, restingPose, standingPose } from './standing';
import { legsMoving, legsOut, settledLegs } from './legs';
import { activeEngine, nextStageToFire } from '../vessel/staging';
import { addEngineFlow, drainPools, feedPlan, fireableEngines, type FeedPlan, type PlannedEngine } from '../vessel/feed';
import { plumeHeatShares } from '../vessel/plume';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { nodeInfo, nodeVector } from './maneuverInfo';
import { burnNode } from './nodes';
import { firingThrusters, rcsStep } from './rcs';
import { DOCK_SEPARATOR, type VesselState } from './state';
import { controlOffsetRad, vesselAssembly } from '../vessel/merged';
import { controlLost } from './charge';
import { extendedSet, powerSummary } from '../power/summary';
import { fusionShare, hotFusionEngines, radiatorThrottleLimit } from './fusionEngine';

/** Thrust within this long of the suggested start time begins the node's burn. */
const NODE_BURN_WINDOW_S = 60;

/** The part of a joint that leaves when it gives way: the child in the attachment tree (the lower part when neither is the other's parent). */
function childOf(assembly: Assembly, upperId: string, lowerId: string): string {
  const upper = assembly.allParts.find((part) => part.instanceId === upperId);
  return upper !== undefined && upper.parentId === lowerId ? upperId : lowerId;
}

/** The game rules the flight step reads (Milestone 10). */
export interface FlightRules {
  readonly heatMultiplier: number;
  readonly structureFailure: boolean;
  /** Whether a burning engine heats its own part. */
  readonly engineHeat: boolean;
  /** Sandbox cheats (Milestone UX): tanks never drain; a touchdown never breaks the vessel. */
  readonly infinitePropellant?: true;
  readonly noCrashDamage?: true;
}
export const DEFAULT_FLIGHT_RULES: FlightRules = { heatMultiplier: 1, structureFailure: true, engineHeat: true };

export interface VesselAdvance {
  /** The vessel after the step, or null if it was destroyed. */
  readonly vessel: VesselState | null;
  readonly events: readonly SimEvent[];
  /**
   * Set when a joint or part gave way this step (Milestone 10): the part and everything attached beyond it (away from the root)
   * leave the vessel as debris. The caller splits the returned vessel there (`splitVessel`).
   */
  readonly cutAt?: string;
  /**
   * Set with `cutAt` when the part broke on hitting the ground (2026-12-01): the piece the cut leaves is destroyed there, not left as
   * debris, and the rest flies on slowed by what the part took.
   */
  readonly crashedAt?: string;
}

/** What a vessel's engines are doing right now, worked out from its parts and state. */
export interface EngineStatus {
  /** Which tanks each engine that can fire would draw on now. */
  readonly plan: FeedPlan;
  /** The engines burning now: lit, throttle up, propellant to draw on. Output is throttle × thrust limit. */
  readonly burningEngines: readonly { readonly engine: PlannedEngine; readonly output: number }[];
  readonly burning: boolean;
  /** The engine at the bottom of the core column, or null if the lowest part is not an engine. */
  readonly engine: StackPart | null;
  /** Every tank that engine reaches, and the propellant in them (kg): the stage's propellant. */
  readonly tanks: readonly StackPart[];
  readonly feedPropellantKg: number;
  /** The core engine's throttle × thrust limit while it burns, otherwise 0. */
  readonly output: number;
}

/**
 * Whether an engine has been lit: its stage has fired. Debris never burns,
 * even with propellant left.
 */
export const engineLit = (vessel: VesselState, engine: StackPart): boolean => {
  if (vessel.isDebris) return false;
  const owner = partOwner(vessel, engine.instanceId);
  if (!owner) return false;
  const stage = owner.holder.blueprint.parts.find((part) => part.id === owner.id)?.stage;
  return stage !== undefined && stage < owner.holder.nextStage;
};

/**
 * Whose part a part of the merged vessel is (Milestone 7b): the vessel's
 * own, or a docked partner's (`d1/tank` is the partner `d1`'s `tank`, which
 * may itself be a partner's), with its id there. Each keeps its own stage
 * numbers and `nextStage`.
 */
export function partOwner(
  vessel: Pick<VesselState, 'blueprint' | 'nextStage' | 'docked' | 'disabledEngines'>,
  mergedId: string,
): { readonly holder: Pick<VesselState, 'blueprint' | 'nextStage' | 'docked' | 'disabledEngines'>; readonly id: string } | null {
  let holder: Pick<VesselState, 'blueprint' | 'nextStage' | 'docked' | 'disabledEngines'> = vessel;
  let id = mergedId;
  for (let at = id.indexOf(DOCK_SEPARATOR); at >= 0; at = id.indexOf(DOCK_SEPARATOR)) {
    const dock = holder.docked.find((candidate) => candidate.dockId === id.slice(0, at));
    if (!dock) return null;
    holder = dock.partner;
    id = id.slice(at + 1);
  }
  return { holder, id };
}

export { partDirection, partAcrossDirection };

/**
 * Whether an engine has been switched off in flight (Milestone 7b step B6b):
 * lit or not, it does not burn. Each owner keeps its own list.
 */
export function engineSwitchedOff(vessel: VesselState, engine: StackPart): boolean {
  if (vessel.disabledEngines.length === 0 && vessel.docked.length === 0) return false;
  const owner = partOwner(vessel, engine.instanceId);
  return owner !== null && owner.holder.disabledEngines.includes(owner.id);
}

/** The engines of `plan` that burn: lit, switched on, with the throttle up and a pool to draw on. */
function burningIn(vessel: VesselState, plan: FeedPlan, assembly: Assembly): EngineStatus['burningEngines'] {
  // A solid motor (Milestone 10) has no throttle and no shutdown: once lit it burns at its set thrust limit (fixed when built) until its propellant is spent.
  const solid = (engine: PlannedEngine): boolean => engine.part.def.engine?.solid === true;
  if (vessel.throttle <= 0 && !plan.engines.some(solid)) return [];
  const burning = plan.engines
    .filter((engine) => engine.pool !== null && engineLit(vessel, engine.part) && (solid(engine) || (vessel.throttle > 0 && !engineSwitchedOff(vessel, engine.part))) && (!engine.part.def.engine?.drawW || hasCharge(vessel)))
    .map((engine) => ({ engine, output: solid(engine) ? engine.part.thrustLimit : vessel.throttle * engine.part.thrustLimit }));
  // Milestone F: a fusion engine burns only once lit (`fusionIgnition.ts`), at its spool-up share, held to what the radiators can reject.
  // Every other engine is left exactly as it was.
  if (!burning.some(({ engine }) => engine.part.def.engine?.fusion)) return burning;
  const limit = radiatorThrottleLimit(assembly, hotFusionEngines(vessel.fusion), extendedSet(vessel.panels));
  return burning
    .filter(({ engine }) => !engine.part.def.engine?.fusion || (fusionShare(vessel.fusion, engine.part.instanceId) > 0 && limit > 0))
    .map((burn) => (burn.engine.part.def.engine?.fusion ? { engine: burn.engine, output: burn.output * fusionShare(vessel.fusion, burn.engine.part.instanceId) * limit } : burn));
}

/**
 * Whether an electric engine (Milestone 12t) may burn: the vessel's batteries are not empty. Absent charge means full; every vessel that
 * can burn has a command part, and every command part has a battery, so an empty pool is the only way to have none.
 */
const hasCharge = (vessel: VesselState): boolean => vessel.chargeJ === undefined || vessel.chargeJ > 0;

/** What a vessel's burning electric engines draw now (W) (Milestone 12t): each one's draw times its output, in physics only. 0 for every other vessel. */
export function electricDrawW(vessel: VesselState, assembly: Assembly): number {
  if (vessel.motion.kind !== 'physics' || !assembly.allParts.some((part) => part.def.engine?.drawW)) return 0;
  return engineStatus(vessel, assembly).burningEngines.reduce((sum, burning) => sum + (burning.engine.part.def.engine?.drawW ?? 0) * burning.output, 0);
}

export function engineStatus(vessel: VesselState, assembly: Assembly): EngineStatus {
  const plan = feedPlan(assembly, vessel.propellant);
  const burningEngines = burningIn(vessel, plan, assembly);
  const engine = activeEngine(assembly);
  const tanks = engine ? (fireableEngines(assembly).find((candidate) => candidate.part === engine)?.reach ?? []) : [];
  const feedPropellantKg = tanks.reduce((sum, tank) => sum + (vessel.propellant[tank.instanceId] ?? 0), 0);
  const coreBurning = burningEngines.find((burning) => burning.engine.part === engine);
  return {
    plan,
    burningEngines,
    burning: burningEngines.length > 0,
    engine,
    tanks,
    feedPropellantKg,
    output: coreBurning ? coreBurning.output : 0,
  };
}

/**
 * Total thrust of the burning engines along the vessel's nose at an ambient
 * pressure (N). A docked partner's engine turned end for end pushes the
 * other way and counts against the rest (multiplying by +1 is exact, so for
 * every other vessel this is the plain sum).
 */
export const totalThrustN = (burning: EngineStatus['burningEngines'], pressurePa: number): number => {
  let thrustN = 0;
  for (const { engine, output } of burning) thrustN += partDirection(engine.part) * thrustAt(engine.part.def.engine!, pressurePa, output);
  return thrustN;
};

/** Total thrust of the burning engines across the vessel's axis (positive to its left, N): only engines lying on their side push that way. */
export const totalAcrossThrustN = (burning: EngineStatus['burningEngines'], pressurePa: number): number => {
  let thrustN = 0;
  for (const { engine, output } of burning) {
    if (isSideways(engine.part)) thrustN += partAcrossDirection(engine.part) * thrustAt(engine.part.def.engine!, pressurePa, output);
  }
  return thrustN;
};

/** The size of the net push of the burning engines, along and across the axis together (N): what the HUD shows. For a vessel with nothing lying on its side it is `totalThrustN`. */
export const netThrustN = (burning: EngineStatus['burningEngines'], pressurePa: number): number => {
  const alongN = totalThrustN(burning, pressurePa);
  const acrossN = totalAcrossThrustN(burning, pressurePa);
  return acrossN === 0 ? alongN : Math.hypot(alongN, acrossN);
};

/** The burning engines as the integrator wants them, with where each one's thrust passes the centre of mass. */
function flightEngines(burning: EngineStatus['burningEngines'], comAcrossM: number, comM = 0) {
  // A turned engine pushes the other way along the axis; its line of thrust's offset, signed by that, gives its torque.
  // One lying on its side pushes across the axis, and its height above the centre of mass is the lever of its turn.
  const engines: BurningEngine[] = burning.map(({ engine, output }) => ({
    def: engine.part.def.engine!,
    output,
    pool: engine.pool!,
    ...(engine.antimatterPool != null ? { antimatterPool: engine.antimatterPool, antimatterShare: engine.part.def.engine!.antimatter!.share } : {}),
    offsetM: engine.part.reversed ? -(engine.part.acrossM - comAcrossM) : engine.part.acrossM - comAcrossM,
    centreM: engine.part.centreM,
    ...(engine.part.reversed ? { direction: -1 as const } : {}),
    ...(isSideways(engine.part) ? { across: partAcrossDirection(engine.part) as 1 | -1, leverM: engine.part.centreM - comM } : {}),
  }));
  return { engines, ...enginesBySide(engines) };
}

/** Propellant in each pool of a plan (kg). */
const poolAmounts = (plan: FeedPlan): number[] => plan.pools.map((pool) => pool.amountKg);

/** One burnout event for the engines that were burning and now have nothing to draw on, if any. */
function burnouts(vessel: VesselState, before: EngineStatus['burningEngines'], after: EngineStatus['burningEngines'], timeS: number): SimEvent[] {
  const out = before
    .filter(({ engine }) => !after.some((still) => still.engine.part === engine.part))
    .map(({ engine }) => engine.part.instanceId);
  return out.length === 0 ? [] : [{ type: 'engineBurnout', timeS, vesselId: vessel.id, engineId: out[0]!, engineIds: out }];
}

/**
 * Whether a vessel's RCS blocks fire now (Milestone 7): translating, or
 * helping a turn by hand, with propellant to draw on. Debris, landed vessels
 * and vessels on rails never fire them.
 */
export function rcsFiring(vessel: VesselState, assembly: Assembly, tuning: Tuning): boolean {
  if (vessel.isDebris || vessel.motion.kind !== 'physics' || (vessel.steer === 0 && vessel.translate.along === 0 && vessel.translate.across === 0) || controlLost(vessel, assembly)) {
    return false;
  }
  let inertia: number | null = null;
  const inertiaKgM2 = (): number => (inertia ??= massProps(assembly, vessel.propellant).inertiaKgM2);
  return rcsStep(vessel, assembly, () => controlTorqueNm(assembly, inertiaKgM2(), tuning), inertiaKgM2, tuning) !== null;
}

/**
 * The one rule for "thrusting" that rails warp, physics warp above 4× and
 * leaving a vessel use: its engines burning, or its RCS firing, or (Milestone I)
 * a ramjet or magnetic sail working between the stars, or light on its sail.
 */
export function thrusting(vessel: VesselState, sim: SimContext): boolean {
  const assembly = vesselAssembly(vessel, sim.catalog);
  return engineStatus(vessel, assembly).burning || rcsFiring(vessel, assembly, sim.catalog.tuning) || fieldPushing(vessel, sim);
}

/** Reaction-wheel torque a vessel has available (N·m): command parts' own and reaction wheels' (Milestone 12t). Debris has none. */
export const availableTorqueNm = (assembly: Assembly): number => {
  const commanded = assembly.allParts.some((part) => part.def.command);
  // A reaction wheel turns only a vessel something commands: a stage dropped with a wheel on it does not steer itself.
  return assembly.allParts.reduce((sum, part) => sum + (part.def.command?.torqueNm ?? 0) + (commanded ? (part.def.reactionWheel?.torqueNm ?? 0) : 0), 0);
};

/** The torque steering and SAS can use: the raw torque, limited to the tuned range of angular acceleration. */
export const controlTorqueNm = (assembly: Assembly, inertiaKgM2: number, tuning: Tuning): number =>
  limitedTorqueNm(availableTorqueNm(assembly), inertiaKgM2, tuning.turnAcceleration.minRadS2, tuning.turnAcceleration.maxRadS2);

/**
 * Turning torque from burning gimbal engines (Milestone 5): each swings its
 * nozzle by at most its gimbal angle, so its thrust acts through the lever
 * from its nozzle to the centre of mass. Zero for every engine without a
 * gimbal, so a rocket without one steers exactly as before.
 */
export function gimbalTorqueNm(burning: EngineStatus['burningEngines'], comM: number, pressurePa: number): number {
  let torqueNm = 0;
  for (const { engine, output } of burning) {
    const gimbalDeg = engine.part.def.engine?.gimbalDeg;
    // An engine lying on its side has no gimbal: its nozzle swings along the axis, which would not turn it as a lever.
    if (gimbalDeg === undefined || isSideways(engine.part)) continue;
    torqueNm += thrustAt(engine.part.def.engine!, pressurePa, output) * Math.abs(comM - engine.part.bottomM) * Math.sin((gimbalDeg * Math.PI) / 180);
  }
  return torqueNm;
}

/** The velocity a vessel's prograde marker follows, in the reference it is using. */
export function referenceVelocity(body: Body, r: Vec2, v: Vec2, reference: VelocityReference): Vec2 {
  if (reference === 'orbit') return v;
  const ground = rotatingFrameVelocity(body, r);
  return { x: v.x - ground.x, y: v.y - ground.y };
}

/**
 * Where a vessel's open parachutes pull (2026-12-01), relative to the centre of mass, with the tuning's turning limits; none when
 * no chute is open. The point comes from `parachutePull`, with the same open fractions as the drag area.
 */
export function chuteAnchor(
  props: { readonly comM: number; readonly comAcrossM: number },
  pull: { readonly alongM: number; readonly acrossM: number } | null,
  limits: { readonly maxNaturalFrequencyRadS: number; readonly dampingRatio: number },
): { chute: { alongM: number; acrossM: number; maxNaturalFrequencyRadS: number; dampingRatio: number } } | Record<string, never> {
  if (!pull) return {};
  return { chute: { alongM: pull.alongM - props.comM, acrossM: pull.acrossM - props.comAcrossM, ...limits } };
}

/** A vessel's drag areas right now: its shape from each direction (legs only when out), plus its parachute as far as it has opened. */
export function vesselDragAreas(
  assembly: Assembly,
  sideDragCoefficient: number,
  parachute: ParachuteState,
  timeS: number,
  parachuteOpeningTimeS: number,
  legsAreOut = false,
): DragAreas {
  const profile = dragProfile(assembly);
  const legs = legsAreOut && profile.legsNoseFirstM2 > 0;
  // Parts lying on their side meet air along the axis with their side faces (absent for every ordinary vessel).
  const lyingM2 = profile.lyingAreaM2 === undefined ? 0 : sideDragCoefficient * profile.lyingAreaM2;
  return {
    noseFirstM2: (legs ? profile.noseFirstM2 + profile.legsNoseFirstM2 : profile.noseFirstM2) + lyingM2,
    tailFirstM2: (legs ? profile.tailFirstM2 + profile.legsTailFirstM2 : profile.tailFirstM2) + lyingM2,
    sideM2: sideDragCoefficient * profile.sideAreaM2,
    fixedM2: parachuteDragAreaM2(assembly, parachute, timeS, parachuteOpeningTimeS),
  };
}

/**
 * The engines whose push aims a maneuver burn, for a vessel with an engine on its side: those lit and able to draw
 * propellant; before any is lit, those the next press of the stage key will light (a single vessel; a docked one
 * waits for its engines to be lit).
 */
export function burnEngines(vessel: VesselState, assembly: Assembly): StackPart[] {
  const usable = feedPlan(assembly, vessel.propellant).engines.filter((engine) => engine.pool !== null && !engineSwitchedOff(vessel, engine.part));
  const lit = usable.filter((engine) => engineLit(vessel, engine.part));
  if (lit.length > 0 || vessel.isDebris || vessel.docked.length > 0) return lit.map((engine) => engine.part);
  const next = nextStageToFire(vessel.blueprint, vessel.nextStage);
  if (next === null) return [];
  return usable.filter((engine) => engine.part.stage === next).map((engine) => engine.part);
}

/**
 * How far the net push of the lit engines points to the left of the nose (rad), when some engine lies on its side: 0 for every other vessel.
 * In maneuver mode SAS aims the push, not the nose, at the burn. An engine pair whose pushes cancel gives 0: no direction to aim.
 */
export function burnTurnRad(vessel: VesselState, assembly: Assembly): number {
  if (!assembly.allParts.some((part) => part.def.engine && isSideways(part))) return 0;
  let alongN = 0;
  let acrossN = 0;
  for (const engine of burnEngines(vessel, assembly)) {
    const thrustN = thrustAt(engine.def.engine!, 0, engine.thrustLimit);
    alongN += partDirection(engine) * thrustN;
    acrossN += partAcrossDirection(engine) * thrustN;
  }
  return Math.hypot(alongN, acrossN) > 0 && acrossN !== 0 ? Math.atan2(acrossN, alongN) : 0;
}

/** The direction of the vessel's planned burn, or null without a node. */
function burnDirection(vessel: VesselState, timeS: number, sim: SimContext): number | null {
  const planned = burnNode(vessel);
  if (!planned || vessel.sasMode !== 'maneuver') return null;
  const dv = nodeVector(vessel, planned, timeS, sim);
  return Math.hypot(dv.x, dv.y) > 0 ? Math.atan2(dv.y, dv.x) : null;
}

/** Advances one vessel by `dtS`, starting at world time `timeS`. */
export function advanceVessel(
  vessel: VesselState,
  timeS: number,
  dtS: number,
  sim: SimContext,
  /** The direction from the vessel to its target at the start of the step, for SAS's target modes; null with none. */
  targetDirectionRad: number | null = null,
  /** The game rules that bear on flight (Milestone 10): the heat multiplier (0 puts no heat into the vessel) and whether overloads break things. */
  flightRules: FlightRules = DEFAULT_FLIGHT_RULES,
  /** Milestone I: laser beams on the vessel's light sail, in its parent body's frame (none when left out). */
  beams: readonly LaserBeam[] = [],
): VesselAdvance {
  const assembly = vesselAssembly(vessel, sim.catalog);
  const status = engineStatus(vessel, assembly);
  // A vessel on rails needs no stepping: its position is a function of time.
  if (vessel.motion.kind === 'rails') return { vessel, events: [] };
  // Landed is only a label (save format 26): while its physics runs it is flown exactly as when flying, label and all.
  if (vessel.motion.kind === 'landed' && vessel.motion.r !== undefined && vessel.motion.v !== undefined) {
    return advanceFlying(vessel, vessel.motion.r, vessel.motion.v, assembly, status, timeS, dtS, sim, true, targetDirectionRad, flightRules, true, beams);
  }
  return vessel.motion.kind === 'landed'
    ? advanceLanded(vessel, vessel.motion.longitudeRad, assembly, status, timeS, dtS, sim, targetDirectionRad, flightRules)
    : advanceFlying(vessel, vessel.motion.r, vessel.motion.v, assembly, status, timeS, dtS, sim, true, targetDirectionRad, flightRules, false, beams);
}

/**
 * The limits a touchdown must stay within, for the part that touches first.
 * On deployed legs with feet on both sides, the tilt limit is the vessel's
 * tip-over angle, kept between the normal limit and the legs' maximum.
 */
function touchdownLimits(assembly: Assembly, props: MassProps, touchingId: string, legsAreOut: boolean, tuning: Tuning) {
  const part = assembly.allParts.find((candidate) => candidate.instanceId === touchingId) ?? assembly.core.at(-1)!;
  let maxTiltRad = tuning.touchdown.maxTiltRad;
  if (legsAreOut && part.def.leg) {
    const tipRad = legTipAngleRad(assembly, props);
    if (tipRad !== null) maxTiltRad = Math.min(tuning.legs.maxTiltRad, Math.max(maxTiltRad, tipRad));
  }
  return {
    maxVerticalSpeedMS: part.def.crashToleranceMS,
    maxHorizontalSpeedMS: tuning.touchdown.maxHorizontalSpeedMS,
    maxTiltRad,
  };
}

function advanceFlying(
  vessel: VesselState,
  r0: Vec2,
  v0: Vec2,
  assembly: Assembly,
  status: EngineStatus,
  timeS: number,
  dtS: number,
  sim: SimContext,
  checkContact: boolean,
  targetDirectionRad: number | null = null,
  flightRules: FlightRules = DEFAULT_FLIGHT_RULES,
  /** Whether it starts the step labelled landed with its physics running (save format 26): the label is then kept or dropped. */
  landedLabel = false,
  beams: readonly LaserBeam[] = [],
): VesselAdvance {
  const heatMultiplier = flightRules.heatMultiplier;
  const body = getBody(sim.bodies, vessel.bodyId);
  const tuning = sim.catalog.tuning;
  const props = massProps(assembly, vessel.propellant);
  const events: SimEvent[] = [];
  // Where the legs are, decided once for the whole step.
  const legsAreOut = hasLegs(assembly) && legsOut(vessel.legs, timeS, tuning);

  let parachute: ParachuteState = vessel.parachute;
  let sasMode: SasMode = vessel.sasMode;
  let startReference: VelocityReference = vessel.velocityReference;
  const startAltitudeM = Math.hypot(r0.x, r0.y) - body.radiusM;

  // A drogue opens first (Milestone 10): armed, in air, below its height, descending and slow enough.
  if (parachute.status === 'armed' && parachute.drogueAtS === undefined && drogueAreaM2(assembly) > 0) {
    const wait = parachuteWait({
      densityKgM3: airAt(body, startAltitudeM).densityKgM3,
      // Milestone LF: the drogue's height is above the ground below, not above the radius.
      heightM: startAltitudeM - terrainHeightM(body, longitudeOf(body, r0, timeS)),
      airspeedMS: Math.hypot(referenceVelocity(body, r0, v0, 'surface').x, referenceVelocity(body, r0, v0, 'surface').y),
      verticalSpeedMS: (r0.x * v0.x + r0.y * v0.y) / Math.hypot(r0.x, r0.y),
      safeSpeedMS: drogueSafeSpeedMS(assembly),
      openBelowM: drogueOpenBelowM(assembly),
    });
    if (wait === null) {
      parachute = { status: 'armed', drogueAtS: timeS };
      events.push({ type: 'parachuteDeployed', timeS, vesselId: vessel.id });
    }
  }

  // An armed parachute opens by itself once low, descending and slow enough.
  // SAS then hangs the vessel tail-down under it, so it lands upright.
  if (parachute.status === 'armed' && fullParachuteAreaM2(assembly) > 0 && armedParachuteWait(vessel, r0, v0, assembly, props, legsAreOut, sim, timeS) === null) {
    parachute = parachute.drogueAtS === undefined ? { status: 'deployed', deployedAtS: timeS } : { status: 'deployed', deployedAtS: timeS, drogueAtS: parachute.drogueAtS };
    sasMode = 'retrograde';
    startReference = 'surface';
    events.push({ type: 'parachuteDeployed', timeS, vesselId: vessel.id });
  }

  // A parachute moving through air faster than it can bear is torn away.
  if (parachute.status === 'deployed' && airAt(body, startAltitudeM).densityKgM3 > 0) {
    const air = referenceVelocity(body, r0, v0, 'surface');
    const airspeedMS = Math.hypot(air.x, air.y);
    const safeSpeedMS = safeParachuteSpeedMS(assembly);
    if (airspeedMS > safeSpeedMS) {
      parachute = { status: 'destroyed' };
      events.push({ type: 'parachuteDestroyed', timeS, vesselId: vessel.id, airspeedMS, safeSpeedMS });
    }
  }

  // Gimbal engines add turning torque while they burn; with none, exactly the wheels' torque as ever.
  const gimbalNm = gimbalTorqueNm(status.burningEngines, props.comM, airAt(body, startAltitudeM).pressurePa);
  // A probe with no charge has no wheels, no SAS and no RCS (Milestone 9): the keys and mode it holds work again once charge returns.
  const dark = controlLost(vessel, assembly);
  const torqueNm = dark
    ? 0
    : gimbalNm === 0
      ? controlTorqueNm(assembly, props.inertiaKgM2, tuning)
      : limitedTorqueNm(availableTorqueNm(assembly) + gimbalNm, props.inertiaKgM2, tuning.turnAcceleration.minRadS2, tuning.turnAcceleration.maxRadS2);
  // RCS, when the player is translating or steering by hand (never on the lift-off step of a landed vessel).
  const rcs = checkContact && !dark ? rcsStep(vessel, assembly, () => torqueNm, () => props.inertiaKgM2, tuning) : null;
  // Held for the whole step, whatever the engines do within it: mass is tracked separately below.
  // SAS points the nose of the capsule the vessel is controlled from (Milestone 7b): turned by π when that capsule is.
  const turnRad = sasMode === 'maneuver' ? burnTurnRad(vessel, assembly) : 0;
  const offsetRad = turnRad !== 0 ? turnRad : controlOffsetRad(vessel, assembly);
  const sasControl = attitudeControl(vessel.steer, torqueNm, tuning.sasNaturalFrequencyRadS, {
    mode: sasMode,
    holdAngleRad: offsetRad === 0 ? vessel.sasHoldAngleRad : vessel.sasHoldAngleRad + offsetRad,
    velocity: referenceVelocity(body, r0, v0, startReference),
    angleRad: offsetRad === 0 ? vessel.angleRad : vessel.angleRad + offsetRad,
    burnDirectionRad: burnDirection(vessel, timeS, sim),
    position: r0,
    targetDirectionRad,
  }, rcs?.steerTorqueNm ?? null);
  const fixedParams = {
    body,
    inertiaKgM2: props.inertiaKgM2,
    drag: vesselDragAreas(assembly, tuning.sideDragCoefficient, parachute, timeS, tuning.parachuteOpeningTimeS, legsAreOut),
    ...(tuning.transonicDrag ? { transonic: tuning.transonicDrag } : {}),
    ...(tuning.parachuteTorque && parachute.status !== 'stowed' && parachute.status !== 'destroyed'
      ? chuteAnchor(props, parachutePull(assembly, parachute, timeS, tuning.parachuteOpeningTimeS), tuning.parachuteTorque)
      : {}),
    control: offsetRad !== 0 && sasControl.kind === 'sas' ? { ...sasControl, targetRad: sasControl.targetRad - offsetRad } : sasControl,
    ...((): { field?: FlightField } => {
      const field = flightField(vessel, assembly, body, tuning, beams);
      return field ? { field } : {};
    })(),
  };

  // The step runs in segments: up to the moment a pool runs dry, then the feed is planned
  // again (an engine may go on to its next tanks, or go out) for the rest of the step.
  // Every pool is carried, burning or not, so the mass is always (mass − pools) + pools.
  const startPressurePa = airAt(body, startAltitudeM).pressurePa;
  // With RCS firing the plan includes the blocks, and the engines draw on its pools.
  let plan = rcs ? rcs.plan : status.plan;
  let burning = rcs ? burningIn(vessel, plan, assembly) : status.burningEngines;
  let thrusters = rcs ? rcs.thrusters : [];
  const rcsTurn = rcs?.thrusters[0]?.turn ?? 0;
  let propellant = vessel.propellant;
  let massKg = props.massKg;
  let elapsedS = 0;
  let nodeGainMS = 0;
  let nodeGainAcrossMS = 0;
  // Milestone R: how far the ship's clock falls behind home time this step (only relativistic segments add to it).
  let lagGainS = 0;
  // Milestone T: inside a compact body's sphere the motion is plain Newton and the clock runs slow at every speed.
  const compactRs = compactSchwarzschildM(body);
  let next: FlightVars = {
    rx: r0.x,
    ry: r0.y,
    vx: v0.x,
    vy: v0.y,
    angleRad: vessel.angleRad,
    angularRateRadS: vessel.angularRateRadS,
    pools: poolAmounts(plan),
  };
  for (;;) {
    let poolsKg = 0;
    for (const kg of next.pools) poolsKg += kg;
    const params: FlightParams =
      thrusters.length > 0
        ? { ...fixedParams, fixedMassKg: massKg - poolsKg, ...flightEngines(burning, props.comAcrossM, props.comM), thrusters }
        : { ...fixedParams, fixedMassKg: massKg - poolsKg, ...flightEngines(burning, props.comAcrossM, props.comM) };
    const segment = integrateFlightSegment(next, params, dtS - elapsedS, tuning.relativity, flightRules.infinitePropellant === true, compactRs);
    if (segment.lagGainS !== undefined) lagGainS += segment.lagGainS;
    next = segment.vars;
    if ((burning.length > 0 || thrusters.length > 0) && !flightRules.infinitePropellant) propellant = drainPools(propellant, plan.pools, next.pools);
    if (burning.length > 0) {
      nodeGainMS += (totalThrustN(burning, startPressurePa) / props.massKg) * segment.elapsedS;
      if (params.pushLeftEngines || params.pushRightEngines) nodeGainAcrossMS += (totalAcrossThrustN(burning, startPressurePa) / props.massKg) * segment.elapsedS;
    }
    let endPoolsKg = 0;
    for (const kg of next.pools) endPoolsKg += kg;
    massKg = params.fixedMassKg + endPoolsKg;
    elapsedS += segment.elapsedS;
    if (segment.emptied.length === 0) break;
    plan = feedPlan(assembly, propellant, rcs !== null);
    if (rcs) thrusters = firingThrusters(plan, rcs.thrusters[0]?.along ?? 0, rcs.thrusters[0]?.across ?? 0, rcsTurn);
    const after = burningIn(vessel, plan, assembly);
    events.push(...burnouts(vessel, burning, after, timeS + elapsedS));
    burning = after;
    next = { ...next, pools: poolAmounts(plan) };
    // Milestone R: with infinite propellant the pools refill from nothing, so the mass is back to the whole vessel's (the fixed
    // mass must not take the refilled pools out of itself). Only a step longer than a pool lasts gets here: the long steps between
    // the stars; burn warp's steps elsewhere are far shorter than any pool, so every flight before this is unchanged.
    if (flightRules.infinitePropellant) massKg = props.massKg;
  }

  let r = { x: next.rx, y: next.ry };
  let v = { x: next.vx, y: next.vy };
  const endTimeS = timeS + dtS;

  // Feet on shock struts and rigid hull points (2026-12-12, KSP-like landings): near the ground, each deployed leg's foot pushes,
  // damps and grips, and every corner of the rest of the contact shape is a rigid point the ground stops, holds by friction and
  // breaks if it hits harder than its part can take. A vessel rests on whatever touches, tips over if it is not balanced, and
  // counts as landed only once it has come to rest (below). A tuning without feet on the ground, and a star, keep the old
  // all-at-once touchdown.
  const ground = tuning.legs.ground;
  const feet = checkContact ? activeFeet(assembly, props, legsAreOut, tuning) : [];
  const toleranceOf = (partId: string): number =>
    assembly.allParts.find((part) => part.instanceId === partId)?.def.crashToleranceMS ?? assembly.core.at(-1)!.def.crashToleranceMS;
  const rigidGround = Boolean(ground) && !body.isStar;
  const points = checkContact && rigidGround ? [...feet, ...hullPoints(hardContactShape(assembly, props, legsAreOut, feet), toleranceOf)] : feet;
  let touchingPoints = 0;
  let supported = false;
  let brokenPartId: string | null = null;
  let brokenSpeedMS = 0;
  let brokenIsHull = false;
  if (points.length > 0 && ground && nearGround(body, r, endTimeS, points)) {
    const stepped = stepFeet({
      body,
      rotationRad: bodyRotationAt(body, endTimeS),
      r,
      v,
      angleRad: next.angleRad,
      angularRateRadS: next.angularRateRadS,
      massKg,
      inertiaKgM2: props.inertiaKgM2,
      dtS,
      feet: points,
      frictionCoefficient: ground.frictionCoefficient,
      maxNaturalFrequencyRadS: ground.maxNaturalFrequencyRadS,
      legsCanBreak: !flightRules.noCrashDamage && !body.isStar,
      start: { r: r0, angleRad: vessel.angleRad, rotationRad: bodyRotationAt(body, timeS) },
    });
    brokenPartId = stepped.brokenLegId;
    brokenSpeedMS = stepped.brokenSpeedMS;
    brokenIsHull = stepped.brokenIsHull;
    if (stepped.touching > 0) {
      // A point that was off the ground at the start of the step: a touchdown (a thump, and the speed it came down at).
      const startRotationRad = bodyRotationAt(body, timeS);
      if (!points.some((point) => groundAt(body, footPoint(r0, vessel.angleRad, point), startRotationRad).depthM > 0)) {
        const touch = assessTouchdown(body, r, v, next.angleRad, { maxVerticalSpeedMS: Infinity, maxHorizontalSpeedMS: Infinity, maxTiltRad: Infinity });
        events.push({ type: 'touchdown', timeS: endTimeS, vesselId: vessel.id, bodyId: body.id, descentSpeedMS: touch.descentSpeedMS, horizontalSpeedMS: touch.horizontalSpeedMS });
      }
      touchingPoints = stepped.touching;
      supported = stepped.supported;
      r = stepped.r;
      v = stepped.v;
      next = { ...next, rx: r.x, ry: r.y, vx: v.x, vy: v.y, angleRad: stepped.angleRad, angularRateRadS: stepped.angularRateRadS };
    }
  }

  // The old all-at-once touchdown: only with no feet on the ground in the tuning, or on a star.
  const contact =
    checkContact && !rigidGround
      ? lowestCorner(body, r, next.angleRad, feet.length > 0 ? hardContactShape(assembly, props, legsAreOut, feet) : contactShape(assembly, props, legsAreOut), bodyRotationAt(body, endTimeS))
      : null;
  // Crashes break a vessel up part by part (2026-12-01, as in KSP): a touchdown too fast for the part that touches, but slower than
  // `crashBreakup.wholeVesselSpeedMS`, destroys that part, which takes `absorbFraction` × its crash tolerance off the speed against
  // the ground; the rest flies on to meet the ground with its next part. Debris breaks whole, as before.
  let impactPartId: string | null = null;
  if (contact && contact.altitudeM <= 0 && tuning.crashBreakup && !flightRules.noCrashDamage && !body.isStar && !vessel.isDebris) {
    const limits = touchdownLimits(assembly, props, contact.partId, legsAreOut, tuning);
    const touchdown = assessTouchdown(body, r, v, next.angleRad, limits);
    const impactMS = Math.hypot(Math.max(0, touchdown.descentSpeedMS), touchdown.horizontalSpeedMS);
    const speedFailed = touchdown.descentSpeedMS > limits.maxVerticalSpeedMS || touchdown.horizontalSpeedMS > limits.maxHorizontalSpeedMS;
    const touching = massParts(assembly).find((part) => part.instanceId === contact.partId);
    if (speedFailed && touching && touching.parentId !== null && impactMS <= tuning.crashBreakup.wholeVesselSpeedMS) {
      impactPartId = touching.instanceId;
      const keep = Math.max(0, 1 - (touching.def.crashToleranceMS * tuning.crashBreakup.absorbFraction) / Math.max(impactMS, 1e-9));
      const groundVelocity = rotatingFrameVelocity(body, r);
      v = { x: groundVelocity.x + (v.x - groundVelocity.x) * keep, y: groundVelocity.y + (v.y - groundVelocity.y) * keep };
    }
  }
  // A foot or hull point that met the ground faster than its part can take breaks that part off (the rest flies on, to land on its
  // other feet or hit with its next part; a hull part's crumpling takes `absorbFraction` × its tolerance off the speed, as above).
  // The root part going takes the vessel with it. Where parts do not break one by one (debris, a tuning without it, or a hit faster
  // than `wholeVesselSpeedMS`), the whole vessel is lost.
  if (brokenPartId !== null && impactPartId === null) {
    // The root part breaking takes the whole vessel: reported here, with the speed it hit at.
    const brokenPart = massParts(assembly).find((part) => part.instanceId === brokenPartId);
    const rootBroken = brokenIsHull && brokenPart !== undefined && brokenPart.parentId === null && !brokenPart.def.overlay;
    if (tuning.crashBreakup && !vessel.isDebris && !rootBroken && brokenSpeedMS <= tuning.crashBreakup.wholeVesselSpeedMS) {
      impactPartId = brokenPartId;
      if (brokenIsHull) {
        const keep = Math.max(0, 1 - (toleranceOf(brokenPartId) * tuning.crashBreakup.absorbFraction) / Math.max(brokenSpeedMS, 1e-9));
        const groundVelocity = rotatingFrameVelocity(body, r);
        v = { x: groundVelocity.x + (v.x - groundVelocity.x) * keep, y: groundVelocity.y + (v.y - groundVelocity.y) * keep };
        next = { ...next, vx: v.x, vy: v.y };
      }
    } else {
      const touch = assessTouchdown(body, r, v, next.angleRad, { maxVerticalSpeedMS: Infinity, maxHorizontalSpeedMS: Infinity, maxTiltRad: Infinity });
      events.push({
        type: 'destroyed',
        timeS: endTimeS,
        vesselId: vessel.id,
        vesselName: vessel.name,
        isDebris: vessel.isDebris,
        bodyId: body.id,
        longitudeRad: longitudeAt(body, r, endTimeS),
        cause: touch.descentSpeedMS >= touch.horizontalSpeedMS ? 'vertical speed' : 'horizontal speed',
        descentSpeedMS: touch.descentSpeedMS,
        horizontalSpeedMS: touch.horizontalSpeedMS,
        tiltRad: touch.tiltRad,
      });
      return { vessel: null, events };
    }
  }
  if (contact && contact.altitudeM <= 0 && impactPartId === null) {
    const limits = touchdownLimits(assembly, props, contact.partId, legsAreOut, tuning);
    const touchdown = assessTouchdown(body, r, v, next.angleRad, limits);
    const longitudeRad = longitudeAt(body, r, endTimeS);

    // A sandbox's "no crash damage" (Milestone UX) lets any touchdown settle; a star still destroys.
    if ((!touchdown.safe && !flightRules.noCrashDamage) || body.isStar) {
      // Milestone T: a black hole's radius is its event horizon; the ship is lost beyond it, not burned up.
      const horizon = body.compact?.kind === 'blackHole';
      const cause =
        horizon
          ? 'horizon'
          : body.isStar
          ? 'star'
          : touchdown.tiltRad > limits.maxTiltRad
          ? 'tilt'
          : touchdown.horizontalSpeedMS > limits.maxHorizontalSpeedMS
            ? 'horizontal speed'
            : 'vertical speed';
      events.push({
        type: 'destroyed',
        timeS: endTimeS,
        vesselId: vessel.id,
        vesselName: vessel.name,
        isDebris: vessel.isDebris,
        bodyId: body.id,
        longitudeRad,
        cause,
        descentSpeedMS: touchdown.descentSpeedMS,
        horizontalSpeedMS: touchdown.horizontalSpeedMS,
        tiltRad: touchdown.tiltRad,
        ...(horizon ? { clocks: { shipTimeS: endTimeS - ((vessel.clockLagS ?? 0) + lagGainS), homeTimeS: endTimeS } } : {}),
      });
      return { vessel: null, events };
    }

    // Safe (only with no feet on the ground in the tuning): it settles on the spot and turns with the ground, keeping its tilt
    // (clamped to the limit).
    const tiltRad = clamp(angleDelta(Math.atan2(r.y, r.x), next.angleRad), -limits.maxTiltRad, limits.maxTiltRad);
    const pose = standingPose(body, assembly, massProps(assembly, propellant), legsAreOut, longitudeRad, endTimeS, tuning, tiltRad);
    events.push({
      type: 'landed',
      timeS: endTimeS,
      vesselId: vessel.id,
      bodyId: body.id,
      descentSpeedMS: touchdown.descentSpeedMS,
      horizontalSpeedMS: touchdown.horizontalSpeedMS,
    });
    return {
      vessel: {
        ...vessel,
        motion: { kind: 'landed', longitudeRad, tiltRad },
        angleRad: pose.angleRad,
        angularRateRadS: pose.angularRateRadS,
        sasHoldAngleRad: pose.angleRad,
        // Standing on the ground, SAS holds the angle the vessel stands at rather than following a velocity it no
        // longer has, so a later lift-off does not tip it over (as after a parachute landing).
        sasMode: sasMode === 'off' ? 'off' : 'hold',
        velocityReference: startReference,
        propellant,
        parachute,
        legs: settledLegs(legsAreOut),
        nodes: [],
      },
      events,
    };
  }

  // Landed is only a label (2026-12-13, save format 26): it changes nothing about the physics, which goes on exactly as it was (the
  // user: "shouldnt be a no physics state, it shouldnt change anything about physics etc like kps"). The label goes on once the vessel
  // comes to rest on the ground (touching, slow against the ground, hardly turning against it, no longer being pushed about), and comes
  // off once nothing touches the ground or it moves or turns clearly faster than that again (a margin, so it does not flicker).
  let label: { longitudeRad: number; tiltRad: number; heightM: number } | null = null;
  let holdAtRad: number | null = null;
  if (ground && rigidGround) {
    const touching = touchingPoints > 0 && impactPartId === null;
    const stays = landedLabel && touching && !movingOnGround(body, r, v, next.angularRateRadS, ground);
    // Not while its legs are still swinging: it has not come to rest until they are where they will stay.
    const becomes = !landedLabel && touching && supported && !legsMoving(vessel.legs, endTimeS, tuning) && settledOnFeet(body, r0, v0, r, v, next.angularRateRadS, dtS, ground);
    if (stays || becomes) {
      const longitudeRad = longitudeAt(body, r, endTimeS);
      label = {
        longitudeRad,
        tiltRad: angleDelta(Math.atan2(r.y, r.x), next.angleRad),
        heightM: Math.hypot(r.x, r.y) - body.radiusM - terrainHeightM(body, longitudeRad),
      };
    }
    if (becomes && sasMode !== 'off' && sasMode !== 'hold') {
      // The one thing the label changes (as since 2026-12-12): SAS aiming anywhere but where it points (prograde or retrograde on a
      // velocity it hardly has, radial, or a target) holds where it points instead, so a later lift-off goes up as it stands and does
      // not tip it over. At prograde or retrograde (slower than SAS follows, so already holding still) this pushes it exactly as before.
      sasMode = 'hold';
      holdAtRad = next.angleRad;
    }
    if (becomes) {
      const rest = assessTouchdown(body, r, v, next.angleRad, { maxVerticalSpeedMS: Infinity, maxHorizontalSpeedMS: Infinity, maxTiltRad: Infinity });
      events.push({ type: 'landed', timeS: endTimeS, vesselId: vessel.id, bodyId: body.id, descentSpeedMS: rest.descentSpeedMS, horizontalSpeedMS: rest.horizontalSpeedMS, settled: true });
    } else if (landedLabel && !stays) {
      events.push({ type: 'liftoff', timeS: endTimeS, vesselId: vessel.id, bodyId: body.id });
    }
  }

  // Passing the switch altitude changes which velocity prograde follows.
  const switchAltitudeM = tuning.velocityReferenceSwitchAltitudeM;
  const endAltitudeM = Math.hypot(r.x, r.y) - body.radiusM;
  let velocityReference = startReference;
  if (startAltitudeM < switchAltitudeM && endAltitudeM >= switchAltitudeM) velocityReference = 'orbit';
  if (startAltitudeM >= switchAltitudeM && endAltitudeM < switchAltitudeM) velocityReference = 'surface';

  // A burn in progress eats into the maneuver node.
  const plannedNode = burnNode(vessel);
  let node = plannedNode;
  if (node && status.burning) {
    if (!node.remaining) {
      // From a minute before the suggested start, any thrust counts as the burn, and its direction is fixed.
      const info = nodeInfo(vessel, timeS, sim);
      if (info && (info.startInS ?? info.timeToNodeS) <= NODE_BURN_WINDOW_S) node = { ...node, remaining: info.deltaV };
    }
    if (node.remaining) {
      const remaining = {
        // The velocity gained: along the nose and, for engines lying on their side, across it.
        x: node.remaining.x - (nodeGainAcrossMS === 0 ? Math.cos(vessel.angleRad) * nodeGainMS : Math.cos(vessel.angleRad) * nodeGainMS - Math.sin(vessel.angleRad) * nodeGainAcrossMS),
        y: node.remaining.y - (nodeGainAcrossMS === 0 ? Math.sin(vessel.angleRad) * nodeGainMS : Math.sin(vessel.angleRad) * nodeGainMS + Math.cos(vessel.angleRad) * nodeGainAcrossMS),
      };
      if (Math.hypot(remaining.x, remaining.y) < NODE_DONE_BELOW_MS) {
        node = null;
        events.push({ type: 'nodeCompleted', timeS: endTimeS, vesselId: vessel.id });
      } else {
        node = { ...node, remaining };
      }
    }
  }

  // A part lost to load or heat (Milestone 10): an overlay (a fairing) just burns off; the root part going takes the vessel with it;
  // any other part leaves with what hangs beyond it, as the caller's split. The first loss in a step is the one that counts.
  let cutAt: string | undefined;
  let blueprintNow = vessel.blueprint;
  const lose = (partId: string, cause: 'structure' | 'heat' | 'pressure' | 'impact' | 'dust'): 'destroyed' | 'lost' => {
    const part = massParts(assembly).find((candidate) => candidate.instanceId === partId);
    const isDocked = partId.includes(DOCK_SEPARATOR);
    const destroyAll = (): 'destroyed' => {
      events.push({ type: 'destroyed', timeS: endTimeS, vesselId: vessel.id, vesselName: vessel.name, isDebris: vessel.isDebris, bodyId: body.id, longitudeRad: longitudeAt(body, r, endTimeS), cause: cause === 'impact' ? 'vertical speed' : cause, descentSpeedMS: 0, horizontalSpeedMS: 0, tiltRad: 0 });
      return 'destroyed';
    };
    if (!part) return destroyAll();
    if (cutAt === undefined) {
      // A docked partner's part is cut through its merged id (the splitter reads those); a partner's fairing takes the vessel (it has no blueprint here to strip).
      // A surface-mounted part (an overlay; a strut placed end to end) has column −2.
      const surface = part.def.overlay || part.column === -2;
      if (surface && isDocked) return destroyAll();
      if (surface) blueprintNow = { ...blueprintNow, parts: blueprintNow.parts.filter((instance) => instance.id !== partId) };
      else if (part.parentId === null) return destroyAll();
      else cutAt = partId;
      events.push({ type: 'partLost', timeS: endTimeS, vesselId: vessel.id, vesselName: vessel.name, partName: part.def.name, partId, cause });
    }
    return 'lost';
  };

  // A part broken on the ground (see above) goes first: with what hangs beyond it, as any lost part; the root takes the vessel.
  if (impactPartId !== null && lose(impactPartId, 'impact') === 'destroyed') return { vessel: null, events };
  const crashedAt = impactPartId !== null && cutAt === impactPartId ? impactPartId : undefined;

  // Structure (Milestone 10): a joint carrying more than it can, or air pressing harder than the leading part can take, breaks the vessel up.
  if (tuning.structure && flightRules.structureFailure) {
    const relX = v.x + body.rotationRateRadS * r.y;
    const relY = v.y - body.rotationRateRadS * r.x;
    const speedMS = Math.hypot(relX, relY);
    const air = airAt(body, endAltitudeM);
    const cosAttack = speedMS > 0 ? (relX * Math.cos(next.angleRad) + relY * Math.sin(next.angleRad)) / speedMS : 1;
    const q = 0.5 * air.densityKgM3 * speedMS * speedMS;
    let areaM2 = dragAreaAt(fixedParams.drag, cosAttack);
    if (tuning.transonicDrag && air.densityKgM3 > 0) {
      const sound = speedOfSoundAt(body, endAltitudeM);
      if (sound !== null) areaM2 = fixedParams.drag.fixedM2 + (areaM2 - fixedParams.drag.fixedM2) * machMultiplier(tuning.transonicDrag, speedMS / sound);
    }
    // Thick air crushes hollow parts (Milestone 11d): the part furthest over its limit goes, with what hangs beyond it.
    // 2026-12-13 (the user): only deep in a gas giant's air; Vesper's ground no longer crushes anything.
    const crushed = body.gasGiant ? crushedPart(massParts(assembly), air.pressurePa, tuning.structure) : null;
    if (crushed && lose(crushed.instanceId, 'pressure') === 'destroyed') return { vessel: null, events };
    const loads = jointLoads(assembly, propellant, partThrusts(burning, air.pressurePa), q * areaM2, cosAttack, tuning.structure);
    const worst = worstJoint(loads);
    const lead = leadingParts(assembly, cosAttack >= 0);
    const brokenPressure = q > 0 && lead.some((part) => overPressure(part, q, tuning.structure!));
    const overloaded = worst !== null && worst.ratio > 1;
    if (overloaded || brokenPressure) {
      // A joint gives way where it is: the child side of it leaves. Air pressure takes the part that leads into the air.
      const failing = overloaded ? childOf(assembly, worst!.joint.upperId, worst!.joint.lowerId) : lead.find((part) => overPressure(part, q, tuning.structure!))!.instanceId;
      const lost = lose(failing, 'structure');
      if (lost === 'destroyed') return { vessel: null, events };
    }
  }

  // Heat (Milestone 10): the air heats the part leading into it; a part over its limit is lost, and with it the vessel.
  let heat = vessel.heat;
  if (tuning.heat) {
    const relX = v.x + body.rotationRateRadS * r.y;
    const relY = v.y - body.rotationRateRadS * r.x;
    const speedMS = Math.hypot(relX, relY);
    const density = airAt(body, endAltitudeM).densityKgM3;
    const flux = density > 0 && speedMS > 0 ? heatMultiplier * (body.atmosphere?.heatFactor ?? 1) * heatFluxWm2(tuning.heat, density, speedMS) : 0;
    const noseFirst = relX * Math.cos(next.angleRad) + relY * Math.sin(next.angleRad) >= 0;
    // A burning engine heats its own part by a small share of its jet power (thrust × exhaust speed / 2).
    let engineWatts: Record<string, number> | undefined;
    if (flightRules.engineHeat && tuning.heat.engineHeatFraction !== undefined && burning.length > 0) {
      engineWatts = {};
      const pressurePa = airAt(body, endAltitudeM).pressurePa;
      // How far the air has thinned, as the flame is drawn: 0 at sea level, 1 in vacuum (it widens and lengthens as the air thins).
      const vacuum = body.atmosphere ? 1 - Math.min(1, pressurePa / body.atmosphere.seaLevelPressurePa) : 1;
      // Radiators (Milestone 12t) carry away waste heat from engines with their own heat share (the nuclear engine), first come first served.
      let rejectW = burning.some(({ engine }) => engine.part.def.engine?.heatFraction !== undefined) ? powerSummary(assembly, extendedSet(vessel.panels)).radiatorRejectW : 0;
      for (const { engine, output } of burning) {
        const def = engine.part.def.engine!;
        const jetWatts = (thrustAt(def, pressurePa, output) * ispAt(def, pressurePa) * G0_MS2) / 2;
        let watts = jetWatts * (def.heatFraction ?? tuning.heat.engineHeatFraction);
        if (def.heatFraction !== undefined) {
          const taken = Math.min(watts, rejectW);
          watts -= taken;
          rejectW -= taken;
        }
        engineWatts[engine.part.instanceId] = (engineWatts[engine.part.instanceId] ?? 0) + watts;
        // 2026-12-16: an engine's exhaust heats the parts it plays on, until they burn off. 2026-12-17 (the user): by how much of the
        // drawn flame each part stops and how hot that part of the flame is (the core hottest), through the part's heat capacity.
        if (tuning.heat.plumeHeatFraction !== undefined) {
          for (const { part, share } of plumeHeatShares(assembly, engine.part, output, vacuum)) {
            engineWatts[part.instanceId] = (engineWatts[part.instanceId] ?? 0) + plumeWatts(jetWatts * tuning.heat.plumeHeatFraction * share, share, part, tuning.heat);
          }
        }
      }
    }
    // The day side of a body with surface heat (Ember) heats every part, near the ground (Milestone 11d).
    let ambient = heatMultiplier * surfaceHeatFluxWm2(body, r, endAltitudeM, endTimeS);
    // Milestone T: Lantern's beam heats every part for the share of the step a beam is on the vessel (zero round any other body).
    if (body.compact?.pulsar) ambient += heatMultiplier * beamFluxOverStepWm2(body, r, endTimeS - dtS, endTimeS);
    // 2026-12-17: the beam comes in pulses, so its average over a turn (as rails warp uses) decides how slowly the parts cool between them.
    const pulsar = pulsarOf(body);
    const steadyWm2 = pulsar ? heatMultiplier * beamDuty(pulsar) * beamPeakFluxWm2(pulsar, Math.hypot(r.x, r.y)) : 0;
    const result = stepHeat(vessel.heat, endTimeS, dtS, flux > 0 ? leadingParts(assembly, noseFirst) : [], flux, assembly, tuning.heat, engineWatts, ambient, steadyWm2);
    heat = result.heat;
    if (result.failedPartId !== null && heatMultiplier > 0) {
      if (lose(result.failedPartId, 'heat') === 'destroyed') return { vessel: null, events };
    }
  }

  // Milestone I: dust between the stars wears whatever faces the motion (nothing without the tuning or inside a star's system).
  let dust = vessel.dust;
  if (tuning.interstellar && body.isSpace) {
    const speedMS = Math.hypot(v.x, v.y);
    const noseFirst = v.x * Math.cos(next.angleRad) + v.y * Math.sin(next.angleRad) >= 0;
    const shielded = vessel.machines !== undefined && assembly.allParts.some((part) => part.def.activeDustShield !== undefined && vessel.machines![part.instanceId] === true);
    // A burning drive pointed into the motion (flying tail first) clears the way: question 5.
    const driveForward = burning.length > 0 && !noseFirst;
    const worn = wearDust(dust, assembly, speedMS, noseFirst, dtS - lagGainS, speedMS * dtS, shielded, driveForward, vessel.id, tuning.interstellar);
    dust = worn.dust;
    if (worn.wornThroughPartId !== null) {
      const part = assembly.allParts.find((candidate) => candidate.instanceId === worn.wornThroughPartId);
      events.push({ type: 'dustShieldWorn', timeS: endTimeS, vesselId: vessel.id, vesselName: vessel.name, partName: part?.def.name ?? '' });
    }
    if (worn.destroyedPartId !== null && lose(worn.destroyedPartId, 'dust') === 'destroyed') return { vessel: null, events };
  }

  return {
    ...(cutAt !== undefined ? { cutAt } : {}),
    ...(crashedAt !== undefined ? { crashedAt } : {}),
    vessel: {
      ...vessel,
      ...(blueprintNow !== vessel.blueprint ? { blueprint: blueprintNow } : {}),
      ...(heat ? { heat } : vessel.heat ? { heat: undefined } : {}),
      ...(dust !== vessel.dust ? { dust } : {}),
      // Legs caught mid-swing when the vessel touches the ground stay where they count (stowed: a swinging leg holds nothing up), as at
      // a touchdown before 2026-12-13, so they never spring out under a vessel resting on the ground and throw it up.
      ...(touchingPoints > 0 && hasLegs(assembly) && legsMoving(vessel.legs, endTimeS, tuning) ? { legs: settledLegs(legsAreOut) } : {}),
      // The burn eats into the first node; once it is done, the next one in the chain is first.
      nodes: node === plannedNode ? vessel.nodes : node ? [node, ...vessel.nodes.slice(1)] : vessel.nodes.slice(1),
      // Landed (only a label, save format 26) or flying; a vessel splitting this step is handed on flying, and labelled again once at rest.
      motion: label && cutAt === undefined ? { kind: 'landed', ...label, r, v } : { kind: 'physics', r, v },
      angleRad: next.angleRad,
      angularRateRadS: next.angularRateRadS,
      // While the player steers, hold mode aims for where the turn will stop.
      sasHoldAngleRad:
        holdAtRad !== null
          ? holdAtRad
          : vessel.steer !== 0 && torqueNm > 0
          ? sasRestAngle(
              next.angleRad,
              next.angularRateRadS,
              tuning.sasNaturalFrequencyRadS,
              torqueNm / props.inertiaKgM2,
            )
          : vessel.sasHoldAngleRad,
      sasMode,
      velocityReference,
      propellant,
      parachute,
      // Milestone R: the time its own clock fell behind in this step (only above the relativity threshold; absent otherwise).
      ...(lagGainS > 0 ? { clockLagS: (vessel.clockLagS ?? 0) + lagGainS } : {}),
    },
    events,
  };
}

/**
 * Why a vessel's armed parachute is still waiting, or null if it opens now.
 * The flight readouts show the same answer, so the HUD always agrees with the sim.
 */
export function armedParachuteWait(
  vessel: VesselState,
  r: Vec2,
  v: Vec2,
  assembly: Assembly,
  props: MassProps,
  legsAreOut: boolean,
  sim: SimContext,
  /** Milestone LF: the moment, to measure the height above the terrain (left out: above the radius). */
  timeS?: number,
): ParachuteWait | null {
  const body = getBody(sim.bodies, vessel.bodyId);
  const radiusM = Math.hypot(r.x, r.y);
  const air = referenceVelocity(body, r, v, 'surface');
  return parachuteWait({
    densityKgM3: airAt(body, radiusM - body.radiusM).densityKgM3,
    heightM: lowestCornerAltitude(body, r, vessel.angleRad, contactShape(assembly, props, legsAreOut), timeS === undefined ? undefined : bodyRotationAt(body, timeS)),
    airspeedMS: Math.hypot(air.x, air.y),
    verticalSpeedMS: (air.x * r.x + air.y * r.y) / radiusM,
    safeSpeedMS: safeParachuteSpeedMS(assembly),
    openBelowM: sim.catalog.tuning.parachuteOpenBelowM,
  });
}

function advanceLanded(
  vessel: VesselState,
  longitudeRad: number,
  assembly: Assembly,
  status: EngineStatus,
  timeS: number,
  dtS: number,
  sim: SimContext,
  targetDirectionRad: number | null,
  flightRules: FlightRules = DEFAULT_FLIGHT_RULES,
): VesselAdvance {
  const body = getBody(sim.bodies, vessel.bodyId);
  const props = massProps(assembly, vessel.propellant);
  // A landed vessel's legs are settled (see the touchdown), so this does not change while it stands.
  const legsAreOut = hasLegs(assembly) && legsOut(vessel.legs, timeS, sim.catalog.tuning);
  // The tilt it touched down with (2026-12-12); upright when it has none.
  const tiltRad = vessel.motion.kind === 'landed' ? vessel.motion.tiltRad : undefined;
  const heightM = vessel.motion.kind === 'landed' ? vessel.motion.heightM : undefined;
  const pose = restingPose(body, assembly, props, legsAreOut, longitudeRad, timeS, sim.catalog.tuning, tiltRad, heightM);

  if (status.burning) {
    const thrustN = totalThrustN(status.burningEngines, airAt(body, 0).pressurePa);
    // A launch clamp (Milestone UX) holds the vessel down until the stage key releases it.
    if (liftsOff(thrustN, props.massKg, body, pose.r, tiltRad) && !assembly.allParts.some((part) => part.def.launchClamp)) {
      // Released: it starts with the ground's velocity and flies this step.
      const released: VesselState = {
        ...vessel,
        angleRad: pose.angleRad,
        angularRateRadS: pose.angularRateRadS,
        sasHoldAngleRad: pose.angleRad,
        launchedAtS: vessel.launchedAtS ?? timeS,
      };
      // No contact check on this step: it is leaving the ground, not arriving.
      const flown = advanceFlying(released, pose.r, pose.v, assembly, status, timeS, dtS, sim, false, targetDirectionRad, flightRules);
      return {
        vessel: flown.vessel,
        events: [{ type: 'liftoff', timeS, vesselId: vessel.id, bodyId: body.id }, ...flown.events],
      };
    }
  }

  // Held down. A static fire still drains the tanks, pool by pool, re-planned whenever one runs dry.
  const events: SimEvent[] = [];
  let propellant = vessel.propellant;
  let plan = status.plan;
  let burning = status.burningEngines;
  let elapsedS = 0;
  while (burning.length > 0 && !flightRules.infinitePropellant) {
    const flows = plan.pools.map(() => 0);
    for (const { engine, output } of burning) addEngineFlow(flows, engine, fullMassFlowKgS(engine.part.def.engine!) * output);
    const restS = dtS - elapsedS;
    // The first pool to run dry within the rest of the step, if any.
    let firstS = Infinity;
    plan.pools.forEach((pool, index) => {
      if (flows[index]! > 0 && pool.amountKg - flows[index]! * restS <= 0) firstS = Math.min(firstS, pool.amountKg / flows[index]!);
    });
    const runS = Math.min(firstS, restS);
    const remaining = plan.pools.map((pool, index) =>
      firstS <= restS && pool.amountKg / flows[index]! === firstS ? 0 : pool.amountKg - flows[index]! * runS,
    );
    propellant = drainPools(propellant, plan.pools, remaining);
    if (firstS > restS) break;
    elapsedS += firstS;
    plan = feedPlan(assembly, propellant);
    const after = burningIn(vessel, plan, assembly);
    events.push(...burnouts(vessel, burning, after, timeS + elapsedS));
    burning = after;
  }

  const after = restingPose(body, assembly, massProps(assembly, propellant), legsAreOut, longitudeRad, timeS + dtS, sim.catalog.tuning, tiltRad, heightM);
  const standing: VesselState = {
    ...vessel,
    propellant,
    angleRad: after.angleRad,
    angularRateRadS: after.angularRateRadS,
    sasHoldAngleRad: after.angleRad,
  };
  // What the ground does to a standing vessel: a day side's heat (Ember), thick air's crush (Vesper). Nothing on any other world.
  const ground = landedEffects(standing, longitudeRad, timeS, timeS + dtS, sim, flightRules.heatMultiplier, flightRules.structureFailure);
  return { vessel: ground.vessel, events: [...events, ...ground.events] };
}

/** Whether any foot could be on the ground: the centre of mass within the feet's reach (and a few metres) of the ground below it. */
function nearGround(body: Body, r: Vec2, timeS: number, feet: readonly Foot[]): boolean {
  const reachM = feet.reduce((most, foot) => Math.max(most, Math.hypot(foot.alongM, foot.acrossM) + foot.strokeM), 0) + 5;
  // 2026-12-13: a gas giant's ground is its floor (`surfaceRadiusM`).
  if (body.gasGiant) return Math.hypot(r.x, r.y) - (body.radiusM - body.gasGiant.floorDepthM) < reachM;
  return Math.hypot(r.x, r.y) - body.radiusM - terrainHeightM(body, longitudeOf(body, r, timeS)) < reachM;
}

/**
 * Whether a vessel labelled landed is moving again (2026-12-13): faster than `leaveSpeedMS`, or turning faster than `leaveRateRadS`,
 * against the ground under it. Clearly above the speeds it came to rest under, so the label does not flicker.
 */
function movingOnGround(body: Body, r: Vec2, v: Vec2, angularRateRadS: number, ground: NonNullable<Tuning['legs']['ground']>): boolean {
  const omega = body.rotationRateRadS;
  const relX = v.x + omega * r.y;
  const relY = v.y - omega * r.x;
  return Math.hypot(relX, relY) > (ground.leaveSpeedMS ?? 4 * ground.settleSpeedMS) || Math.abs(angularRateRadS - omega) > (ground.leaveRateRadS ?? 4 * ground.settleRateRadS);
}

/**
 * Whether a vessel on its feet has come to rest (2026-12-12): moving slower than `settleSpeedMS` and turning slower than
 * `settleRateRadS` against the ground under it, and its velocity against the ground changed this step by less than
 * `settleAccelFraction` of gravity (so it is not merely at the top or bottom of a bounce, nor being lifted by its engines).
 */
function settledOnFeet(body: Body, r0: Vec2, v0: Vec2, r: Vec2, v: Vec2, angularRateRadS: number, dtS: number, ground: NonNullable<Tuning['legs']['ground']>): boolean {
  const omega = body.rotationRateRadS;
  const relX = v.x + omega * r.y;
  const relY = v.y - omega * r.x;
  if (Math.hypot(relX, relY) > ground.settleSpeedMS || Math.abs(angularRateRadS - omega) > ground.settleRateRadS) return false;
  const startX = v0.x + omega * r0.y;
  const startY = v0.y - omega * r0.x;
  const gravityMS2 = body.mu / (r.x * r.x + r.y * r.y);
  return Math.hypot(relX - startX, relY - startY) / dtS < ground.settleAccelFraction * gravityMS2;
}
