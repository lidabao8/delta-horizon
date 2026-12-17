import { SPEED_OF_LIGHT_MS } from '../math/units';
import { shipTimeS } from './shipClock';
import { airAt, airFlow } from '../bodies/atmosphere';
import { cooledTo, fullAblatorKg, heatFluxWm2, maxTempK } from '../flight/heat';
import { bodyRotationAt, rotatingFrameVelocity } from '../bodies/rotation';
import { terrainHeightM } from '../bodies/terrain';
import { getBody } from '../bodies/system';
import { lowestCornerAltitude } from '../flight/contact';
import { fullParachuteAreaM2, parachuteOpenFraction, type ParachuteState, type ParachuteWait } from '../flight/parachute';
import type { SasMode, VelocityReference } from '../flight/sas';
import { angleDelta } from '../math/angles';
import { elementsFromState, timeToApoapsis, timeToPeriapsis } from '../orbit/elements';
import { contactShape, hasLegs, massProps } from '../vessel/massProps';
import { legsMoving, legsOut } from './legs';
import { armedParachuteWait, engineLit, engineStatus, netThrustN, partOwner } from './advanceVessel';
import { fireableEngines } from '../vessel/feed';
import { drogueAreaM2 } from '../flight/parachute';
import { fuelOf, massParts, type Assembly, type StackPart } from '../vessel/assemble';
import { nextStageToFire, stageContents, type StageContents } from '../vessel/staging';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import { nodeInfo, type NodeInfo } from './maneuverInfo';
import type { VesselState } from './state';
import { controlOffsetRad, vesselAssembly } from '../vessel/merged';
import { nextStageOwner, ownedBy } from './mergedStaging';
import { collectionKgS } from './fuelUpkeep';

/** Below this speed a velocity has no useful direction, so no marker is shown for it. */
const MIN_MARKER_SPEED_MS = 0.5;

/**
 * Everything the flight HUD shows, computed from the sim state so the
 * readouts always agree with what the sim is doing.
 */
