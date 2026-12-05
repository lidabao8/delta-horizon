import { airAt } from '../bodies/atmosphere';
import { bodyRootStateAt, getBody } from '../bodies/system';
import { vesselAssembly } from '../vessel/merged';
import { massParts, type Assembly, type FusionFuel, type PropellantState } from '../vessel/assemble';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import type { VesselState } from './state';
import { feedPlan } from '../vessel/feed';
import { hotFusionEngines, standbyFlowKgS } from './fusionEngine';

/**
 * Fusion fuel over time (Milestone F): boil-off from fusion tanks, and what scoops collect at a gas giant. Applied over an
 * interval from the vessel's state at its start: every physics step, each burn-warp step and each rails tick. Boil-off is
 * exponential, so it is exact over any interval; collection uses the start of the interval (a rails tick at most a few hours).
 * A vessel with no fusion tank comes back untouched.
 */

const DAY_S = 86_400;

/** The fusion tanks of an assembly, in assembly order. */
const fusionTanks = (assembly: Assembly) => assembly.allParts.filter((part) => part.fuel !== undefined && part.def.tank);

/** Each fusion tank's share boiled off per second (1/s): its fuel's rate × the tank's factor × the sunlight, none if cooled. */
export function boilOffRates(assembly: Assembly, starDistanceM: number, sim: SimContext): Map<string, number> {
  const fusion = sim.catalog.tuning.fusion!;
  const referenceM = sim.catalog.tuning.power?.solarReferenceDistanceM ?? starDistanceM;
  const sun = Math.max(fusion.boilOffSunFloor, (referenceM / Math.max(starDistanceM, 1)) ** 2);
  let coolerM3 = massParts(assembly).reduce((sum, part) => sum + (part.def.cryoCooler?.volumeM3 ?? 0), 0);
  const rates = new Map<string, number>();
  for (const tank of fusionTanks(assembly)) {
    const fuel = fusion.fuels[tank.fuel!];
    const volumeM3 = tank.propellantCapacityKg / fuel.densityKgM3;
    // Coolers cover whole tanks in assembly order, as far as their volume goes.
    if (volumeM3 > 0 && volumeM3 <= coolerM3) {
      coolerM3 -= volumeM3;
      rates.set(tank.instanceId, 0);
      continue;
    }
    rates.set(tank.instanceId, ((fuel.boilOffPerDay * (tank.def.tank!.boilOffFactor ?? 1)) / DAY_S) * sun);
  }
  return rates;
}

/** What scoops collect per second (kg/s) at this state, and of which fuel; null away from a gas giant or with no scoop. */
export function collectionKgS(vessel: VesselState, assembly: Assembly, timeS: number, sim: SimContext): { fuel: FusionFuel; kgS: number } | null {
  const body = getBody(sim.bodies, vessel.bodyId);
  const giant = body.gasGiant;
  if (!giant || vessel.motion.kind === 'landed') return null;
  const parts = massParts(assembly);
  const scoops = parts.filter((part) => part.def.scoop);
  const magnets = parts.filter((part) => part.def.magneticScoop).length;
  if (scoops.length === 0 && magnets === 0) return null;
  const { r, v } = vesselKinematics(vessel, timeS, sim);
  const distanceM = Math.hypot(r.x, r.y);
  let kgS = 0;
  if (magnets > 0 && distanceM < giant.harvest.passiveReachRadii * body.radiusM) {
    kgS += (magnets * giant.harvest.passiveKgPerDay * (body.radiusM / distanceM) ** 2) / DAY_S;
  }
  if (scoops.length > 0) {
    const air = airAt(body, distanceM - body.radiusM);
    if (air.densityKgM3 > 0) {
      // Air speed against the rotating atmosphere.
      const omega = body.rotationRateRadS;
      const airMS = Math.hypot(v.x + omega * r.y, v.y - omega * r.x);
      for (const scoop of scoops) kgS += Math.min(scoop.def.scoop!.maxKgS, air.densityKgM3 * airMS * scoop.def.scoop!.intakeAreaM2 * giant.harvest.dipYield);
    }
  }
  return kgS > 0 ? { fuel: giant.harvest.fuel, kgS } : null;
}

