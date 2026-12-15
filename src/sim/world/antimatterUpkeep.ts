import { DAY_S } from '../math/antimatter';
import { extendedSet, powerSummary } from '../power/summary';
import type { PartDef } from '../data/partSchema';
import { isTrap, type Assembly, type StackPart } from '../vessel/assemble';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import type { VesselState } from './state';

/**
 * Antimatter production and the machines around it (Milestone A, step A4).
 *
 * - A fusion power plant that is switched on burns its fuel (deuterium or helium-3, as its params name) from any of the vessel's
 *   fusion tanks at its full rate, and puts out its watts at the share of its waste heat the radiators can reject (the radiators
 *   first carry the fission reactors' heat). Out of fuel, it switches itself off.
 * - An antimatter reactor that is switched on burns antimatter from the vessel's traps (`antimatter.reactorJPerKg`) and puts out its
 *   watts on the same terms. Out of antimatter, it switches itself off. It needs `antimatter.reactorStartJ` from the batteries to start.
 * - Accelerator rings run only on reactor and power-plant power (RTGs, fission reactors and power plants; not solar, fuel cells,
 *   batteries or antimatter reactors). Largest first, each ring runs whole or not at all; one that the power left cannot carry
 *   switches itself off. What the running rings make fills the vessel's traps in proportion to their free room; when the traps
 *   are full every ring switches itself off.
 * - The plants' and reactors' output less what the rings take goes onto the vessel's bus (`busW`), to charge its batteries.
 *
 * Every machine runs on the vessel's own clock: `dtS` is ship time.
 */

/** Whether a vessel carries a ring, a power plant or an antimatter reactor (a cheap check by catalog id). */
export function carriesMachines(vessel: VesselState, sim: Pick<SimContext, 'catalog'>): boolean {
  const parts = sim.catalog.parts;
  const machine = (partId: string): boolean => {
    const def = parts[partId];
    return def !== undefined && (def.accelerator !== undefined || def.powerPlant !== undefined || def.antimatterReactor !== undefined || fieldDrawW(def) > 0);
  };
  return vessel.blueprint.parts.some((part) => machine(part.partId)) || vessel.docked.some((dock) => dock.partner.blueprint.parts.some((part) => machine(part.partId)));
}

/** Whether a part is a machine that can be switched on and off. */
export const isMachine = (part: Pick<StackPart, 'def'>): boolean =>
  part.def.accelerator !== undefined || part.def.powerPlant !== undefined || part.def.antimatterReactor !== undefined || fieldDrawW(part.def) > 0;

/**
 * Milestone I: what a ramjet, magnetic sail, laser array or active dust shield draws while switched on (W); 0 for every other part.
 * These run after the rings, on what reactor, plant and antimatter-reactor power the rings leave.
 */
export function fieldDrawW(def: PartDef): number {
  return def.ramjet?.drawW ?? def.magSail?.drawW ?? def.laserArray?.drawW ?? def.activeDustShield?.drawW ?? 0;
}

/** Whether a machine is switched on. */
export const machineOn = (vessel: Pick<VesselState, 'machines'>, partId: string): boolean => vessel.machines?.[partId] === true;

/** A vessel's machines with `partId` switched on or off (the field dropped when nothing is on). */
export function withMachine(vessel: VesselState, partId: string, on: boolean): VesselState {
  const { [partId]: _old, ...rest } = vessel.machines ?? {};
  const machines: Record<string, true> = on ? { ...rest, [partId]: true } : rest;
  const { machines: _machines, ...without } = vessel;
  return Object.keys(machines).length > 0 ? { ...without, machines } : without;
}

/** What one step of the machines did. */
export interface MachineRun {
  readonly vessel: VesselState;
  /** Output put onto the bus (W), net of what the rings took: negative when the rings run partly on the fission reactors. */
  readonly busW: number;
  /** Antimatter made over the step (kg). */
  readonly madeKg: number;
  readonly events: readonly SimEvent[];
}

/** Takes up to `wantKg` from `tanks` in proportion to what each holds; returns what it took. Mutates `propellant`. */
function drain(tanks: readonly StackPart[], propellant: Record<string, number>, wantKg: number): number {
  const haveKg = tanks.reduce((sum, tank) => sum + (propellant[tank.instanceId] ?? 0), 0);
  if (haveKg <= 0 || wantKg <= 0) return 0;
  if (wantKg >= haveKg) {
    for (const tank of tanks) if ((propellant[tank.instanceId] ?? 0) > 0) propellant[tank.instanceId] = 0;
    return haveKg;
  }
  const keep = 1 - wantKg / haveKg;
  for (const tank of tanks) {
    const kg = propellant[tank.instanceId] ?? 0;
    if (kg > 0) propellant[tank.instanceId] = kg * keep;
  }
  return wantKg;
}