export interface FlightReadouts {
  readonly bodyId: string;
  readonly bodyName: string;
  readonly landed: boolean;
  /** Height of the vessel's lowest point above the ground below it (the terrain). Zero when it stands on the ground. */
  readonly altitudeM: number;
  /** Milestone LF: the same point's height above the body's radius ("sea level"), for science, milestones and records. */
  readonly seaLevelAltitudeM: number;
  /** Speeds relative to the rotating surface. Vertical is positive upwards. */
  readonly verticalSpeedMS: number;
  readonly horizontalSpeedMS: number;
  readonly surfaceSpeedMS: number;
  /** Speed relative to the body's centre, in non-rotating axes. */
  readonly orbitalSpeedMS: number;
  /** Direction of local vertical (straight up), counter-clockwise from +x. */
  readonly verticalRad: number;
  /** Nose direction measured from local vertical, in (−π, π]. Positive is counter-clockwise. */
  readonly noseFromVerticalRad: number;
  /** Direction of travel over the surface measured from local vertical, or null when nearly at rest. */
  readonly surfaceProgradeFromVerticalRad: number | null;
  /** Direction of orbital velocity measured from local vertical, or null when nearly at rest. */
  readonly orbitalProgradeFromVerticalRad: number | null;
  readonly throttle: number;
  readonly thrusting: boolean;
  readonly thrustN: number;
  /** The part of `thrustN` from fusion engines (Milestone F), for the fusion hum. */
  readonly fusionThrustN: number;
  /** What the atmospheric scoops take in now (kg/s) while in air (Milestone F), for the scoop rumble; 0 otherwise. */
  readonly scoopIntakeKgS: number;
  readonly massKg: number;
  /** Where the landing legs are, or null for a vessel without legs. */
  readonly legs: 'out' | 'moving' | 'stowed' | null;
  /** What the next press of the stage key fires, or null when nothing is left to stage. */
  readonly nextStage: StageContents | null;
  /**
   * Propellant the current stage's engines can draw on, and how much those
   * tanks hold when full: every tank a lit engine reaches (before anything is
   * lit, the next press's engines). For a stack it is the tanks the one
   * engine at the bottom reaches, as it always was.
   */
  readonly stagePropellantKg: number;
  readonly stagePropellantCapacityKg: number;
  /** The share of the two above that is solid motors' own fuel (2026-12-04), so the HUD can show it apart. */
  readonly stageSolidKg: number;
  readonly stageSolidCapacityKg: number;
  /** Landing legs stowed (or stowing) while descending towards the ground below the tuned warning height. */
  readonly legsWarning: boolean;
  readonly sasMode: SasMode;
  /** Which velocity the speed and the prograde marker refer to. */
  readonly velocityReference: VelocityReference;
  /** Speed in that reference, and its direction measured from local vertical (null when nearly at rest). */
  readonly referenceSpeedMS: number;
  readonly progradeFromVerticalRad: number | null;
  readonly parachute: ParachuteState['status'];
  /** Whether the vessel carries a parachute at all. */
  readonly hasParachute: boolean;
  /** A drogue chute has opened (Milestone 10). */
  readonly drogueOut: boolean;
  /** Why an armed parachute has not opened yet (null when it is not armed, or opens now). */
  readonly parachuteWait: ParachuteWait | null;
  /** The height an armed parachute opens below. */
  readonly parachuteOpenBelowM: number;
  /** How far open the parachute is, 0–1. */
  readonly parachuteOpenFraction: number;
  /**
   * The orbit's highest and lowest points as altitudes above the surface, and
   * the time until each. All null while landed. Apoapsis is null on an escape
   * path; a time is null when that point will not be reached again.
   */
  readonly apoapsisAltitudeM: number | null;
  readonly periapsisAltitudeM: number | null;
  readonly timeToApoapsisS: number | null;
  readonly timeToPeriapsisS: number | null;
  /** The planned burn, or null. Its direction is measured from local vertical like the other markers. */
  readonly node: (NodeInfo & { readonly directionFromVerticalRad: number }) | null;
  /** Seconds since first lift-off, or null before it. */
  readonly missionTimeS: number | null;
  readonly airDensityKgM3: number;
  /** ½ρv² against the moving air (Pa). */
  readonly dynamicPressurePa: number;
  /** Speed through the air over the speed of sound, or null where there is no air or no temperature. */
  readonly machNumber: number | null;
  /** The hottest part's temperature over its limit (0 when cold; 1 and the part is lost), and that part's name. */
  readonly heatFraction: number;
  readonly hottestPartName: string | null;
  /** Whether the air around the vessel is glowing as plasma, which blacks out radio (Milestone 10). */
  readonly plasmaBlackout: boolean;
  /** The least ablator left in any heat shield that has begun to wear, 0–1, or null when there is none or it is untouched. */
  readonly shieldLeft: number | null;
}

/**
 * The current stage's tanks: every tank reached by the lit engines that can
 * fire; if none is lit, by the engines the next press lights; failing that,
 * by every engine that can fire. Tanks are listed once, in the order the
 * engines reach them, so a single engine gives exactly its own reach.
 */
function stageTanks(vessel: VesselState, assembly: Assembly): StackPart[] {
  const fireable = fireableEngines(assembly);
  const lit = fireable.filter((engine) => engineLit(vessel, engine.part));
  // Docked (Milestone 7b): the engines of whichever owner's stage the next press fires.
  const owner = vessel.docked.length > 0 ? nextStageOwner(vessel) : null;
  const next = vessel.docked.length > 0 ? (owner?.stage ?? null) : nextStageToFire(vessel.blueprint, vessel.nextStage);
  const firesNext = (part: StackPart) =>
    owner ? ownedBy(part.instanceId, owner.prefix) && partOwner(vessel, part.instanceId) !== null && part.stage === next : part.stage === next;
  const lighting = lit.length > 0 ? lit : fireable.filter((engine) => next !== null && firesNext(engine.part));
  const engines = lighting.length > 0 ? lighting : fireable;
  const seen = new Set<string>();
  const tanks: StackPart[] = [];
  for (const engine of engines) {
    for (const tank of engine.reach) {
      if (seen.has(tank.instanceId)) continue;
      seen.add(tank.instanceId);
      tanks.push(tank);
    }
  }
  return tanks;
}

