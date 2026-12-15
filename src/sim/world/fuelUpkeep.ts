import { airAt } from '../bodies/atmosphere';
import { bodyStarStateAt, getBody, starOf, type BodySystem } from '../bodies/system';
import type { Vec2 } from '../math/vec2';
import { vesselAssembly } from '../vessel/merged';
import { massParts, type Assembly, type FusionFuel, type PropellantState } from '../vessel/assemble';
import { extendedSet } from '../power/summary';
import { companionLightPerM2, companionStars } from '../power/starLights';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import type { VesselState } from './state';
import { spanClockRate } from './shipClock';

/**
 * Fusion fuel over time (Milestone F): boil-off from fusion tanks, and what scoops collect at a gas giant. Applied over an
 * interval from the vessel's state at its start: every physics step, each burn-warp step and each rails tick. Boil-off is
 * exponential, so it is exact over any interval; collection uses the start of the interval (a rails tick at most a few hours).
 * A vessel with no fusion tank comes back untouched.
 */

const DAY_S = 86_400;

/** The fusion tanks of an assembly, in assembly order. */
const fusionTanks = (assembly: Assembly) => assembly.allParts.filter((part) => part.fuel !== undefined && part.def.tank);

/**
 * Milestone N: how far a place (`r` around `bodyId`) is from its star and how bright that star is. Between the stars the distance
 * is infinite (no sunlight: boil-off falls to its floor). For Halcyon's system these are the numbers boil-off always used.
 */
export function starDistance(system: BodySystem, bodyId: string, r: Vec2, timeS: number): { distanceM: number; luminosity: number } {
  const star = starOf(system, bodyId);
  if (!star) return { distanceM: Infinity, luminosity: 1 };
  const bodyAt = bodyStarStateAt(system, bodyId, timeS).r;
  const distanceM = Math.hypot(bodyAt.x + r.x, bodyAt.y + r.y);
  // Milestone T: in a binary the other star's light counts too, as extra luminosity at this distance. None for a single star.
  const companions = companionStars(system, star);
  if (companions.length === 0) return { distanceM, luminosity: star.luminosity };
  const extra = distanceM ** 2 * companionLightPerM2(system, star, { x: bodyAt.x + r.x, y: bodyAt.y + r.y }, timeS, companions);
  return { distanceM, luminosity: star.luminosity + extra };
}

/**
 * Each fusion tank's share boiled off per second (1/s): its fuel's rate × the tank's factor × the sunlight, none if cooled. The
 * sunlight is the star's luminosity (Milestone N; Halcyon's is 1) × (reference / distance)², never below `boilOffSunFloor`.
 */
export function boilOffRates(assembly: Assembly, starDistanceM: number, sim: SimContext, luminosity = 1): Map<string, number> {
  const fusion = sim.catalog.tuning.fusion!;
  const referenceM = sim.catalog.tuning.power?.solarReferenceDistanceM ?? starDistanceM;
  const light = (referenceM / Math.max(starDistanceM, 1)) ** 2;
  // Milestone R (user, 2026-12-14): between the stars (no star: an infinite distance) the floor is the interstellar one, if set.
  const floor = starDistanceM === Infinity && fusion.boilOffInterstellarFloor !== undefined ? fusion.boilOffInterstellarFloor : fusion.boilOffSunFloor;
  const sun = Math.max(floor, luminosity === 1 ? light : luminosity * light);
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
  // A magnetic scoop collects only when deployed (2026-12-05), like an array.
  const out = extendedSet(vessel.panels);
  const deployed = parts.filter((part) => part.def.magneticScoop && out.has(part.instanceId));
  if (scoops.length === 0 && deployed.length === 0) return null;
  const { r, v, angleRad } = vesselKinematics(vessel, timeS, sim);
  const distanceM = Math.hypot(r.x, r.y);
  let kgS = 0;
  if (deployed.length > 0 && distanceM < giant.harvest.passiveReachRadii * body.radiusM) {
    // Each counts by how squarely its open face meets the orbit: cos of the angle between its turned axis and the orbital
    // velocity, nothing at 90° or more.
    const flightRad = Math.atan2(v.y, v.x);
    const facing = deployed.reduce((sum, part) => sum + Math.max(0, Math.cos(angleRad + ((part.turns ?? (part.reversed ? 2 : 0)) * Math.PI) / 2 - flightRad)), 0);
    kgS += (facing * giant.harvest.passiveKgPerDay * (body.radiusM / distanceM) ** 2) / DAY_S;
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
export function upkeepFuel(
  vessel: VesselState,
  fromS: number,
  toS: number,
  sim: SimContext,
  /** Milestone R: the vessel's clock rate dτ/dt over the stretch; below 1 only above the relativity threshold. Fuel boils off in ship time. */
  clockRate = 1,
): VesselState {
  if (toS - fromS <= 0 || !sim.catalog.tuning.fusion) return vessel;
  const dtS = clockRate < 1 ? (toS - fromS) * clockRate : toS - fromS;
  const assembly = vesselAssembly(vessel, sim.catalog);
  const tanks = fusionTanks(assembly);
  if (tanks.length === 0) return vessel;
  let propellant: PropellantState = vessel.propellant;
  const { r } = vesselKinematics(vessel, fromS, sim);
  const star = starDistance(sim.bodies, vessel.bodyId, r, fromS);
  const rates = boilOffRates(assembly, star.distanceM, sim, star.luminosity);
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
  return propellant === vessel.propellant ? vessel : { ...vessel, propellant };
}

/** Upkeep across a warp tick (rails, or the rails vessels of a burn-warp tick): every vessel but `skipId`, from the tick's start. */
export function catchUpFuel(
  before: { readonly timeS: number; readonly vessels?: readonly VesselState[] },
  after: { readonly timeS: number; readonly vessels: readonly VesselState[] },
  sim: SimContext,
  skipId: string | null = null,
): readonly VesselState[] {
  if (after.timeS <= before.timeS || !sim.catalog.tuning.fusion) return after.vessels;
  let changed = false;
  const vessels = after.vessels.map((vessel) => {
    if (vessel.id === skipId) return vessel;
    // Milestone R: over its own clock's span, from the lag it gained this tick (1 below the threshold).
    const old = before.vessels?.find((candidate) => candidate.id === vessel.id);
    const rate = old ? spanClockRate(old, vessel, after.timeS - before.timeS) : 1;
    const kept = upkeepFuel(vessel, before.timeS, after.timeS, sim, rate);
    if (kept !== vessel) changed = true;
    return kept;
  });
  return changed ? vessels : after.vessels;
}