/**
 * Runs the vessel's switched-on machines over `dtS` of ship time ending at `timeS`. A vessel with nothing switched on comes back
 * the same object, with no bus output.
 */
export function advanceMachines(vessel: VesselState, assembly: Assembly, timeS: number, dtS: number, sim: SimContext): MachineRun {
  const tuning = sim.catalog.tuning.antimatter;
  const machines = vessel.machines;
  if (!tuning || !machines || dtS <= 0) return { vessel, busW: 0, madeKg: 0, events: [] };
  const on = assembly.allParts.filter((part) => machines[part.instanceId] === true && isMachine(part));
  if (on.length === 0) return { vessel, busW: 0, madeKg: 0, events: [] };

  const events: SimEvent[] = [];
  const off = new Set<string>();
  const stop = (part: StackPart, reason: Extract<SimEvent, { type: 'productionStopped' }>['reason']): void => {
    off.add(part.instanceId);
    events.push({ type: 'productionStopped', timeS, vesselId: vessel.id, partId: part.instanceId, partName: part.def.name, reason });
  };
  const propellant: Record<string, number> = { ...vessel.propellant };
  const summary = powerSummary(assembly, extendedSet(vessel.panels));

  // The radiators carry the fission reactors' heat first; the plants and antimatter reactors share what is left.
  const plants = on.filter((part) => part.def.powerPlant);
  const reactors = on.filter((part) => part.def.antimatterReactor);
  const wasteW = plants.reduce((sum, part) => sum + part.def.powerPlant!.wasteW, 0) + reactors.reduce((sum, part) => sum + part.def.antimatterReactor!.wasteW, 0);
  const leftRejectW = Math.max(0, summary.radiatorRejectW - summary.reactorWasteW);
  const share = wasteW > 0 ? Math.min(1, leftRejectW / wasteW) : 1;

  // Power plants: full burn while on, output at the radiators' share.
  let plantW = 0;
  for (const plant of plants) {
    const def = plant.def.powerPlant!;
    const fuel = plant.fuel ?? 'deuterium';
    const tanks = assembly.allParts.filter((part) => part.def.tank && part.fuel === fuel);
    const wantKg = def.watts * def.kgPerJ[fuel] * dtS;
    const tookKg = drain(tanks, propellant, wantKg);
    plantW += def.watts * share * (wantKg > 0 ? tookKg / wantKg : 0);
    if (tookKg < wantKg) stop(plant, 'noFuel');
  }

  // Antimatter reactors: antimatter from the traps.
  const traps = assembly.allParts.filter(isTrap);
  let reactorW = 0;
  for (const reactor of reactors) {
    const def = reactor.def.antimatterReactor!;
    const wantKg = (def.watts * dtS) / tuning.reactorJPerKg;
    const tookKg = drain(traps, propellant, wantKg);
    reactorW += def.watts * share * (wantKg > 0 ? tookKg / wantKg : 0);
    if (tookKg < wantKg) stop(reactor, 'noFuel');
  }

  // Rings: largest first, each whole or not at all, on reactor and plant power; nothing to make into when the traps are full.
  const rings = on.filter((part) => part.def.accelerator).sort((a, b) => b.def.accelerator!.drawW - a.def.accelerator!.drawW);
  const freeKg = (): number => traps.reduce((sum, trap) => sum + Math.max(0, trap.propellantCapacityKg - (propellant[trap.instanceId] ?? 0)), 0);
  let ringW = 0;
  let madeKg = 0;
  if (rings.length > 0) {
    const roomKg = freeKg();
    if (roomKg <= 0) {
      for (const ring of rings) stop(ring, 'trapsFull');
    } else {
      let leftW = summary.generatorW + plantW;
      let wantKg = 0;
      for (const ring of rings) {
        const def = ring.def.accelerator!;
        if (def.drawW > leftW) {
          stop(ring, 'noPower');
          continue;
        }
        leftW -= def.drawW;
        ringW += def.drawW;
        wantKg += (def.kgPerDay * dtS) / DAY_S;
      }
      madeKg = Math.min(wantKg, roomKg);
      if (madeKg > 0) {
        // Each trap takes its share of the free room.
        for (const trap of traps) {
          const room = Math.max(0, trap.propellantCapacityKg - (propellant[trap.instanceId] ?? 0));
          if (room > 0) propellant[trap.instanceId] = madeKg >= roomKg ? trap.propellantCapacityKg : (propellant[trap.instanceId] ?? 0) + (madeKg * room) / roomKg;
        }
      }
      if (madeKg >= roomKg) for (const ring of rings) if (!off.has(ring.instanceId)) stop(ring, 'trapsFull');
    }
  }

  // Milestone I: ramjet and magnetic-sail fields, laser arrays and active dust shields, largest first, each whole or not at all, on
  // the reactor and plant power the rings left and the antimatter reactors' output. A vessel with none takes none of this.
  const fields = on.filter((part) => fieldDrawW(part.def) > 0);
  let fieldW = 0;
  if (fields.length > 0) {
    let leftW = summary.generatorW + plantW - ringW + reactorW;
    for (const field of [...fields].sort((a, b) => fieldDrawW(b.def) - fieldDrawW(a.def))) {
      const drawW = fieldDrawW(field.def);
      if (drawW > leftW) {
        stop(field, 'noPower');
        continue;
      }
      leftW -= drawW;
      fieldW += drawW;
    }
  }

  let next: VesselState = { ...vessel, propellant };
  for (const id of off) next = withMachine(next, id, false);
  return { vessel: next, busW: fields.length > 0 ? plantW + reactorW - ringW - fieldW : plantW + reactorW - ringW, madeKg, events };
}