export function flightReadouts(vessel: VesselState, timeS: number, sim: SimContext, heatMultiplier = 1): FlightReadouts {
  const body = getBody(sim.bodies, vessel.bodyId);
  const assembly = vesselAssembly(vessel, sim.catalog);
  const props = massProps(assembly, vessel.propellant);
  const status = engineStatus(vessel, assembly);
  // Docked (Milestone 7b): the stage of whichever owner the next press fires.
  const owner = vessel.docked.length > 0 ? nextStageOwner(vessel) : null;
  const nextStage = vessel.isDebris ? null : vessel.docked.length > 0 ? (owner?.stage ?? null) : nextStageToFire(vessel.blueprint, vessel.nextStage);
  const tuning = sim.catalog.tuning;
  const withLegs = hasLegs(assembly);
  const legsAreOut = withLegs && legsOut(vessel.legs, timeS, tuning);
  const { r, v, angleRad } = vesselKinematics(vessel, timeS, sim);

  const radiusM = Math.hypot(r.x, r.y);
  const upX = r.x / radiusM;
  const upY = r.y / radiusM;
  const verticalRad = Math.atan2(r.y, r.x);

  const ground = rotatingFrameVelocity(body, r);
  // Milestone T: near a compact body the state velocity is proper velocity (`docs/milestone-t.md` 1.4); the speeds shown are real
  // speeds, v/√(1 + v²/c²), always below c. Everywhere else the factor is exactly 1 and nothing is multiplied.
  const shown = body.compact && tuning.relativity ? 1 / Math.sqrt(1 + (v.x * v.x + v.y * v.y) / SPEED_OF_LIGHT_MS ** 2) : 1;
  const relX = shown === 1 ? v.x - ground.x : (v.x - ground.x) * shown;
  const relY = shown === 1 ? v.y - ground.y : (v.y - ground.y) * shown;
  const surfaceSpeedMS = Math.hypot(relX, relY);
  const orbitalSpeedMS = shown === 1 ? Math.hypot(v.x, v.y) : Math.hypot(v.x, v.y) * shown;

  const landed = vessel.motion.kind === 'landed';
  // Milestone N: no conic in the space between the stars (no gravity), so no apoapsis or periapsis there.
  const elements = landed || body.mu === 0 ? null : elementsFromState({ r, v }, body.mu);
  const closed = elements !== null && Number.isFinite(elements.apoapsisRadiusM);
  const burn = landed ? null : nodeInfo(vessel, timeS, sim);
  const air = airAt(body, radiusM - body.radiusM);
  const tanks = stageTanks(vessel, assembly);
  const shape = contactShape(assembly, props, legsAreOut);
  // Milestone LF: two altitudes. Above the ground below (the terrain): for safety, the odometer, chutes and legs. Above
  // the body's radius ("sea level"): for science bands, milestones and records, which must not shift with hills.
  const altitudeM = landed ? 0 : Math.max(0, lowestCornerAltitude(body, r, angleRad, shape, bodyRotationAt(body, timeS)));
  const seaLevelAltitudeM = landed
    ? terrainHeightM(body, vessel.motion.kind === 'landed' ? vessel.motion.longitudeRad : 0)
    : Math.max(0, lowestCornerAltitude(body, r, angleRad, shape));
  const verticalSpeedMS = relX * upX + relY * upY;

  return {
    bodyId: body.id,
    bodyName: body.name,
    landed,
    altitudeM,
    seaLevelAltitudeM,
    verticalSpeedMS,
    horizontalSpeedMS: Math.abs(relX * -upY + relY * upX),
    surfaceSpeedMS,
    orbitalSpeedMS,
    verticalRad,
    // The nose of the capsule the vessel is controlled from (Milestone 7b).
    noseFromVerticalRad: angleDelta(verticalRad, vessel.controlPartId === null ? angleRad : angleRad + controlOffsetRad(vessel, assembly)),
    surfaceProgradeFromVerticalRad:
      surfaceSpeedMS > MIN_MARKER_SPEED_MS ? angleDelta(verticalRad, Math.atan2(relY, relX)) : null,
    orbitalProgradeFromVerticalRad:
      orbitalSpeedMS > MIN_MARKER_SPEED_MS ? angleDelta(verticalRad, Math.atan2(v.y, v.x)) : null,
    throttle: vessel.throttle,
    thrusting: status.burning,
    thrustN: status.burning ? netThrustN(status.burningEngines, air.pressurePa) : 0,
    fusionThrustN: status.burning && status.burningEngines.some((burning) => burning.engine.part.def.engine?.fusion) ? netThrustN(status.burningEngines.filter((burning) => burning.engine.part.def.engine?.fusion), air.pressurePa) : 0,
    scoopIntakeKgS: air.densityKgM3 > 0 && assembly.allParts.some((part) => part.def.scoop) ? (collectionKgS(vessel, assembly, timeS, sim)?.kgS ?? 0) : 0,
    nextStage: nextStage === null ? null : stageContents(owner ? owner.holder.blueprint : vessel.blueprint, sim.catalog, nextStage),
    legs: !withLegs ? null : legsMoving(vessel.legs, timeS, tuning) ? 'moving' : legsAreOut ? 'out' : 'stowed',
    massKg: props.massKg,
    stagePropellantKg: tanks.reduce((sum, tank) => sum + (vessel.propellant[tank.instanceId] ?? 0), 0),
    stagePropellantCapacityKg: tanks.reduce((sum, tank) => sum + tank.propellantCapacityKg, 0),
    stageSolidKg: tanks.reduce((sum, tank) => sum + (fuelOf(tank) === 'solid' ? (vessel.propellant[tank.instanceId] ?? 0) : 0), 0),
    stageSolidCapacityKg: tanks.reduce((sum, tank) => sum + (fuelOf(tank) === 'solid' ? tank.propellantCapacityKg : 0), 0),
    legsWarning: withLegs && !landed && !vessel.legs.deployed && verticalSpeedMS < 0 && altitudeM < tuning.legs.warnBelowM,
    sasMode: vessel.sasMode,
    velocityReference: vessel.velocityReference,
    referenceSpeedMS: vessel.velocityReference === 'orbit' ? orbitalSpeedMS : surfaceSpeedMS,
    progradeFromVerticalRad:
      vessel.velocityReference === 'orbit'
        ? orbitalSpeedMS > MIN_MARKER_SPEED_MS
          ? angleDelta(verticalRad, Math.atan2(v.y, v.x))
          : null
        : surfaceSpeedMS > MIN_MARKER_SPEED_MS
          ? angleDelta(verticalRad, Math.atan2(relY, relX))
          : null,
    parachute: vessel.parachute.status,
    hasParachute: fullParachuteAreaM2(assembly) > 0 || drogueAreaM2(assembly) > 0,
    drogueOut: vessel.parachute.status !== 'stowed' && vessel.parachute.status !== 'destroyed' && vessel.parachute.drogueAtS !== undefined,
    parachuteOpenBelowM: sim.catalog.tuning.parachuteOpenBelowM,
    parachuteWait:
      vessel.parachute.status === 'armed' && !landed ? armedParachuteWait(vessel, r, v, assembly, props, legsAreOut, sim, timeS) : null,
    parachuteOpenFraction: parachuteOpenFraction(vessel.parachute, timeS, sim.catalog.tuning.parachuteOpeningTimeS),
    apoapsisAltitudeM: elements && closed ? elements.apoapsisRadiusM - body.radiusM : null,
    periapsisAltitudeM: elements ? elements.periapsisRadiusM - body.radiusM : null,
    timeToApoapsisS: elements ? timeToApoapsis(elements) : null,
    timeToPeriapsisS: elements ? timeToPeriapsis(elements) : null,
    node: burn ? { ...burn, directionFromVerticalRad: angleDelta(verticalRad, Math.atan2(burn.deltaV.y, burn.deltaV.x)) } : null,
    // Milestone R: in the ship's own time (the same as home time for every vessel whose clock never fell behind).
    missionTimeS: vessel.launchedAtS === null ? null : shipTimeS(vessel, timeS) - vessel.launchedAtS,
    airDensityKgM3: air.densityKgM3,
    dynamicPressurePa: 0.5 * air.densityKgM3 * surfaceSpeedMS * surfaceSpeedMS,
    machNumber: airFlow(body, radiusM - body.radiusM, surfaceSpeedMS).machNumber,
    ...heatReadout(vessel, assembly, sim, timeS),
    shieldLeft: shieldLeftOf(vessel, assembly),
    plasmaBlackout:
      sim.catalog.tuning.heat?.blackoutFluxWm2 !== undefined &&
      air.densityKgM3 > 0 &&
      heatMultiplier * (body.atmosphere?.heatFactor ?? 1) * heatFluxWm2(sim.catalog.tuning.heat, air.densityKgM3, surfaceSpeedMS) >= sim.catalog.tuning.heat.blackoutFluxWm2,
  };
}

