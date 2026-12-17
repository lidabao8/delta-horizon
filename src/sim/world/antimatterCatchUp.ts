import { vesselAssembly } from '../vessel/merged';
import { isTrap, type Assembly } from '../vessel/assemble';
import { advanceCharge, chargeOf } from './charge';
import { powerSummary } from '../power/summary';
import { allTrapsFail, annihilate, carriesTraps, trapDrawW, type TrapFailure } from './annihilation';
import { advanceMachines, carriesMachines, machineRates } from './antimatterUpkeep';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { spanClockRate } from './shipClock';
import type { VesselState, WorldState } from './state';

/**
 * Antimatter across warp (Milestone A, step A5). Over a rails or deep-warp tick a vessel with traps or machines is followed in
 * pieces of constant rates: a piece ends where a plant's fuel runs out, an antimatter reactor's antimatter runs out, the traps fill
 * or the end of the tick comes. In each piece the machines run (`advanceMachines`) and the batteries take the bus output less
 * the traps' draw (`advanceCharge`, sunlight averaged as for any vessel). When the batteries run empty while a trap holds
 * antimatter, the time is found by bisection and the traps fail there. Every rate is on the vessel's own clock: `rate` is dτ/dt.
 * A tick's answer does not depend on how the span is cut into ticks, but for the sunlight average, which follows the path.
 */

/** A vessel's machines and traps followed across a span. */
export interface CaughtUp {
  readonly vessel: VesselState;
  readonly events: readonly SimEvent[];
  /** Home time at which the traps lost power (the vessel is given at that moment), or null if they held. */
  readonly powerOutAtS: number | null;
  readonly madeKg: number;
}

/** The most pieces one span is cut into; any rest is run as one last piece. */
const MAX_PIECES = 64;

/** Whether a vessel needs following: it carries traps or machines. */
export const needsAntimatterCatchUp = (vessel: VesselState, sim: Pick<SimContext, 'catalog'>): boolean => carriesTraps(vessel, sim) || carriesMachines(vessel, sim);

/** Fuel and antimatter per kind, for finding where a piece ends. */
function stores(vessel: VesselState, assembly: Assembly): { deuterium: number; helium3: number; antimatter: number; roomKg: number } {
  let deuterium = 0;
  let helium3 = 0;
  let antimatter = 0;
  let roomKg = 0;
  for (const part of assembly.allParts) {
    const kg = vessel.propellant[part.instanceId] ?? 0;
    if (isTrap(part)) {
      antimatter += kg;
      roomKg += Math.max(0, part.propellantCapacityKg - kg);
    } else if (part.def.tank && part.fuel === 'deuterium') deuterium += kg;
    else if (part.def.tank && part.fuel === 'helium3') helium3 += kg;
  }
  return { deuterium, helium3, antimatter, roomKg };
}

/** Ship seconds until the first change of rates: a fuel or the antimatter running out, or the traps filling. */
function nextBreakS(vessel: VesselState, assembly: Assembly, sim: SimContext): number {
  const now = stores(vessel, assembly);
  const rates = machineRates(vessel, assembly, sim);
  let breakS = Infinity;
  const until = (have: number, perS: number): void => {
    if (perS > 0) breakS = Math.min(breakS, have / perS);
  };
  until(now.deuterium, rates.deuteriumKgS);
  until(now.helium3, rates.helium3KgS);
  until(now.antimatter, rates.reactorKgS - rates.madeKgS);
  until(now.roomKg, rates.madeKgS - rates.reactorKgS);
  return breakS;
}

/** One piece: the machines and then the charge over `dtS` of home time from `fromS`. */
function runPiece(vessel: VesselState, assembly: Assembly, fromS: number, dtS: number, rate: number, sim: SimContext): { vessel: VesselState; events: readonly SimEvent[]; madeKg: number; trapW: number } {
  const ran = advanceMachines(vessel, assembly, fromS + dtS, dtS * rate, sim);
  const trapW = Math.max(trapDrawW(vessel, assembly), trapDrawW(ran.vessel, assembly));
  const debris = ran.vessel.isDebris;
  const counted = debris && trapW > 0 ? { ...ran.vessel, isDebris: false } : ran.vessel;
  const charged = advanceCharge(counted, assembly, fromS, fromS + dtS, sim, trapW - ran.busW, rate);
  return { vessel: debris && trapW > 0 ? { ...charged, isDebris: true } : charged, events: ran.events, madeKg: ran.madeKg, trapW };
}

