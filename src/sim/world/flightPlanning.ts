import { airAt } from '../bodies/atmosphere';
import { maxTerrainM, surfaceRadiusM } from '../bodies/terrain';
import { getBody, surfaceGravityMS2 } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { timeToRadius } from '../orbit/events';
import { staged, vesselStats, type VesselStats } from '../vessel/deltaV';
import { thrustAt } from '../vessel/engine';
import { feedPlan } from '../vessel/feed';
import { engineLit, engineSwitchedOff, partDirection } from './advanceVessel';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import { groundClearanceM } from './rails';
import type { VesselState } from './state';
import { vesselAssembly } from '../vessel/merged';

/**
 * Readouts for planning what to do next: how much Δv is left, when the
 * vessel would hit the ground, and the last moment a braking burn still
 * stops it. Pure and read-only; the HUD calls them for the flown vessel only.
 * They are kept out of `flightReadouts`, which the career update runs every
 * tick.
 */

/** Δv left, in vacuum and at the pressure around the vessel now. */
export interface DeltaVLeft {
  /** The stage burning now (or, with nothing lit, the next stage that burns). */
  readonly stageVacuumMS: number;
  readonly stageHereMS: number;
  /** Every stage still to come, this one included. */
  readonly totalVacuumMS: number;
  readonly totalHereMS: number;
}

/**
 * The vessel's design as the engineer's panel would read it now: the presses
 * already made count as one, the press that lit the engines burning now.
 * Their decouplers are gone (separation removed them), and their engines keep
 * burning as the first stage.
 */
export function remainingDesign(vessel: VesselState, sim: SimContext): Blueprint {
  const blueprint = staged(vessel.blueprint, sim.catalog);
  const current = vessel.nextStage - 1;
  if (current < 0 || !blueprint.parts.some((part) => part.stage !== undefined && part.stage < current)) return blueprint;
  return {
    ...blueprint,
    parts: blueprint.parts.map((part) => (part.stage !== undefined && part.stage < current ? { ...part, stage: current } : part)),
  };
}

/** The engineer's figures for the vessel as it is now, with the propellant on board, at `pressurePa`. */
export function remainingStats(vessel: VesselState, pressurePa: number, sim: SimContext): VesselStats {
  const body = getBody(sim.bodies, vessel.bodyId);
  return vesselStats(remainingDesign(vessel, sim), sim.catalog, {
    gravityMS2: surfaceGravityMS2(body),
    seaLevelPressurePa: pressurePa,
    propellant: vessel.propellant,
  });
}

/** Δv left for the vessel now, computed afresh. Debris never burns and has none. */
export function deltaVLeft(vessel: VesselState, pressurePa: number, sim: SimContext): DeltaVLeft {
  if (vessel.isDebris) return { stageVacuumMS: 0, stageHereMS: 0, totalVacuumMS: 0, totalHereMS: 0 };
  const stats = remainingStats(vessel, pressurePa, sim);
  const first = stats.stages[0];
  return {
    stageVacuumMS: first?.vacuum.deltaVMS ?? 0,
    stageHereMS: first?.seaLevel.deltaVMS ?? 0,
    totalVacuumMS: stats.totalVacuumDeltaVMS,
    totalHereMS: stats.totalSeaLevelDeltaVMS,
  };
}

/**
 * How far the cached Δv may lag the vessel before it is computed again:
 * propellant changed by more than this fraction of the vessel's mass, or the
 * pressure around it by more than this many pascals. Together they keep the
 * cached figures within `DELTA_V_CACHE_TOLERANCE_MS` of a fresh computation.
 */
export const DELTA_V_CACHE_MASS_FRACTION = 0.0005;
export const DELTA_V_CACHE_PRESSURE_PA = 250;
/** The most the cached Δv may differ from a fresh computation (m/s); checked by the tests. */
export const DELTA_V_CACHE_TOLERANCE_MS = 2;

interface CachedDeltaV {
  readonly nextStage: number;
  readonly isDebris: boolean;
  readonly propellantKg: number;
  readonly massKg: number;
  readonly pressurePa: number;
  readonly sim: SimContext;
  readonly result: DeltaVLeft;
}
const deltaVCache = new WeakMap<Blueprint, CachedDeltaV>();

const propellantOnBoard = (vessel: VesselState): number => Object.values(vessel.propellant).reduce((sum, kg) => sum + kg, 0);

/**
 * Δv left, recomputed only when the design, the stage counter, the
 * propellant or the pressure has changed by more than the set amounts, so it
 * costs nothing on most frames. The cache only remembers; it never changes
 * the world.
 */
