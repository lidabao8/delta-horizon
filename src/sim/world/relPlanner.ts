import { bodyRootStateAt, getBody, starOf, type BodySystem } from '../bodies/system';
import { G0_MS2 } from '../constants';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { hyperbolicLeg, massRatioFor, rapidityOf, speedOfRapidity } from '../math/relativity';
import { enginesTogether } from '../vessel/deltaV';
import { fullMassFlowKgS } from '../vessel/engine';
import { feedPlan, type FeedPlan } from '../vessel/feed';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import type { StackPart } from '../vessel/assemble';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import type { VesselState } from './state';

/**
 * Milestone R: the relativistic flip-and-burn planner, pure numbers. A trip to another star system is flown at a chosen proper
 * acceleration a: speed up at a, coast at the cruise speed (if one is set and reached), and slow down along the program's stopping
 * profile, which counts on `REL_PROFILE_SHARE` of a (the margin today's flip and burn keeps). It ends stopped at the arrival point,
 * `REL_ARRIVAL_SHARE` of the target star's sphere from the star, on the ship's side; today's flip and burn then flies the rest.
 */

const C = SPEED_OF_LIGHT_MS;

/** Share of the acceleration the stopping profile counts on (today's flip and burn uses the same 0.8). */
export const REL_PROFILE_SHARE = 0.8;
/** The arrival point sits this share of the target star's sphere from the star, just inside it, so the ship enters still moving. */
export const REL_ARRIVAL_SHARE = 0.9;

export interface TripLeg {
  readonly distanceM: number;
  readonly shipS: number;
  readonly homeS: number;
}

export type TripPropellant =
  | { readonly kind: 'infinite' }
  | { readonly kind: 'enough'; readonly neededKg: number; readonly haveKg: number }
  | { readonly kind: 'short'; readonly neededKg: number; readonly haveKg: number }
  | { readonly kind: 'noEngine' };

export interface RelTrip {
  readonly distanceM: number;
  readonly accelMS2: number;
  readonly brakeMS2: number;
  /** The top speed (m/s), its rapidity and γ. */
  readonly topSpeedMS: number;
  readonly topRapidity: number;
  readonly topGamma: number;
  /** Speeding up, the coast (zero with none) and slowing down. */
  readonly depart: TripLeg;
  readonly cruise: TripLeg;
  readonly arrive: TripLeg;
  /** The whole trip. */
  readonly shipS: number;
  readonly homeS: number;
}

/**
 * A trip of `distanceM` from rest to rest: speed up at `accelMS2`, coast at `cruiseMS` if it is reached (null: no coast), slow
 * down at `brakeShare` × `accelMS2`. The closed forms: d = (c²/a)(cosh φ − 1), τ = (c/a)φ, t = (c/a)sinh φ for each burn.
 */
export function relTrip(distanceM: number, accelMS2: number, cruiseMS: number | null, brakeShare = REL_PROFILE_SHARE): RelTrip {
  const brakeMS2 = brakeShare * accelMS2;
  // The burns meet where the distances of both add up to the trip: (c²/a + c²/b)(cosh φ − 1) = d.
  const peakRapidity = Math.acosh(1 + distanceM / (C * C * (1 / accelMS2 + 1 / brakeMS2)));
  const topRapidity = cruiseMS === null ? peakRapidity : Math.min(peakRapidity, rapidityOf(Math.min(cruiseMS, C * (1 - 1e-15))));
  const up = hyperbolicLeg(accelMS2, topRapidity);
  const down = hyperbolicLeg(brakeMS2, topRapidity);
  const coastM = Math.max(0, distanceM - up.distanceM - down.distanceM);
  const topSpeedMS = speedOfRapidity(topRapidity);
  const topGamma = Math.cosh(topRapidity);
  const coastHomeS = topSpeedMS > 0 ? coastM / topSpeedMS : 0;
  const depart = { distanceM: up.distanceM, shipS: up.shipS, homeS: up.homeS };
  const cruise = { distanceM: coastM, shipS: coastHomeS / topGamma, homeS: coastHomeS };
  const arrive = { distanceM: down.distanceM, shipS: down.shipS, homeS: down.homeS };
  return {
    distanceM,
    accelMS2,
    brakeMS2,
    topSpeedMS,
    topRapidity,
    topGamma,
    depart,
    cruise,
    arrive,
    shipS: depart.shipS + cruise.shipS + arrive.shipS,
    homeS: depart.homeS + cruise.homeS + arrive.homeS,
  };
}

/**
 * The propellant a trip's two burns need (kg), from the relativistic rocket equation: both burns change the rapidity by the top
 * rapidity, Δφ = (v_e/c)·ln(m₀/m₁), so m₀/m₁ = exp(2φ·c/v_e).
 */
export function tripPropellantKg(massKg: number, topRapidity: number, exhaustMS: number): number {
  return massKg * (1 - 1 / massRatioFor(exhaustMS, 2 * topRapidity));
}

/** Whether a trip from `bodyId` to `targetId` leaves one star system for another (or starts between the stars). */
export function interstellarTrip(system: BodySystem, bodyId: string, targetId: string): boolean {
  const here = starOf(system, bodyId);
  const there = starOf(system, targetId);
  return there !== null && (here === null || here.id !== there.id);
}