/** `kg` of `fuel` spread into the tanks that hold it, filling each in assembly order. */
function stored(assembly: Assembly, propellant: PropellantState, fuel: FusionFuel, kg: number): PropellantState {
  let left = kg;
  const next: Record<string, number> = { ...propellant };
  for (const tank of fusionTanks(assembly)) {
    if (left <= 0) break;
    if (tank.fuel !== fuel) continue;
    const held = next[tank.instanceId] ?? 0;
    const added = Math.min(left, Math.max(0, tank.propellantCapacityKg - held));
    if (added <= 0) continue;
    next[tank.instanceId] = held + added;
    left -= added;
  }
  return next;
}

/** The vessel with boil-off and collection applied from `fromS` to `toS`. */
export function upkeepFuel(vessel: VesselState, fromS: number, toS: number, sim: SimContext): VesselState {
  const dtS = toS - fromS;
  if (dtS <= 0 || !sim.catalog.tuning.fusion) return vessel;
  const assembly = vesselAssembly(vessel, sim.catalog);
  const tanks = fusionTanks(assembly);
  if (tanks.length === 0) return vessel;
  let propellant: PropellantState = vessel.propellant;
  const { r } = vesselKinematics(vessel, fromS, sim);
  const bodyAt = bodyRootStateAt(sim.bodies, vessel.bodyId, fromS).r;
  const rates = boilOffRates(assembly, Math.hypot(bodyAt.x + r.x, bodyAt.y + r.y), sim);
  const next: Record<string, number> = { ...propellant };
  let changed = false;
  for (const [id, rate] of rates) {
    const held = next[id] ?? 0;
    if (rate <= 0 || held <= 0) continue;
    next[id] = held * Math.exp(-rate * dtS);
    changed = true;
  }
  if (changed) propellant = next;
  const collecting = collectionKgS(vessel, assembly, fromS, sim);
  if (collecting) propellant = stored(assembly, propellant, collecting.fuel, collecting.kgS * dtS);
  propellant = standby(vessel, assembly, propellant, dtS);
  return propellant === vessel.propellant ? vessel : { ...vessel, propellant };
}

/**
 * Hot fusion engines at zero throttle keep their plasma lit (Milestone F): each burns `standbyFlowKgS` of its own fuel from the
 * tanks it draws on, by the same fraction in each, until they are empty (the engine then goes cold at its next step).
 */
function standby(vessel: VesselState, assembly: Assembly, propellant: PropellantState, dtS: number): PropellantState {
  if (vessel.throttle > 0 || hotFusionEngines(vessel.fusion).length === 0) return propellant;
  let next = propellant;
  for (const id of hotFusionEngines(vessel.fusion)) {
    const part = assembly.allParts.find((candidate) => candidate.instanceId === id);
    if (!part?.def.engine?.fusion || part.fuel === undefined) continue;
    const tier = feedPlan(assembly, next).engines.find((planned) => planned.part === part)?.tier ?? [];
    const heldKg = tier.reduce((sum, tank) => sum + (next[tank.instanceId] ?? 0), 0);
    if (heldKg <= 0) continue;
    const fraction = Math.max(0, heldKg - standbyFlowKgS(part.def, undefined, part.fuel) * dtS) / heldKg;
    const drained: Record<string, number> = { ...next };
    for (const tank of tier) drained[tank.instanceId] = (next[tank.instanceId] ?? 0) * fraction;
    next = drained;
  }
  return next;
}

/** Upkeep across a warp tick (rails, or the rails vessels of a burn-warp tick): every vessel but `skipId`, from the tick's start. */
export function catchUpFuel(before: { readonly timeS: number }, after: { readonly timeS: number; readonly vessels: readonly VesselState[] }, sim: SimContext, skipId: string | null = null): readonly VesselState[] {
  if (after.timeS <= before.timeS || !sim.catalog.tuning.fusion) return after.vessels;
  let changed = false;
  const vessels = after.vessels.map((vessel) => {
    if (vessel.id === skipId) return vessel;
    const kept = upkeepFuel(vessel, before.timeS, after.timeS, sim);
    if (kept !== vessel) changed = true;
    return kept;
  });
  return changed ? vessels : after.vessels;
}
