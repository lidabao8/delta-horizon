import { airAt } from '../bodies/atmosphere';
import { carriesTraps, trapDrawW } from './annihilation';
import { carriesMachines } from './antimatterUpkeep';
import { getBody } from '../bodies/system';
import { TWO_PI } from '../math/angles';
import { vlen } from '../math/vec2';
import { extendedSet, powerSummary, tankParts, type PowerSummary } from '../power/summary';
import { sunlightAt } from '../power/sunlight';
import type { Assembly } from '../vessel/assemble';
import { vesselAssembly } from '../vessel/merged';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import type { VesselState, WorldState } from './state';
import { spanClockRate } from './shipClock';

/**
 * Charge (Milestone 9). A vessel's batteries hold `chargeJ` (absent: full). Over any stretch of time the pool gains what the
 * panels make and the fuel cells add, and loses what the probe core draws, clamped between empty and the batteries' capacity.
 *
 * Warp catch-up (the rule every time-dependent system defines): one step of physics samples the sun once; a rails-warp tick
 * samples the vessel's own path 24 times over the tick (or over its last orbit, or turn of its world, when the tick is longer)
 * and uses the mean light, so a tick of any length is one closed-form step. A battery too small to bridge a shadow is then
 * carried by the orbit average under rails warp, and shown honestly (the probe goes dark in the shadow) in physics.
 */

/** A step of physics is this short or shorter: one sample at its end is enough. */
const SINGLE_SAMPLE_S = 0.1;

/** The charge a vessel holds now: absent means full, and a vessel that has lost batteries cannot hold more than they do. */
export const chargeOf = (vessel: Pick<VesselState, 'chargeJ'>, capacityJ: number): number => (vessel.chargeJ === undefined ? capacityJ : Math.min(vessel.chargeJ, capacityJ));

/** A probe with every command part uncrewed and no charge: its wheels, SAS and RCS are off. Never true of a vessel with a capsule. */
export function controlLost(vessel: VesselState, assembly: Assembly): boolean {
  if (vessel.isDebris) return false;
  const summary = powerSummary(assembly);
  return summary.probeOnly && chargeOf(vessel, summary.capacityJ) <= 0;
}

/** Whether a vessel's radio works: it has charge (a vessel with a capsule always does). */
export function radioWorks(vessel: VesselState, assembly: Assembly): boolean {
  const summary = powerSummary(assembly, extendedSet(vessel.panels));
  return summary.antennaRangeM > 0 && (!summary.probeOnly || chargeOf(vessel, summary.capacityJ) > 0);
}

/** The period of one pass over the sky the sun samples span: a closed orbit's, or a world's turn for a vessel standing on it. 0 when there is none. */
function cycleS(vessel: VesselState, sim: SimContext): number {
  const body = getBody(sim.bodies, vessel.bodyId);
  if (vessel.motion.kind === 'landed') return body.rotationRateRadS === 0 ? 0 : TWO_PI / Math.abs(body.rotationRateRadS);
  const { r, v } = vessel.motion.kind === 'rails' ? { r: vessel.motion.r0, v: vessel.motion.v0 } : { r: vessel.motion.r, v: vessel.motion.v };
  const energy = (v.x * v.x + v.y * v.y) / 2 - body.mu / vlen(r);
  if (energy >= 0) return 0;
  const a = -body.mu / (2 * energy);
  return TWO_PI * Math.sqrt((a * a * a) / body.mu);
}

/** The mean of (light × flux) over a stretch of time, and whether the vessel is in vacuum (a deployable array is out). */
function meanLight(vessel: VesselState, fromS: number, toS: number, sim: SimContext, referenceM: number, samples: number): { readonly light: number; readonly vacuum: boolean } {
  const body = getBody(sim.bodies, vessel.bodyId);
  const at = (timeS: number): { light: number; vacuum: boolean } => {
    const { r } = vesselKinematics(vessel, timeS, sim);
    const sun = sunlightAt(sim.bodies, vessel.bodyId, r, timeS, referenceM);
    return { light: sun.lit ? sun.flux : 0, vacuum: airAt(body, vlen(r) - body.radiusM).densityKgM3 === 0 };
  };
  if (toS - fromS <= SINGLE_SAMPLE_S) return at(toS);
  // A long tick: sample one cycle of the vessel's path, ending at the end of the tick.
  const cycle = cycleS(vessel, sim);
  const span = cycle > 0 && toS - fromS > cycle ? cycle : toS - fromS;
  const start = toS - span;
  let total = 0;
  let vacuum = true;
  for (let i = 0; i < samples; i += 1) {
    const sample = at(start + ((i + 0.5) * span) / samples);
    total += sample.light;
    if (!sample.vacuum) vacuum = false;
  }
  return { light: total / samples, vacuum };
}