const powerOut = (vessel: VesselState, assembly: Assembly, trapW: number): boolean => trapW > 0 && chargeOf(vessel, powerSummary(assembly).capacityJ) <= 0;

/** Follows a vessel's machines and traps from `fromS` to `toS` (home time) at clock rate `rate`. */
export function catchUpAntimatterVessel(vessel: VesselState, fromS: number, toS: number, rate: number, sim: SimContext): CaughtUp {
  const assembly = vesselAssembly(vessel, sim.catalog);
  const events: SimEvent[] = [];
  let current = vessel;
  let timeS = fromS;
  let madeKg = 0;
  for (let piece = 0; timeS < toS; piece += 1) {
    const leftS = toS - timeS;
    const breakS = piece < MAX_PIECES && rate > 0 ? nextBreakS(current, assembly, sim) / rate : Infinity;
    // A piece is never shorter than a millisecond, so a break found again at the same place cannot stall the loop.
    const dtS = Math.min(leftS, Math.max(breakS, 1e-3));
    const run = runPiece(current, assembly, timeS, dtS, rate, sim);
    if (powerOut(run.vessel, assembly, run.trapW)) {
      // The batteries ran empty in this piece: find when.
      let lo = 0;
      let hi = dtS;
      let at = run;
      for (let iteration = 0; iteration < 48 && hi - lo > 1e-3; iteration += 1) {
        const mid = (lo + hi) / 2;
        const trial = runPiece(current, assembly, timeS, mid, rate, sim);
        if (powerOut(trial.vessel, assembly, trial.trapW)) {
          hi = mid;
          at = trial;
        } else lo = mid;
      }
      events.push(...at.events);
      return { vessel: at.vessel, events, powerOutAtS: timeS + hi, madeKg: madeKg + at.madeKg };
    }
    events.push(...run.events);
    madeKg += run.madeKg;
    current = run.vessel;
    timeS += dtS;
  }
  return { vessel: current, events, powerOutAtS: null, madeKg };
}

/**
 * Brings the machines, traps and charge of every vessel that has them up to `after`'s time across a warp tick that started at
 * `before`'s (the vessel `skipId` names is followed elsewhere: the flown one in burn warp). Traps that lose power fail, and their
 * blasts are set off at the end of the tick, where the vessels then are.
 */
export function catchUpAntimatter(before: WorldState, after: WorldState, sim: SimContext, skipId?: string): { world: WorldState; events: SimEvent[] } {
  const spanS = after.timeS - before.timeS;
  if (spanS <= 0) return { world: after, events: [] };
  let vessels: VesselState[] | null = null;
  const events: SimEvent[] = [];
  const failures: TrapFailure[] = [];
  after.vessels.forEach((vessel, index) => {
    if (vessel.id === skipId || !needsAntimatterCatchUp(vessel, sim)) return;
    const old = before.vessels.find((candidate) => candidate.id === vessel.id);
    if (!old) return;
    const caught = catchUpAntimatterVessel(vessel, before.timeS, after.timeS, spanClockRate(old, vessel, spanS), sim);
    if (caught.vessel === vessel && caught.events.length === 0) return;
    vessels ??= [...after.vessels];
    vessels[index] = caught.vessel;
    events.push(...caught.events);
    if (caught.powerOutAtS !== null) failures.push(...allTrapsFail(caught.vessel, 'power', after.timeS, sim));
  });
  if (!vessels) return { world: after, events };
  const list: VesselState[] = vessels;
  const activeVesselId = failures.length > 0 ? annihilate(list, after.activeVesselId, failures, after.timeS, sim, events) : after.activeVesselId;
  return { world: { ...after, vessels: list, activeVesselId }, events };
}

/**
 * When the flown vessel's traps would lose power within `toS` (home time), the moment they would; otherwise null. Used to stop
 * warp before they do.
 */
export function trapPowerOutAtS(vessel: VesselState, fromS: number, toS: number, rate: number, sim: SimContext): number | null {
  if (!carriesTraps(vessel, sim)) return null;
  return catchUpAntimatterVessel(vessel, fromS, toS, rate, sim).powerOutAtS;
}