/** The hottest part of a vessel against its own limit (Milestone 10), for the HUD. */
function heatReadout(vessel: VesselState, assembly: Assembly, sim: SimContext, timeS: number): { heatFraction: number; hottestPartName: string | null } {
  const heat = sim.catalog.tuning.heat;
  if (!heat || !vessel.heat) return { heatFraction: 0, hottestPartName: null };
  const temps = cooledTo(vessel.heat, timeS, heat);
  let heatFraction = 0;
  let hottestPartName: string | null = null;
  for (const part of massParts(assembly)) {
    const kelvin = temps[part.instanceId];
    if (kelvin === undefined) continue;
    const fraction = (kelvin - heat.equilibriumK) / (maxTempK(part, heat) - heat.equilibriumK);
    if (fraction > heatFraction) {
      heatFraction = fraction;
      hottestPartName = part.def.name;
    }
  }
  return { heatFraction, hottestPartName };
}

/**
 * Each part's heat against its own limit (2026-12-01), 0 at the resting temperature and 1 at the point it is lost, for the heat
 * bars. Only parts with a temperature of their own are listed; empty when nothing is warm.
 */
export function partHeatFractions(vessel: VesselState, assembly: Assembly, timeS: number, sim: SimContext): Record<string, number> {
  const heat = sim.catalog.tuning.heat;
  const out: Record<string, number> = {};
  if (!heat || !vessel.heat) return out;
  const temps = cooledTo(vessel.heat, timeS, heat);
  for (const part of massParts(assembly)) {
    const kelvin = temps[part.instanceId];
    if (kelvin === undefined) continue;
    out[part.instanceId] = Math.max(0, (kelvin - heat.equilibriumK) / (maxTempK(part, heat) - heat.equilibriumK));
  }
  return out;
}