/** The propellant left in the vessel's tanks, in the order a fuel cell draws on them, as [part id, kg]. */
function burnFrom(assembly: Assembly, propellant: Readonly<Record<string, number>>, kg: number): { propellant: Record<string, number>; burnedKg: number } {
  const next = { ...propellant };
  let left = kg;
  for (const tank of tankParts(assembly)) {
    if (left <= 0) break;
    const have = next[tank.instanceId] ?? 0;
    if (have <= 0) continue;
    const take = Math.min(have, left);
    next[tank.instanceId] = have - take;
    left -= take;
  }
  return { propellant: next, burnedKg: kg - left };
}

/**
 * The vessel with its charge (and, for a fuel cell, its propellant) brought from time `fromS` to `toS`. Returns the vessel itself when
 * nothing changes (a vessel with no power parts, or one whose batteries stay full), so such vessels are untouched bit for bit.
 * Its position and motion are those it has now, used for the whole stretch (a rails vessel's path is followed; a flying one's step is
 * too short to matter).
 */
export function advanceCharge(
  vessel: VesselState,
  assembly: Assembly,
  fromS: number,
  toS: number,
  sim: SimContext,
  /** What burning electric engines draw over the stretch (W) (Milestone 12t): only a step of physics passes it; engines never burn on rails. */
  engineDrawW = 0,
  /** Milestone R: the vessel's clock rate dτ/dt over the stretch; below 1 only above the relativity threshold. Charge runs on ship time. */
  clockRate = 1,
): VesselState {
  const power = sim.catalog.tuning.power;
  if (!power || vessel.isDebris || toS <= fromS) return vessel;
  const summary: PowerSummary = powerSummary(assembly, extendedSet(vessel.panels));
  const generates = summary.solarFixedW > 0 || summary.solarArrayW > 0 || summary.fuelW > 0 || summary.generatorW > 0;
  if (!generates && summary.baseDrawW === 0 && summary.sasDrawW === 0 && engineDrawW === 0) return vessel;
  const capacityJ = summary.capacityJ;
  const startJ = chargeOf(vessel, capacityJ);
  // The wheels draw only where something steers: a vessel in flight with SAS on, steering, or translating (never on rails).
  const steering = vessel.motion.kind === 'physics' && (vessel.sasMode !== 'off' || vessel.steer !== 0 || vessel.translate.along !== 0 || vessel.translate.across !== 0);
  // A probe with no charge has no wheels running, so they cost nothing: the sun can bring it back (its SAS is turned off when it goes dark).
  const drawW = summary.baseDrawW + (steering && !(summary.probeOnly && startJ <= 0) ? summary.sasDrawW : 0) + engineDrawW;
  if (drawW === 0 && startJ >= capacityJ) return vessel;

  // Milestone R: power is made and used over the crew's time; the sunlight is still looked up at home times.
  const dtS = clockRate < 1 ? (toS - fromS) * clockRate : toS - fromS;
  const sun = summary.solarFixedW > 0 || summary.solarArrayW > 0 ? meanLight(vessel, fromS, toS, sim, power.solarReferenceDistanceM, power.sunSamples) : { light: 0, vacuum: false };
  // RTGs and reactors (Milestone 12t) need no sun: their output is a constant of the design.
  const solarW = (summary.solarFixedW + (sun.vacuum ? summary.solarArrayW : 0)) * sun.light + summary.generatorW;

  // A fuel cell covers what the panels do not, up to its output and while it has propellant.
  let fuelJ = 0;
  let propellant = vessel.propellant;
  const deficitW = Math.max(0, drawW - solarW);
  if (summary.fuelW > 0 && deficitW > 0) {
    const outputW = Math.min(summary.fuelW, deficitW);
    const wantKg = (outputW / summary.fuelW) * summary.fuelKgPerS * dtS;
    const burned = burnFrom(assembly, vessel.propellant, wantKg);
    if (burned.burnedKg > 0) {
      fuelJ = outputW * dtS * (burned.burnedKg / wantKg);
      propellant = burned.propellant;
    }
  }

  const endJ = Math.min(capacityJ, Math.max(0, startJ + (solarW - drawW) * dtS + fuelJ));
  if (endJ === startJ && propellant === vessel.propellant) return vessel;
  const { chargeJ: _old, ...rest } = vessel;
  const full = endJ >= capacityJ;
  return { ...rest, ...(propellant === vessel.propellant ? {} : { propellant }), ...(full ? {} : { chargeJ: endJ }) };
}