/** What the switched-on machines use and make per second of ship time, as things stand (for finding where rates change). */
export interface MachineRates {
  readonly deuteriumKgS: number;
  readonly helium3KgS: number;
  /** Antimatter the reactors burn. */
  readonly reactorKgS: number;
  /** Antimatter the rings make. */
  readonly madeKgS: number;
}

/** The machines' rates now: `advanceMachines` over a span too short for anything to run out or fill. */
export function machineRates(vessel: VesselState, assembly: Assembly, sim: SimContext): MachineRates {
  const tuning = sim.catalog.tuning.antimatter;
  const machines = vessel.machines;
  const none: MachineRates = { deuteriumKgS: 0, helium3KgS: 0, reactorKgS: 0, madeKgS: 0 };
  if (!tuning || !machines) return none;
  const on = assembly.allParts.filter((part) => machines[part.instanceId] === true && isMachine(part));
  if (on.length === 0) return none;
  const summary = powerSummary(assembly, extendedSet(vessel.panels));
  const have = (parts: readonly StackPart[]): number => parts.reduce((sum, part) => sum + (vessel.propellant[part.instanceId] ?? 0), 0);
  const traps = assembly.allParts.filter(isTrap);
  const plants = on.filter((part) => part.def.powerPlant && have(assembly.allParts.filter((tank) => tank.def.tank && tank.fuel === (part.fuel ?? 'deuterium'))) > 0);
  const reactors = have(traps) > 0 ? on.filter((part) => part.def.antimatterReactor) : [];
  const wasteW = plants.reduce((sum, part) => sum + part.def.powerPlant!.wasteW, 0) + reactors.reduce((sum, part) => sum + part.def.antimatterReactor!.wasteW, 0);
  const share = wasteW > 0 ? Math.min(1, Math.max(0, summary.radiatorRejectW - summary.reactorWasteW) / wasteW) : 1;
  let deuteriumKgS = 0;
  let helium3KgS = 0;
  let plantW = 0;
  for (const plant of plants) {
    const def = plant.def.powerPlant!;
    const fuel = plant.fuel ?? 'deuterium';
    if (fuel === 'helium3') helium3KgS += def.watts * def.kgPerJ.helium3;
    else deuteriumKgS += def.watts * def.kgPerJ.deuterium;
    plantW += def.watts * share;
  }
  const reactorKgS = reactors.reduce((sum, part) => sum + part.def.antimatterReactor!.watts / tuning.reactorJPerKg, 0);
  let madeKgS = 0;
  const room = traps.reduce((sum, trap) => sum + Math.max(0, trap.propellantCapacityKg - (vessel.propellant[trap.instanceId] ?? 0)), 0);
  if (room > 0) {
    let leftW = summary.generatorW + plantW;
    for (const ring of on.filter((part) => part.def.accelerator).sort((a, b) => b.def.accelerator!.drawW - a.def.accelerator!.drawW)) {
      if (ring.def.accelerator!.drawW > leftW) continue;
      leftW -= ring.def.accelerator!.drawW;
      madeKgS += ring.def.accelerator!.kgPerDay / DAY_S;
    }
  }
  return { deuteriumKgS, helium3KgS, reactorKgS, madeKgS };
}