/** The arrival point of a trip to `targetId` (root frame, m): on the line from its star to the ship, just inside the star's sphere. */
export function arrivalPoint(system: BodySystem, targetId: string, ship: { x: number; y: number }, timeS: number): { x: number; y: number } {
  const star = starOf(system, targetId)!;
  const at = bodyRootStateAt(system, star.id, timeS).r;
  const dx = ship.x - at.x;
  const dy = ship.y - at.y;
  const size = Math.hypot(dx, dy) || 1;
  const reachM = REL_ARRIVAL_SHARE * star.soiRadiusM;
  return { x: at.x + (dx / size) * reachM, y: at.y + (dy / size) * reachM };
}

/** The ship's position in the root frame (m). */
export function shipRootPosition(vessel: VesselState, timeS: number, sim: SimContext): { x: number; y: number } {
  const { r } = vesselKinematics(vessel, timeS, sim);
  const parent = bodyRootStateAt(sim.bodies, vessel.bodyId, timeS).r;
  return { x: parent.x + r.x, y: parent.y + r.y };
}

/** The engines a trip would burn: every burn-warp engine that has propellant to draw on now. */
export function tripEngines(vessel: VesselState, sim: SimContext): StackPart[] {
  const plan = feedPlan(vesselAssembly(vessel, sim.catalog), vessel.propellant);
  return plan.engines.filter((engine) => engine.pool !== null && engine.part.def.engine?.burnWarp === true).map((engine) => engine.part);
}

/**
 * The propellant the trip's engines can burn (kg): what their pools hold. Milestone A: engines that burn antimatter too take it in
 * a fixed share σ of their flow (σ weighted by flow over all the trip's engines), so they can burn no more than the fuel ÷ (1 − σ)
 * or the antimatter ÷ σ, whichever runs out first.
 */
export function burnableKg(plan: FeedPlan, engines: readonly StackPart[]): number {
  const planned = plan.engines.filter((engine) => engine.pool !== null && engines.includes(engine.part));
  const total = (indices: Set<number>) => [...indices].reduce((sum, index) => sum + plan.pools[index]!.amountKg, 0);
  const fuelKg = total(new Set(planned.map((engine) => engine.pool!)));
  const traps = new Set(planned.flatMap((engine) => (engine.antimatterPool == null ? [] : [engine.antimatterPool])));
  if (traps.size === 0) return fuelKg;
  let flowKgS = 0;
  let antimatterKgS = 0;
  for (const engine of planned) {
    const flow = fullMassFlowKgS(engine.part.def.engine!) * engine.part.thrustLimit;
    flowKgS += flow;
    antimatterKgS += flow * (engine.part.def.engine?.antimatter?.share ?? 0);
  }
  const share = flowKgS > 0 ? antimatterKgS / flowKgS : 0;
  return Math.min(fuelKg / (1 - share), total(traps) / share);
}

export interface TripPlan extends RelTrip {
  /** The most proper acceleration the engines give at the present mass (m/s²). */
  readonly maxAccelMS2: number;
  readonly exhaustMS: number;
  readonly propellant: TripPropellant;
}

/**
 * The planner's numbers for the flown vessel and a target in another star system, at proper acceleration `accelMS2` (held to what
 * the engines give) and cruise speed `cruiseMS` (null: no coast). Null when the target is in the ship's own system.
 */
export function planTrip(vessel: VesselState, targetId: string, timeS: number, sim: SimContext, accelMS2: number, cruiseMS: number | null, infinitePropellant: boolean): TripPlan | null {
  const system = sim.bodies;
  // Milestone T: Lantern and the Maw (a star with an arrival orbit) can be planned for; other stars cannot be arrived at.
  const goal = getBody(system, targetId);
  if (!interstellarTrip(system, vessel.bodyId, targetId) || (goal.isStar && goal.compact?.arrivalOrbitM === undefined)) return null;
  const ship = shipRootPosition(vessel, timeS, sim);
  const arrive = arrivalPoint(system, targetId, ship, timeS);
  const distanceM = Math.hypot(arrive.x - ship.x, arrive.y - ship.y);
  const assembly = vesselAssembly(vessel, sim.catalog);
  const massKg = massProps(assembly, vessel.propellant).massKg;
  const engines = tripEngines(vessel, sim);
  const { thrustN, ispS } = enginesTogether(engines, 0);
  const maxAccelMS2 = massKg > 0 ? thrustN / massKg : 0;
  const exhaustMS = ispS * G0_MS2;
  const accel = Math.min(accelMS2, maxAccelMS2);
  const trip = relTrip(distanceM, accel > 0 ? accel : Number.MIN_VALUE, cruiseMS);
  let propellant: TripPropellant;
  if (engines.length === 0 || maxAccelMS2 <= 0) propellant = { kind: 'noEngine' };
  else if (infinitePropellant) propellant = { kind: 'infinite' };
  else {
    const haveKg = burnableKg(feedPlan(assembly, vessel.propellant), engines);
    const neededKg = tripPropellantKg(massKg, trip.topRapidity, exhaustMS);
    propellant = { kind: neededKg <= haveKg ? 'enough' : 'short', neededKg, haveKg };
  }
  return { ...trip, maxAccelMS2, exhaustMS, propellant };
}
