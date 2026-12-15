import { G0_MS2, STANDARD_PRESSURE_PA } from '../constants';
import type { Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { limitedTorqueNm } from '../flight/attitude';
import { assemble, massParts, partAcrossDirection, partDirection, type Assembly, type PropellantState, type StackPart } from './assemble';
import { fullMassFlowKgS, ispAt, thrustAt } from './engine';
import { addEngineFlow, drainPools, feedPlan, fireableEngines } from './feed';
import { RELATIVISTIC_EXHAUST_SHARE, speedOfRapidity } from '../math/relativity';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { massProps } from './massProps';
import { splitAtDecouplers, withStages } from './staging';

/** A stage's performance at one ambient pressure. */
export interface StagePerformance {
  /** The stage's specific impulse: of its engine, or the thrust-weighted mix of several. */
  readonly ispS: number;
  readonly thrustN: number;
  readonly deltaVMS: number;
  /** Thrust-to-weight ratio when the stage lights. */
  readonly twrAtIgnition: number;
  /** Thrust-to-weight ratio as the stage runs dry. */
  readonly twrAtBurnout: number;
}

/** How hard the stage's thrust turns the vessel because it misses the centre of mass. */
export interface OffCentreThrust {
  /** The larger turning torque of the stage's thrust about the centre of mass, at ignition or burnout (N·m). */
  readonly torqueNm: number;
  /** How far the line of thrust passes from the centre of mass at that moment (m). */
  readonly offsetM: number;
  /** The torque steering and SAS can apply against it (N·m). */
  readonly controlTorqueNm: number;
  /** True when the thrust's torque exceeds the warning fraction of the control torque. */
  readonly warning: boolean;
}

export interface StageStats {
  /** 1 for the first stage that burns. */
  readonly stageNumber: number;
  /** The press of the stage key that starts it (the stored stage number). */
  readonly stage: number;
  /** The engines burning when it starts, the core's first. `engineId` is the first of them. */
  readonly engineId: string;
  readonly engineIds: readonly string[];
  /** Thrust limit of `engineId`, 0.01–1. */
  readonly thrustLimit: number;
  readonly startMassKg: number;
  readonly endMassKg: number;
  readonly propellantKg: number;
  /** Seconds of burn at full throttle (with the thrust limits applied). */
  readonly burnTimeS: number;
  readonly vacuum: StagePerformance;
  readonly seaLevel: StagePerformance;
  /** Across position of the stage's centre of thrust at ignition, from the core's axis (m). */
  readonly thrustAcrossM: number;
  /** Null unless `StatsOptions.control` is given. */
  readonly offCentre: OffCentreThrust | null;
}

export interface VesselStats {
  /** In firing order. */
  readonly stages: readonly StageStats[];
  readonly totalMassKg: number;
  readonly totalVacuumDeltaVMS: number;
  readonly totalSeaLevelDeltaVMS: number;
}

export interface StatsOptions {
  /** Gravity the thrust-to-weight ratios are measured against (m/s²). */
  readonly gravityMS2: number;
  /** Ambient pressure for the sea-level figures. Defaults to one standard atmosphere. */
  readonly seaLevelPressurePa?: number;
  /** Propellant on board. Defaults to full tanks. */
  readonly propellant?: PropellantState;
  /** For the off-centre thrust check: the turn-rate limits and the warning fraction from the tuning. */
  readonly control?: { readonly minRadS2: number; readonly maxRadS2: number; readonly warnFraction: number };
}

/** Δv from the rocket equation: Isp · g₀ · ln(m₀ / m_f). */
export const rocketEquation = (ispS: number, startMassKg: number, endMassKg: number): number =>
  ispS * G0_MS2 * Math.log(startMassKg / endMassKg);

/**
 * Burn time for a given Δv: t = m₀ (1 − e^(−Δv / (Isp g₀))) / ṁ. This is the
 * estimate the HUD shows for a maneuver node.
 */
export const burnTimeFor = (deltaVMS: number, startMassKg: number, ispS: number, massFlowKgS: number): number =>
  (startMassKg * (1 - Math.exp(-deltaVMS / (ispS * G0_MS2)))) / massFlowKgS;

/** The engines burning together, at full throttle: their thrust, flow and combined Isp at a pressure. */
export function enginesTogether(engines: readonly StackPart[], pressurePa: number): { thrustN: number; flowKgS: number; ispS: number; alongN: number } {
  let thrustN = 0;
  let alongN = 0;
  let flowKgS = 0;
  for (const engine of engines) {
    thrustN += thrustAt(engine.def.engine!, pressurePa, engine.thrustLimit);
    // The part of it along the nose: all of it for an engine standing upright, none for one lying on its side.
    alongN += partDirection(engine) * thrustAt(engine.def.engine!, pressurePa, engine.thrustLimit);
    flowKgS += fullMassFlowKgS(engine.def.engine!) * engine.thrustLimit;
  }
  // Engines of one Isp give exactly that Isp; a mix gives the thrust-weighted one, ΣF / (g₀ Σṁ).
  const isps = engines.map((engine) => ispAt(engine.def.engine!, pressurePa));
  const ispS = isps.length > 0 && isps.every((isp) => isp === isps[0]) ? isps[0]! : thrustN / (G0_MS2 * flowKgS);
  return { thrustN, flowKgS, ispS, alongN };
}

const stagedCache = new WeakMap<Catalog, WeakMap<Blueprint, Blueprint>>();

/** A design with its stage numbers (its own, or the automatic ones), cached per blueprint object. */
export function staged(blueprint: Blueprint, catalog: Catalog): Blueprint {
  let perCatalog = stagedCache.get(catalog);
  if (!perCatalog) {
    perCatalog = new WeakMap();
    stagedCache.set(catalog, perCatalog);
  }
  let result = perCatalog.get(blueprint);
  if (!result) {
    result = withStages(blueprint, catalog);
    perCatalog.set(blueprint, result);
  }
  return result;
}

/** Total mass with the given propellant, summed over the parts in assembly order. */
const massOf = (assembly: Assembly, propellant: PropellantState): number =>
  massParts(assembly).reduce((sum, part) => sum + part.dryMassKg + (propellant[part.instanceId] ?? 0), 0);

/** The ids of a part and everything attached beyond it. */
function beyond(blueprint: Blueprint, rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const part of blueprint.parts) {
      if (!ids.has(part.id) && part.attachedTo && ids.has(part.attachedTo.instanceId)) {
        ids.add(part.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** Turning torque of `engines`' vacuum thrust about a centre of mass `comAcrossM` from the axis (N·m, positive counter-clockwise). */
const thrustTorqueNm = (engines: readonly StackPart[], comAcrossM: number, comM: number): number =>
  engines.reduce((sum, engine) => {
    const thrustN = thrustAt(engine.def.engine!, 0, engine.thrustLimit);
    const across = partAcrossDirection(engine);
    // An engine lying on its side also turns the vessel by its height above the centre of mass.
    return across === 0 ? sum - (engine.acrossM - comAcrossM) * partDirection(engine) * thrustN : sum + (engine.centreM - comM) * across * thrustN - (engine.acrossM - comAcrossM) * partDirection(engine) * thrustN;
  }, 0);

/**
 * Δv, thrust-to-weight and burn time for every stage, flying the stage key's
 * sequence the way the sim does: each press drops its decouplers and lights
 * its engines; the lit engines burn their feed pools in segments, re-planned
 * whenever a pool runs dry (see `feed.ts`), and each segment adds the rocket
 * equation at the burning engines' combined Isp. The next press comes when
 * every burning engine that press would drop has run dry, or, if it drops none
 * of them, when all have. A stage that lights nothing and burns nothing makes
 * no row. `blueprint` must have its stage numbers (see `staged`).
 */
export function vesselStats(blueprint: Blueprint, catalog: Catalog, options: StatsOptions): VesselStats {
  const seaLevelPressurePa = options.seaLevelPressurePa ?? STANDARD_PRESSURE_PA;
  let current = blueprint;
  let assembly = assemble(current, catalog);
  const propellant: Record<string, number> = {};
  for (const part of assembly.allParts) {
    if (part.propellantCapacityKg > 0) propellant[part.instanceId] = options.propellant ? (options.propellant[part.instanceId] ?? 0) : part.propellantCapacityKg;
  }
  const totalMassKg = massOf(assembly, propellant);
  const presses = [...new Set(blueprint.parts.flatMap((part) => (part.stage === undefined ? [] : [part.stage])))].sort((a, b) => a - b);
  const stages: StageStats[] = [];

  presses.forEach((press, index) => {
    const firing = current.parts.filter((part) => part.stage === press);
    // A decoupler that is the root has nothing above it to keep (a half-built rocket): it separates nothing.
    const decouplers = firing.filter((part) => part.attachedTo !== null && (catalog.parts[part.partId]?.decoupler || catalog.parts[part.partId]?.radialDecoupler));
    if (decouplers.length > 0) {
      current = splitAtDecouplers(current, decouplers.map((part) => part.id)).kept;
      assembly = assemble(current, catalog);
    }
    // A fairing of this press is jettisoned (Milestone 10): its mass is not carried by the stages after it.
    const fairings = firing.filter((part) => catalog.parts[part.partId]?.fairing).map((part) => part.id);
    if (fairings.length > 0) {
      current = { ...current, parts: current.parts.filter((part) => !fairings.includes(part.id)) };
      assembly = assemble(current, catalog);
    }
    const lit = fireableEngines(assembly)
      .map(({ part }) => part)
      .filter((part) => part.stage !== null && part.stage <= press);
    const lights = lit.some((part) => part.stage === press);
    const burningNow = () => {
      const plan = feedPlan(assembly, propellant);
      return { plan, engines: lit.filter((part) => plan.engines.find((engine) => engine.part === part)!.pool !== null) };
    };
    const start = burningNow();
    if (!lights && start.engines.length === 0) return;

    // When the next press comes: once the burning engines it would drop are dry, or all of them if it drops none.
    const nextPress = presses[index + 1];
    const dropped = new Set<string>();
    if (nextPress !== undefined) {
      for (const part of current.parts) {
        const def = catalog.parts[part.partId];
        if (part.stage === nextPress && (def?.decoupler || def?.radialDecoupler)) for (const id of beyond(current, part.id)) dropped.add(id);
      }
    }
    const watched = start.engines.filter((part) => dropped.has(part.instanceId));
    const waitFor = watched.length > 0 ? watched : start.engines;

    const igniting = start.engines.length > 0 ? start.engines : lit.filter((part) => part.stage === press);
    const startMassKg = massOf(assembly, propellant);
    const startProps = massProps(assembly, propellant);
    let massKg = startMassKg;
    let vacuumDeltaVMS = 0;
    let seaLevelDeltaVMS = 0;
    let burnTimeS = 0;
    let burnedKg = 0;
    let last = igniting;
    // Milestone A: an exhaust of at least 1% of light speed. The stage then shows its speed from rest, c·tanh(Δv/c), since the
    // sum of the segments' rocket equations is its change in rapidity times c, and would pass c.
    let nearLight = false;

    for (let segment = 0; segment < 64; segment += 1) {
      const { plan, engines } = segment === 0 ? start : burningNow();
      if (engines.length === 0 || !waitFor.some((part) => engines.includes(part))) break;
      last = engines;
      const flows = plan.pools.map(() => 0);
      for (const part of engines) addEngineFlow(flows, plan.engines.find((engine) => engine.part === part)!, fullMassFlowKgS(part.def.engine!) * part.thrustLimit);
      let durationS = Infinity;
      plan.pools.forEach((pool, poolIndex) => {
        if (flows[poolIndex]! > 0) durationS = Math.min(durationS, pool.amountKg / flows[poolIndex]!);
      });
      // Pools that run dry now give up exactly what they held; the rest what flowed in the time.
      let segmentKg = 0;
      const remaining = plan.pools.map((pool, poolIndex) => {
        const flow = flows[poolIndex]!;
        if (flow > 0 && pool.amountKg / flow === durationS) {
          segmentKg += pool.amountKg;
          return 0;
        }
        segmentKg += flow * durationS;
        return pool.amountKg - flow * durationS;
      });
      Object.assign(propellant, drainPools(propellant, plan.pools, remaining));
      const endKg = massKg - segmentKg;
      const vacuumIspS = enginesTogether(engines, 0).ispS;
      vacuumDeltaVMS += rocketEquation(vacuumIspS, massKg, endKg);
      seaLevelDeltaVMS += rocketEquation(enginesTogether(engines, seaLevelPressurePa).ispS, massKg, endKg);
      if (vacuumIspS * G0_MS2 >= RELATIVISTIC_EXHAUST_SHARE * SPEED_OF_LIGHT_MS) nearLight = true;
      burnTimeS += durationS;
      burnedKg += segmentKg;
      massKg = endKg;
    }

    if (nearLight) {
      vacuumDeltaVMS = speedOfRapidity(vacuumDeltaVMS / SPEED_OF_LIGHT_MS);
      seaLevelDeltaVMS = speedOfRapidity(seaLevelDeltaVMS / SPEED_OF_LIGHT_MS);
    }

    const endProps = massProps(assembly, propellant);
    const performanceAt = (pressurePa: number, deltaVMS: number): StagePerformance => {
      const atStart = enginesTogether(igniting, pressurePa);
      const atEnd = enginesTogether(last, pressurePa);
      return {
        ispS: atStart.ispS,
        thrustN: atStart.thrustN,
        deltaVMS,
        twrAtIgnition: atStart.alongN / (startMassKg * options.gravityMS2),
        twrAtBurnout: atEnd.alongN / (massKg * options.gravityMS2),
      };
    };

    const vacuumThrustN = enginesTogether(igniting, 0).thrustN;
    let offCentre: OffCentreThrust | null = null;
    if (options.control) {
      const atStart = thrustTorqueNm(igniting, startProps.comAcrossM, startProps.comM);
      const atEnd = thrustTorqueNm(igniting, endProps.comAcrossM, endProps.comM);
      const torqueNm = Math.abs(atEnd) > Math.abs(atStart) ? atEnd : atStart;
      const wheelTorqueNm = assembly.allParts.reduce((sum, part) => sum + (part.def.command?.torqueNm ?? 0), 0);
      // The gimbals of the engines this press lights add turning torque while they burn (as the flight sim counts it, in vacuum).
      const gimbalNm = igniting.reduce(
        (sum, engine) => (engine.def.engine?.gimbalDeg && partAcrossDirection(engine) === 0 ? sum + thrustAt(engine.def.engine, 0, engine.thrustLimit) * Math.abs(startProps.comM - engine.bottomM) * Math.sin((engine.def.engine.gimbalDeg * Math.PI) / 180) : sum),
        0,
      );
      const rawTorqueNm = wheelTorqueNm + gimbalNm;
      const controlTorqueNm = limitedTorqueNm(rawTorqueNm, startProps.inertiaKgM2, options.control.minRadS2, options.control.maxRadS2);
      offCentre = {
        torqueNm,
        offsetM: vacuumThrustN > 0 ? Math.abs(torqueNm) / vacuumThrustN : 0,
        controlTorqueNm,
        warning: Math.abs(torqueNm) > options.control.warnFraction * controlTorqueNm,
      };
    }

    stages.push({
      stageNumber: stages.length + 1,
      stage: press,
      engineId: igniting[0]!.instanceId,
      engineIds: igniting.map((part) => part.instanceId),
      thrustLimit: igniting[0]!.thrustLimit,
      startMassKg,
      endMassKg: massKg,
      propellantKg: burnedKg,
      burnTimeS,
      vacuum: performanceAt(0, vacuumDeltaVMS),
      seaLevel: performanceAt(seaLevelPressurePa, seaLevelDeltaVMS),
      thrustAcrossM:
        vacuumThrustN > 0
          ? igniting.reduce((sum, part) => sum + part.acrossM * thrustAt(part.def.engine!, 0, part.thrustLimit), 0) / vacuumThrustN
          : 0,
      offCentre,
    });
  });

  return {
    stages,
    totalMassKg,
    totalVacuumDeltaVMS: stages.reduce((sum, stage) => sum + stage.vacuum.deltaVMS, 0),
    totalSeaLevelDeltaVMS: stages.reduce((sum, stage) => sum + stage.seaLevel.deltaVMS, 0),
  };
}