/**
 * Brings every vessel's charge up to `after`'s time across a rails-warp tick that started at `before`'s: each vessel is followed along
 * the path it had at the start of the tick (so a sphere-of-influence change at the end of the tick does not bend it), and its charge and
 * propellant are copied to the vessel `after` holds.
 */
export function catchUpCharge(before: WorldState, after: WorldState, sim: SimContext): WorldState {
  if (after.timeS <= before.timeS) return after;
  let vessels: VesselState[] | null = null;
  after.vessels.forEach((vessel, index) => {
    const old = before.vessels.find((candidate) => candidate.id === vessel.id);
    if (!old) return;
    // Milestone A: a vessel with traps or machines is followed by `catchUpAntimatter`, its charge included.
    if (carriesTraps(old, sim) || carriesMachines(old, sim)) return;
    // Milestone R: over its own clock's span, from the lag it gained this tick (1 below the threshold).
    const rate = spanClockRate(old, vessel, after.timeS - before.timeS);
    const moved = advanceCharge(old, vesselAssembly(old, sim.catalog), before.timeS, after.timeS, sim, 0, rate);
    if (moved === old) return;
    const { chargeJ: _old, ...rest } = vessel;
    vessels ??= [...after.vessels];
    vessels[index] = { ...rest, ...(moved.propellant === old.propellant ? {} : { propellant: moved.propellant }), ...(moved.chargeJ === undefined ? {} : { chargeJ: moved.chargeJ }) };
  });
  return vessels ? { ...after, vessels } : after;
}

/** The most charge a vessel's batteries hold (J), docked partners included. */
export const capacityOf = (vessel: VesselState, sim: Pick<SimContext, 'catalog'>): number => powerSummary(vesselAssembly(vessel, sim.catalog)).capacityJ;

/**
 * The pieces a vessel splits into (Milestone 9): the charge is shared out by battery capacity, each piece getting the same fraction
 * of its batteries that the whole vessel had (a piece with no battery gets none), so splitting creates no energy. A vessel whose
 * batteries were full gives full pieces (no field), as ever.
 */
export function shareCharge(parent: VesselState, pieces: readonly VesselState[], sim: Pick<SimContext, 'catalog'>): VesselState[] {
  if (parent.chargeJ === undefined) return pieces.map((piece) => (piece.chargeJ === undefined ? piece : withoutCharge(piece)));
  const fraction = Math.min(1, parent.chargeJ / Math.max(capacityOf(parent, sim), 1e-9));
  return pieces.map((piece) => {
    const capacityJ = capacityOf(piece, sim);
    const chargeJ = fraction * capacityJ;
    return fraction >= 1 || capacityJ === 0 ? withoutCharge(piece) : { ...piece, chargeJ };
  });
}

const withoutCharge = (vessel: VesselState): VesselState => {
  const { chargeJ: _charge, ...rest } = vessel;
  return rest;
};

/**
 * A vessel that has just docked (Milestone 9): its batteries and its partner's are one pool, holding what both held, clamped to what
 * they hold together. Nothing is added when both were full.
 */
