import { G0_MS2, STANDARD_PRESSURE_PA } from '../constants';
import type { Assembly, PropellantState, StackPart } from './assemble';
import { fullMassFlowKgS, ispAt, thrustAt } from './engine';
import { activeEngine, feedingTanks } from './staging';

/** A stage's performance at one ambient pressure. */
export interface StagePerformance {
  readonly ispS: number;
  readonly thrustN: number;
  readonly deltaVMS: number;
  /** Thrust-to-weight ratio when the stage lights. */
  readonly twrAtIgnition: number;
  /** Thrust-to-weight ratio as the stage runs dry. */
  readonly twrAtBurnout: number;
}

export interface StageStats {
  /** 1 for the stage that fires first. */
  readonly stageNumber: number;
  readonly engineId: string;
  /** Thrust limit applied to this stage's engine, 0.01–1. */
  readonly thrustLimit: number;
  readonly startMassKg: number;
  readonly endMassKg: number;
  readonly propellantKg: number;
  /** Seconds of burn at full throttle (with the thrust limit applied). */
  readonly burnTimeS: number;
  readonly vacuum: StagePerformance;
  readonly seaLevel: StagePerformance;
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

/**
 * Δv, thrust-to-weight and burn time for every stage, flying the stack the
 * way the staging rules will: the lowest engine burns the tanks above it up
 * to the next decoupler, then that decoupler and everything below it drop.
 */
export function vesselStats(assembly: Assembly, options: StatsOptions): VesselStats {
  const seaLevelPressurePa = options.seaLevelPressurePa ?? STANDARD_PRESSURE_PA;

  // Propellant left in each tank as the stages are flown.
  const remaining = new Map<string, number>();
  for (const part of assembly.core) {
    if (part.propellantCapacityKg === 0) continue;
    const held = options.propellant ? (options.propellant[part.instanceId] ?? 0) : part.propellantCapacityKg;
    remaining.set(part.instanceId, held);
  }
  const massOf = (parts: readonly StackPart[]): number =>
    parts.reduce((sum, part) => sum + part.dryMassKg + (remaining.get(part.instanceId) ?? 0), 0);

  const totalMassKg = massOf(assembly.core);
  const stages: StageStats[] = [];
  let parts = assembly.core;

  for (;;) {
    const stack: Assembly = { ...assembly, core: parts };
    const engine = activeEngine(stack);
    if (engine?.def.engine) {
      const def = engine.def.engine;
      const tanks = feedingTanks(stack);
      const startMassKg = massOf(parts);
      const propellantKg = tanks.reduce((sum, tank) => sum + (remaining.get(tank.instanceId) ?? 0), 0);
      const endMassKg = startMassKg - propellantKg;
      const massFlowKgS = fullMassFlowKgS(def) * engine.thrustLimit;

      const performanceAt = (pressurePa: number): StagePerformance => {
        const ispS = ispAt(def, pressurePa);
        const thrustN = thrustAt(def, pressurePa, engine.thrustLimit);
        return {
          ispS,
          thrustN,
          deltaVMS: rocketEquation(ispS, startMassKg, endMassKg),
          twrAtIgnition: thrustN / (startMassKg * options.gravityMS2),
          twrAtBurnout: thrustN / (endMassKg * options.gravityMS2),
        };
      };

      stages.push({
        stageNumber: stages.length + 1,
        engineId: engine.instanceId,
        thrustLimit: engine.thrustLimit,
        startMassKg,
        endMassKg,
        propellantKg,
        burnTimeS: propellantKg / massFlowKgS,
        vacuum: performanceAt(0),
        seaLevel: performanceAt(seaLevelPressurePa),
      });
      for (const tank of tanks) remaining.set(tank.instanceId, 0);
    }

    // Drop the lowest decoupler and everything below it.
    let decouplerIndex = -1;
    for (let index = parts.length - 1; index >= 0; index -= 1) {
      if (parts[index]!.def.decoupler) {
        decouplerIndex = index;
        break;
      }
    }
    if (decouplerIndex <= 0) break;
    parts = parts.slice(0, decouplerIndex);
  }

  return {
    stages,
    totalMassKg,
    totalVacuumDeltaVMS: stages.reduce((sum, stage) => sum + stage.vacuum.deltaVMS, 0),
    totalSeaLevelDeltaVMS: stages.reduce((sum, stage) => sum + stage.seaLevel.deltaVMS, 0),
  };
}