/**
 * How the vessel looks after the air (Milestone 10), from the real temperatures: `glow` is the hottest part against its
 * limit (0 cold, 1 about to be lost), `scorch` is the most any heat shield's ablator has worn away (0 fresh, 1 gone).
 */
export function heatLook(vessel: VesselState, assembly: Assembly, timeS: number, sim: SimContext): { glow: number; scorch: number } {
  const heat = sim.catalog.tuning.heat;
  if (!heat || !vessel.heat) return { glow: 0, scorch: 0 };
  let scorch = 0;
  for (const part of assembly.allParts) {
    const left = vessel.heat.ablatorKg[part.instanceId];
    const full = fullAblatorKg(part);
    if (left !== undefined && full > 0) scorch = Math.max(scorch, 1 - left / full);
  }
  // A part has to get well hot before the hull shows it: a long engine burn warms a part without making the rocket glow.
  return { glow: Math.min(1, Math.max(0, (heatReadout(vessel, assembly, sim, timeS).heatFraction - 0.4) / 0.6)), scorch };
}

/** The least ablator left in any worn heat shield (0–1), or null when none has begun to wear. */
function shieldLeftOf(vessel: VesselState, assembly: Assembly): number | null {
  if (!vessel.heat) return null;
  let least: number | null = null;
  for (const part of assembly.allParts) {
    const left = vessel.heat.ablatorKg[part.instanceId];
    const full = fullAblatorKg(part);
    if (left !== undefined && full > 0) least = Math.min(least ?? 1, left / full);
  }
  return least;
}