export function poolCharge(merged: VesselState, host: VesselState, partner: VesselState, sim: Pick<SimContext, 'catalog'>): VesselState {
  if (host.chargeJ === undefined && partner.chargeJ === undefined) return merged.chargeJ === undefined ? merged : withoutCharge(merged);
  const total = chargeOf(host, capacityOf(host, sim)) + chargeOf(partner, capacityOf(partner, sim));
  const capacityJ = capacityOf(merged, sim);
  return total >= capacityJ ? withoutCharge(merged) : { ...merged, chargeJ: total };
}

/** What the HUD shows of a vessel's electricity (Milestone 9); null for a vessel that neither makes nor spends any (a capsule with its battery only). */
export interface PowerReadout {
  readonly chargeJ: number;
  readonly capacityJ: number;
  /** 0 to 1. */
  readonly fraction: number;
  /** Power in now (panels and fuel cells) and out now, in watts; net is their difference (the battery's rate). */
  readonly generationW: number;
  readonly drawW: number;
  readonly netW: number;
  /** In sunlight or in a shadow, or null with no panels to ask. */
  readonly sun: 'sunlit' | 'shadow' | null;
  /** How strong the light is here against the home world's (1 at Cradle). */
  readonly flux: number;
  /** A probe with no charge: it cannot steer or send. */
  readonly dark: boolean;
  /** Seconds the battery lasts at the present net rate, or null when it is not falling. */
  readonly emptyInS: number | null;
}

export function powerReadout(
  vessel: VesselState,
  timeS: number,
  sim: SimContext,
  /** What burning electric engines draw now (W) (Milestone 12t). */
  engineDrawW = 0,
): PowerReadout | null {
  const power = sim.catalog.tuning.power;
  if (!power || vessel.isDebris) return null;
  const assembly = vesselAssembly(vessel, sim.catalog);
  const summary = powerSummary(assembly, extendedSet(vessel.panels));
  const solarParts = summary.solarFixedW > 0 || summary.solarArrayW > 0;
  // A vessel that neither makes nor spends charge has nothing to show (a capsule with its battery only); electric engines, RTGs,
  // reactors and reaction wheels (Milestone 12t) count as making or spending it.
  // Milestone A: filled Penning traps draw too.
  const trapW = trapDrawW(vessel, assembly);
  if (!solarParts && summary.fuelW === 0 && !summary.probeOnly && summary.generatorW === 0 && !summary.electric && summary.sasDrawW === 0 && trapW === 0) return null;
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r } = vesselKinematics(vessel, timeS, sim);
  const sun = sunlightAt(sim.bodies, vessel.bodyId, r, timeS, power.solarReferenceDistanceM);
  const vacuum = airAt(body, vlen(r) - body.radiusM).densityKgM3 === 0;
  const light = sun.lit ? sun.flux : 0;
  const solarW = (summary.solarFixedW + (vacuum ? summary.solarArrayW : 0)) * light + summary.generatorW;
  const steering = vessel.motion.kind === 'physics' && (vessel.sasMode !== 'off' || vessel.steer !== 0 || vessel.translate.along !== 0 || vessel.translate.across !== 0);
  const chargeJ = chargeOf(vessel, summary.capacityJ);
  const drawW = summary.baseDrawW + (steering && !(summary.probeOnly && chargeJ <= 0) ? summary.sasDrawW : 0) + engineDrawW + trapW;
  const fuelW = summary.fuelW > 0 && Object.values(vessel.propellant).some((kg) => kg > 0) ? Math.min(summary.fuelW, Math.max(0, drawW - solarW)) : 0;
  const generationW = solarW + fuelW;
  const netW = generationW - drawW;
  return {
    chargeJ,
    capacityJ: summary.capacityJ,
    fraction: summary.capacityJ > 0 ? chargeJ / summary.capacityJ : 0,
    generationW,
    drawW,
    netW,
    sun: solarParts ? (sun.lit ? 'sunlit' : 'shadow') : null,
    flux: sun.flux,
    dark: summary.probeOnly && chargeJ <= 0,
    emptyInS: netW < 0 && chargeJ > 0 ? chargeJ / -netW : null,
  };
}