export function cachedDeltaVLeft(vessel: VesselState, pressurePa: number, massKg: number, sim: SimContext): DeltaVLeft | null {
  // The engineer's computation reads one design; a docked vessel is several (Milestone 7b), so it has no figure.
  if (vessel.docked.length > 0) return null;
  const propellantKg = propellantOnBoard(vessel);
  const known = deltaVCache.get(vessel.blueprint);
  if (
    known &&
    known.sim === sim &&
    known.nextStage === vessel.nextStage &&
    known.isDebris === vessel.isDebris &&
    Math.abs(known.propellantKg - propellantKg) <= DELTA_V_CACHE_MASS_FRACTION * massKg &&
    Math.abs(known.pressurePa - pressurePa) <= DELTA_V_CACHE_PRESSURE_PA
  ) {
    return known.result;
  }
  const result = deltaVLeft(vessel, pressurePa, sim);
  deltaVCache.set(vessel.blueprint, { nextStage: vessel.nextStage, isDebris: vessel.isDebris, propellantKg, massKg, pressurePa, sim, result });
  return result;
}

/** When the vessel would reach the ground if nothing is done. */
export interface ImpactTime {
  readonly inS: number;
  /** False inside or above an atmosphere: drag is ignored, so the time is "about". */
  readonly exact: boolean;
}

/**
 * Seconds until the vessel's lowest point (standing as it would land) reaches
 * the ground on its present path, with gravity alone. Around an airless body
 * this is the time rails warp's impact stop uses; with air, drag is ignored.
 * Null when landed or when the path does not meet the ground.
 */
export function timeToImpact(vessel: VesselState, timeS: number, sim: SimContext): ImpactTime | null {
  if (vessel.motion.kind === 'landed') return null;
  const body = getBody(sim.bodies, vessel.bodyId);
  // Milestone N: nothing to hit between the stars.
  if (body.isSpace) return null;
  const { r, v } = vesselKinematics(vessel, timeS, sim);
  // Milestone LF: around an airless body, the top of the highest hills, exactly what the event finder (rails warp's
  // impact stop) uses; in air, the ground below now (hills further along the path are not looked ahead to).
  const groundM = (body.atmosphere ? surfaceRadiusM(body, r, timeS) : body.radiusM + maxTerrainM(body)) + groundClearanceM(vessel, sim);
  const inS = nearlyRadial(r, v, body.mu) ? radialTimeToRadius(r, v, body.mu, groundM) : timeToRadius({ r, v }, body.mu, groundM, 'inward');
  if (inS === null) return null;
  return { inS, exact: body.atmosphere === null };
}

/**
 * True when a path is so close to a straight line through the body's centre
 * that the conic's own formulas lose their accuracy: its semi-latus rectum
 * h²/μ is under a millionth of the distance.
 */
function nearlyRadial(r: { x: number; y: number }, v: { x: number; y: number }, mu: number): boolean {
  const h = r.x * v.y - r.y * v.x;
  return (h * h) / mu < 1e-6 * Math.hypot(r.x, r.y);
}

/**
 * Seconds until a straight-up-and-down path falls to `radiusM`, from Kepler's
 * equation for a radial orbit (closed: r = a(1 − cos E), t ∝ E − sin E; open:
 * r = a(cosh H − 1), t ∝ sinh H − H). Null if it escapes upward.
 */
export function radialTimeToRadius(r: { x: number; y: number }, v: { x: number; y: number }, mu: number, radiusM: number): number | null {
  const distanceM = Math.hypot(r.x, r.y);
  if (distanceM <= radiusM) return 0;
  const outMS = (r.x * v.x + r.y * v.y) / distanceM;
  const energy = (v.x * v.x + v.y * v.y) / 2 - mu / distanceM;
  if (energy < 0) {
    const a = -mu / (2 * energy);
    const anomaly = (radius: number) => Math.acos(Math.min(1, Math.max(-1, 1 - radius / a)));
    const now = outMS > 0 ? anomaly(distanceM) : 2 * Math.PI - anomaly(distanceM);
    const end = 2 * Math.PI - anomaly(radiusM);
    const f = (E: number) => E - Math.sin(E);
    return Math.sqrt((a * a * a) / mu) * (f(end) - f(now));
  }
  if (outMS >= 0) return null;
  // Falling on an open path (from rest at infinity when the energy is zero).
  const a = Math.max(mu / (2 * Math.max(energy, 1e-12)), 1e-9);
  const anomaly = (radius: number) => Math.acosh(1 + radius / a);
  const g = (H: number) => Math.sinh(H) - H;
  return Math.sqrt((a * a * a) / mu) * (g(anomaly(distanceM)) - g(anomaly(radiusM)));
}

/** The latest moment a full-thrust braking burn still stops the vessel at the ground. */
export interface BrakingStart {
  /** Seconds from now until the burn must start (0 when it should already have). */
  readonly inS: number;
  /** The height of the vessel's lowest point when it starts. */
  readonly altitudeM: number;
  /** True when even a burn starting now cannot stop it in time. */
  readonly late: boolean;
}

/**
 * The latest braking start (a "suicide burn" readout) for a vertical fall:
 * the vessel falls with surface gravity from `altitudeM` at `fallSpeedMS`,
 * then burns at full thrust straight against the motion with constant
 * deceleration F/m − g, and stops exactly at the ground. Using the mass of
 * now (not the lighter mass during the burn) makes it conservative. Null when
 * no lit engine has propellant to draw, or when the vessel is not descending.
 *
 * With T = F/m, waiting t then braking needs
 *   g T t² + 2 u T t + (u² − 2 (T − g) h) = 0.
 */
