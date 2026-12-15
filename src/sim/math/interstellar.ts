/**
 * Milestone I: the formulas of flying through the interstellar medium, in one place (`docs/milestone-i.md`, sections 1.2 and 1.5).
 * Speeds in m/s, densities in kg/m³, areas in m², forces in N measured on board (the ship's frame), powers in W.
 */
import { SPEED_OF_LIGHT_MS } from './units';

const C = SPEED_OF_LIGHT_MS;

/** Standard gravity (m/s²), for the magnetic sail's cap given in g. */
export const STANDARD_G_MS2 = 9.80665;

const gammaOfBeta = (beta: number): number => 1 / Math.sqrt(1 - beta * beta);

/**
 * A ramjet's net thrust (N, ship frame). Gas of rest density `densityKgM3` arrives at speed `speedMS` through a scoop of area
 * `areaM2`; per unit of rest mass it brings energy γc² and momentum γv. Fusion turns `fusionShare` (ε) of its rest mass to energy,
 * `pushShare` (η) of which leaves in the exhaust; the rest is waste heat. Exhaust: energy (γ − (1−η)ε)c², rest mass (1−ε).
 * Rest mass gathered per second of ship time: γρAv. Can be negative (more drag than push) at speeds near c.
 */
export function ramjetThrustN(speedMS: number, areaM2: number, densityKgM3: number, fusionShare: number, pushShare: number): number {
  const beta = speedMS / C;
  if (beta <= 0 || beta >= 1) return 0;
  const gamma = gammaOfBeta(beta);
  const energy = gamma - (1 - pushShare) * fusionShare;
  const restMass = 1 - fusionShare;
  const outMomentum = Math.sqrt(Math.max(energy * energy - restMass * restMass, 0));
  const gatheredKgS = gamma * densityKgM3 * areaM2 * speedMS;
  return gatheredKgS * (outMomentum - gamma * beta) * C;
}

/** A magnetic sail's drag (N, ship frame): all the gas's momentum, γ²ρAv², but at most `maxBrakeMS2` × the vessel's mass. */
export function magSailDragN(speedMS: number, areaM2: number, densityKgM3: number, massKg: number, maxBrakeMS2: number): number {
  const beta = speedMS / C;
  if (beta <= 0 || beta >= 1) return 0;
  const gamma = gammaOfBeta(beta);
  return Math.min(gamma * gamma * densityKgM3 * areaM2 * speedMS * speedMS, maxBrakeMS2 * massKg);
}

/**
 * The push of a laser beam on a perfectly reflecting sail (N, sail frame): 2P′/c. P′ is the power the sail receives, Doppler-shifted
 * by its speed away from the array (`recedingMS`, negative when closing), (1−β)/(1+β), and spread as (range/distance)² beyond the
 * array's range.
 */
export function laserPushN(powerW: number, distanceM: number, rangeM: number, recedingMS: number): number {
  const beta = Math.max(-0.999999, Math.min(0.999999, recedingMS / C));
  const spread = distanceM > rangeM ? (rangeM / distanceM) ** 2 : 1;
  return (2 * powerW * spread * ((1 - beta) / (1 + beta))) / C;
}

/** The power (W per m² of frontal area) the dust brings to a ship's front: γ(γ−1)ρ_d c² v. */
export function dustFluxWM2(speedMS: number, dustDensityKgM3: number): number {
  const beta = speedMS / C;
  if (beta <= 0) return 0;
  if (beta >= 1) return Infinity;
  const gamma = gammaOfBeta(beta);
  // γ − 1 written as β²γ²/(γ + 1) keeps its precision at low speed.
  const gammaLess1 = (beta * beta * gamma * gamma) / (gamma + 1);
  return gamma * gammaLess1 * dustDensityKgM3 * C * C * speedMS;
}

/** The comm link's data rate as a share of full: (range/distance)² past the range, times the Doppler factor (1−β)/(1+β). */
export function linkRateShare(distanceM: number, rangeM: number, recedingMS: number): number {
  const beta = Math.max(-0.999999, Math.min(0.999999, recedingMS / C));
  const spread = distanceM > rangeM ? (rangeM / distanceM) ** 2 : 1;
  return Math.min(1, spread * ((1 - beta) / (1 + beta)));
}

/** A small deterministic hash of a string and a whole number, to a share in [0, 1) (the large hits' dice). */
export function seededShare(seed: string, index: number): number {
  let h = 2166136261 ^ index;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= index * 0x9e3779b1;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