export function brakingStartFor(altitudeM: number, fallSpeedMS: number, thrustN: number, massKg: number, gravityMS2: number): BrakingStart | null {
  if (!(fallSpeedMS > 0) || !(thrustN > 0)) return null;
  const accelMS2 = thrustN / massKg;
  const brakeMS2 = accelMS2 - gravityMS2;
  if (brakeMS2 <= 0) return { inS: 0, altitudeM, late: true };
  const u = fallSpeedMS;
  const h = Math.max(0, altitudeM);
  const c = u * u - 2 * brakeMS2 * h;
  if (c >= 0) return { inS: 0, altitudeM: h, late: c > 0 };
  const a = gravityMS2 * accelMS2;
  const b = 2 * u * accelMS2;
  // The positive root; with no gravity the equation is linear.
  const inS = a > 1e-12 ? (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a) : -c / b;
  return { inS, altitudeM: h - u * inS - 0.5 * gravityMS2 * inS * inS, late: false };
}

/**
 * The latest braking start for the flown vessel: its lowest point's height,
 * its speed over the surface taken as a vertical fall, the full thrust of its
 * lit engines that have propellant to draw at the pressure around it, and
 * the body's surface gravity.
 */
export function brakingStart(
  vessel: VesselState,
  altitudeM: number,
  verticalSpeedMS: number,
  surfaceSpeedMS: number,
  massKg: number,
  timeS: number,
  sim: SimContext,
): BrakingStart | null {
  if (vessel.motion.kind === 'landed' || vessel.isDebris || verticalSpeedMS >= 0) return null;
  const body = getBody(sim.bodies, vessel.bodyId);
  if (body.isSpace) return null;
  const assembly = vesselAssembly(vessel, sim.catalog);
  const plan = feedPlan(assembly, vessel.propellant);
  const { r } = vesselKinematics(vessel, timeS, sim);
  const pressurePa = airAt(body, Math.hypot(r.x, r.y) - body.radiusM).pressurePa;
  const thrustN = plan.engines
    .filter((engine) => engine.pool !== null && engineLit(vessel, engine.part) && !engineSwitchedOff(vessel, engine.part))
    .reduce((sum, engine) => sum + partDirection(engine.part) * thrustAt(engine.part.def.engine!, pressurePa, engine.part.thrustLimit), 0);
  if (thrustN <= 0) return null;
  return brakingStartFor(altitudeM, surfaceSpeedMS, thrustN, massKg, body.mu / body.radiusM ** 2);
}

/**
 * The braking start assumes a vertical fall, so it is only given when the
 * fall is close to vertical: sideways speed at most this fraction of the
 * downward speed (within about 27° of straight down). On a shallower path a
 * retrograde burn spends much of its effort sideways, and the vertical model
 * would call a safe descent too late.
 */
export const NEAR_VERTICAL_SIDEWAYS_RATIO = 0.5;

/** True when the fall is close enough to vertical for the braking start to apply. */
export const fallIsNearlyVertical = (horizontalSpeedMS: number, verticalSpeedMS: number): boolean =>
  verticalSpeedMS < 0 && horizontalSpeedMS <= NEAR_VERTICAL_SIDEWAYS_RATIO * -verticalSpeedMS;

/** All three planning readouts for the HUD. */
export interface PlanningReadouts {
  /** Null while docked (Milestone 7b): the engineer's computation reads one design. */
  readonly deltaV: DeltaVLeft | null;
  readonly impact: ImpactTime | null;
  /** Null with no lit engine to brake with, when climbing, or when the fall is not close to vertical (`sideways`). */
  readonly braking: BrakingStart | null;
  /** Descending, but moving sideways too fast for the vertical-fall braking start. */
  readonly sideways: boolean;
}

/** The planning readouts for the flown vessel, given the figures `flightReadouts` already worked out. */
export function planningReadouts(
  vessel: VesselState,
  timeS: number,
  readouts: {
    readonly altitudeM: number;
    readonly verticalSpeedMS: number;
    readonly horizontalSpeedMS: number;
    readonly surfaceSpeedMS: number;
    readonly massKg: number;
  },
  sim: SimContext,
): PlanningReadouts {
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r } = vesselKinematics(vessel, timeS, sim);
  const pressurePa = airAt(body, Math.hypot(r.x, r.y) - body.radiusM).pressurePa;
  const sideways = readouts.verticalSpeedMS < 0 && !fallIsNearlyVertical(readouts.horizontalSpeedMS, readouts.verticalSpeedMS);
  return {
    deltaV: cachedDeltaVLeft(vessel, pressurePa, readouts.massKg, sim),
    impact: timeToImpact(vessel, timeS, sim),
    braking: sideways ? null : brakingStart(vessel, readouts.altitudeM, readouts.verticalSpeedMS, readouts.surfaceSpeedMS, readouts.massKg, timeS, sim),
    sideways,
  };
}

