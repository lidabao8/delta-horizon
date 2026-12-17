import type { Assembly, StackPart } from '../vessel/assemble';
import { isSideways, massParts } from '../vessel/assemble';
import { enclosedParts } from '../vessel/fairing';
import type { Tuning } from '../data/tuningSchema';
import { bodyStateAt, type Body } from '../bodies/system';
import type { Vec2 } from '../math/vec2';

/**
 * How hot a vessel's parts are (Milestone 10). Only parts the air has heated are listed; every other part sits at
 * the tuning file's equilibrium temperature. `timeS` is the world time of the last update, so a long gap (a rails warp
 * step, a vessel out of physics) is caught up in closed form on the next update: temperatures decay toward equilibrium
 * as `T = Teq + (T − Teq)·exp(−gap/τ)`, exact for any gap.
 */
export interface HeatState {
  readonly timeS: number;
  readonly tempsK: Readonly<Record<string, number>>;
  /** Ablator left in a heat shield that has begun to wear away, by part id; a shield not listed is full. */
  readonly ablatorKg: Readonly<Record<string, number>>;
}

type HeatTuning = NonNullable<Tuning['heat']>;

/** Heat flux into a part facing the air (W/m²): k·√ρ·v³·(v/vRef)^n (v is the speed through the air). The extra power of speed makes the fast returns from Lumen hot and orbital returns and ascents not. */
export const heatFluxWm2 = (heat: HeatTuning, densityKgM3: number, speedMS: number): number =>
  heat.fluxCoefficient * Math.sqrt(densityKgM3) * speedMS ** 3 * (speedMS / heat.referenceSpeedMS) ** heat.extraSpeedExponent;

/** The hottest a part can get before it is lost (K). */
export const maxTempK = (part: StackPart, heat: HeatTuning): number => part.def.maxTempK ?? heat.defaultMaxTempK;

/**
 * The parts the air meets first: the end of each column that faces the oncoming air (the top going nose-first, the
 * bottom going tail-first). Columns lying on their side take no heating here.
 */
export function leadingParts(assembly: Assembly, noseFirst: boolean): StackPart[] {
  const lead: StackPart[] = [];
  const enclosed = enclosedParts(assembly);
  for (const column of assembly.columns) {
    if (column.length === 0 || isSideways(column[0]!)) continue;
    // A turned column (a docked partner the other way up) meets the air with its other end.
    const top = column[0]!.reversed ? !noseFirst : noseFirst;
    const end = top ? column[0]! : column[column.length - 1]!;
    // A part inside a fairing is not met by the air: the fairing is (Milestone 10).
    lead.push(enclosed.get(end.instanceId) ?? end);
  }
  return lead;
}

/**
 * The heat (W) an engine's exhaust puts into `part` for a `share` of its plume (2026-12-17, the user: light parts grazed by a flame
 * must not heat in seconds): `watts`, held to what would take the part from equilibrium to its limit in `plumeFastestBurnS / share`.
 * Both are in proportion to the share, so the heat still grows smoothly with how much of the flame the part stops; the limit only
 * keeps a light part from flashing hot, and a heavy one heats exactly as before.
 */
export function plumeWatts(watts: number, share: number, part: StackPart, heat: HeatTuning): number {
  if (heat.plumeFastestBurnS === undefined) return watts;
  const heatCapacityJK = Math.max(part.dryMassKg, 1) * heat.specificHeatJKgK;
  return Math.min(watts, (share * (maxTempK(part, heat) - heat.equilibriumK) * heatCapacityJK) / heat.plumeFastestBurnS);
}

const faceAreaM2 = (diameterM: number): number => (Math.PI / 4) * diameterM * diameterM;

/** Heating (K/s) at which a part's cooling is about two thirds of the way from idle back to `coolingTimeS` (`partCoolingTimeS`). */
export const HEATED_RATE_KS = 0.02;

/**
 * The cooling time constant (s) of a part being heated at `riseKPerS` (2026-12-17): `idleCoolingTimeS` for a part nothing heats, so
 * leftover heat goes quickly, and `coolingTimeS` for a part under steady heating (re-entry, an engine, a star's beam, a hot surface),
 * so those balances are as before. The cooling rate blends smoothly between the two as `exp(−rate / HEATED_RATE_KS)`: no step.
 */
export function partCoolingTimeS(tuning: HeatTuning, riseKPerS: number): number {
  const idle = tuning.idleCoolingTimeS ?? tuning.coolingTimeS;
  const weight = Math.exp(-Math.max(0, riseKPerS) / HEATED_RATE_KS);
  return 1 / (1 / tuning.coolingTimeS + (1 / idle - 1 / tuning.coolingTimeS) * weight);
}

/**
 * Heat from the ground and sky on the side of a body facing its star (Milestone 11d: Ember), W/m² on every part. It is the
 * body's `surfaceHeat` flux times the cosine of the angle between the vessel's position and the star's direction (nothing on the
 * night side), fading to nothing `reachM` above the surface. Zero for a body without the field.
 */
export function surfaceHeatFluxWm2(body: Body, r: Vec2, altitudeM: number, timeS: number): number {
  const heat = body.surfaceHeat;
  if (!heat || altitudeM >= heat.reachM) return 0;
  const toStar = bodyStateAt(body, timeS).r;
  const starDistance = Math.hypot(toStar.x, toStar.y);
  const radius = Math.hypot(r.x, r.y);
  if (starDistance === 0 || radius === 0) return 0;
  const cosine = -(r.x * toStar.x + r.y * toStar.y) / (radius * starDistance);
  return cosine <= 0 ? 0 : heat.fluxWm2 * cosine * Math.max(0, 1 - altitudeM / heat.reachM);
}

/**
 * Warp catch-up for steady ambient heat (a constant `ambientWm2` on every part from `fromS` to `toS`): each part moves toward
 * its steady temperature `Teq + flux·A·τ/(m·c)` (τ from `partCoolingTimeS`) in closed form, exact for any gap, so a landed vessel under rails warp heats
 * (or a step of any length is taken at once). The parts' temperatures first cool to `fromS`.
 */
export function ambientCatchUp(
  heat: HeatState | undefined,
  fromS: number,
  toS: number,
  ambientWm2: number,
  assembly: Assembly,
  tuning: HeatTuning,
): HeatStepResult {
  const tempsK = heat ? cooledTo(heat, fromS, tuning) : {};
  let failedPartId: string | null = null;
  let peakFraction = 0;
  const next: Record<string, number> = {};
  for (const part of massParts(assembly)) {
    const start = tempsK[part.instanceId] ?? tuning.equilibriumK;
    const riseKPerS = (ambientWm2 * faceAreaM2(part.diameterM)) / (Math.max(part.dryMassKg, 1) * tuning.specificHeatJKgK);
    const tauS = partCoolingTimeS(tuning, riseKPerS);
    const steady = tuning.equilibriumK + riseKPerS * tauS;
    const kelvin = steady + (start - steady) * Math.exp(-Math.max(0, toS - fromS) / tauS);
    if (kelvin - tuning.equilibriumK > 1e-6) next[part.instanceId] = kelvin;
    const fraction = kelvin / maxTempK(part, tuning);
    if (fraction > peakFraction) peakFraction = fraction;
    if (fraction > 1 && failedPartId === null) failedPartId = part.instanceId;
  }
  return { heat: { timeS: toS, tempsK: next, ablatorKg: heat?.ablatorKg ?? {} }, failedPartId, peakFraction };
}

/** A shield's ablator when full (kg). */
export const fullAblatorKg = (part: StackPart): number => (part.def.heatShield ? part.def.heatShield.ablatorFraction * part.dryMassKg : 0);

/**
 * The part temperatures cooled to `timeS` (K), by part id: the closed-form decay of every hot part toward equilibrium over
 * the time since the last update, at the idle rate. Parts within a millionth of a kelvin of equilibrium are left out. The one place this is
 * worked out, for `stepHeat` and for the HUD, so the readout agrees with the sim after a landing or a rails warp.
 */
export function cooledTo(heat: HeatState, timeS: number, tuning: HeatTuning): Record<string, number> {
  const tempsK: Record<string, number> = {};
  // Nothing heats a part between updates, so it cools with the idle time constant (2026-12-17).
  const decay = Math.exp(-Math.max(0, timeS - heat.timeS) / (tuning.idleCoolingTimeS ?? tuning.coolingTimeS));
  for (const [id, kelvin] of Object.entries(heat.tempsK)) {
    const cooled = tuning.equilibriumK + (kelvin - tuning.equilibriumK) * decay;
    if (cooled - tuning.equilibriumK > 1e-6) tempsK[id] = cooled;
  }
  return tempsK;
}

export interface HeatStepResult {
  readonly heat: HeatState | undefined;
  /** The first part over its limit, or null. */
  readonly failedPartId: string | null;
  /** The hottest any part is, as a fraction of its own limit (0 when everything is cold). */
  readonly peakFraction: number;
}

/**
 * Advances the heat of a vessel to `timeS` (the end of a step of `dtS`): cools every hot part toward equilibrium over
 * the time since the last update, then heats the leading parts with `fluxWm2` (already scaled by the rules' heat
 * multiplier) for `dtS`. A heat shield with ablator left spends ablator instead of warming. Returns the same
 * `heat` object when nothing is hot and nothing is heating, so cold flights are untouched.
 */
export function stepHeat(
  heat: HeatState | undefined,
  timeS: number,
  dtS: number,
  leading: readonly StackPart[],
  fluxWm2: number,
  assembly: Assembly,
  tuning: HeatTuning,
  /** Heat (W) a burning engine puts into its own part, by part id (Milestone 10); absent when none burn. */
  engineWatts?: Readonly<Record<string, number>>,
  /** Heat (W/m²) on every part from the ground and sky (Milestone 11d); 0 almost everywhere. */
  ambientWm2 = 0,
  /**
   * 2026-12-17: a steady flux (W/m²) on every part that stands for heating that comes in pulses (a pulsar's beam averaged over its
   * turn): it adds no heat here, but parts under it cool at the slow, heated rate between pulses, as in the rails catch-up.
   */
  steadyWm2 = 0,
): HeatStepResult {
  if (!heat && fluxWm2 <= 0 && !engineWatts && ambientWm2 <= 0) return { heat: undefined, failedPartId: null, peakFraction: 0 };
  const tempsK = heat ? cooledTo(heat, timeS, tuning) : {};
  const ablatorKg: Record<string, number> = { ...(heat?.ablatorKg ?? {}) };
  // Each part's heating this step (K), added after its cooling over the step is worked out from how fast it is heated.
  const riseK: Record<string, number> = {};
  const add = (id: string, kelvin: number): void => {
    riseK[id] = (riseK[id] ?? 0) + kelvin;
  };
  if (fluxWm2 > 0) {
    for (const part of leading) {
      const powerW = fluxWm2 * faceAreaM2(part.diameterM);
      const shield = part.def.heatShield;
      const left = ablatorKg[part.instanceId] ?? fullAblatorKg(part);
      // However fast the entry, the air takes at least `fastestBurnS` to burn through a part or a shield's ablator.
      const fastest = tuning.fastestBurnS;
      if (shield && left > 0) {
        const spentKg = (powerW * dtS) / shield.ablationJPerKg;
        ablatorKg[part.instanceId] = Math.max(0, left - (fastest === undefined ? spentKg : Math.min(spentKg, (fullAblatorKg(part) * dtS) / fastest)));
      } else {
        const heatCapacityJK = Math.max(part.dryMassKg, 1) * tuning.specificHeatJKgK;
        const rise = (powerW * dtS) / heatCapacityJK;
        const capK = fastest === undefined ? Infinity : ((maxTempK(part, tuning) - tuning.equilibriumK) * dtS) / fastest;
        add(part.instanceId, Math.min(rise, capK));
      }
    }
  }
  if (ambientWm2 > 0) {
    for (const part of massParts(assembly)) {
      add(part.instanceId, (ambientWm2 * faceAreaM2(part.diameterM) * dtS) / (Math.max(part.dryMassKg, 1) * tuning.specificHeatJKgK));
    }
  }
  if (engineWatts) {
    for (const part of assembly.allParts) {
      const watts = engineWatts[part.instanceId];
      if (watts === undefined) continue;
      add(part.instanceId, (watts * dtS) / (Math.max(part.dryMassKg, 1) * tuning.specificHeatJKgK));
    }
  }
  // 2026-12-17: a part being heated cools more slowly over this step than the idle rate `cooledTo` used (`partCoolingTimeS`); a part
  // nothing heats keeps exactly what `cooledTo` gave, so the readout and the step agree.
  const idleS = tuning.idleCoolingTimeS ?? tuning.coolingTimeS;
  const steadyKPerS: Record<string, number> = {};
  if (steadyWm2 > 0) {
    for (const part of massParts(assembly)) {
      steadyKPerS[part.instanceId] = (steadyWm2 * faceAreaM2(part.diameterM)) / (Math.max(part.dryMassKg, 1) * tuning.specificHeatJKgK);
      riseK[part.instanceId] ??= 0;
    }
  }
  for (const [id, rise] of Object.entries(riseK)) {
    const cooled = tempsK[id];
    if (cooled === undefined && rise <= 0) continue;
    let kelvin = tuning.equilibriumK;
    if (cooled !== undefined) {
      // The share of the cooling `cooledTo` did that falls in this step (never more than the time since the last update).
      const stepS = heat ? Math.min(dtS, Math.max(0, timeS - heat.timeS)) : 0;
      const tauS = dtS > 0 ? partCoolingTimeS(tuning, Math.max(rise / dtS, steadyKPerS[id] ?? 0)) : idleS;
      kelvin += (cooled - tuning.equilibriumK) * Math.exp(stepS / idleS - stepS / tauS);
    }
    tempsK[id] = kelvin + rise;
  }
  let failedPartId: string | null = null;
  let peakFraction = 0;
  for (const part of massParts(assembly)) {
    const kelvin = tempsK[part.instanceId];
    if (kelvin === undefined) continue;
    const fraction = kelvin / maxTempK(part, tuning);
    if (fraction > peakFraction) peakFraction = fraction;
    if (fraction > 1 && failedPartId === null) failedPartId = part.instanceId;
  }
  const hot = Object.keys(tempsK).length > 0 || Object.keys(ablatorKg).length > 0;
  return { heat: hot ? { timeS, tempsK, ablatorKg } : undefined, failedPartId, peakFraction };
}

/**
 * How long until a constant `ambientWm2` on every part from `nowS` first takes a part over its limit, in seconds (Infinity when none ever
 * does): the closed form of `ambientCatchUp`, `τ·ln((Tss − T0)/(Tss − limit))` for each part whose steady temperature `Tss` is above its limit.
 */
export function ambientTimeToFailureS(heat: HeatState | undefined, nowS: number, ambientWm2: number, assembly: Assembly, tuning: HeatTuning): number {
  const tempsK = heat ? cooledTo(heat, nowS, tuning) : {};
  let soonest = Infinity;
  for (const part of massParts(assembly)) {
    const start = tempsK[part.instanceId] ?? tuning.equilibriumK;
    const riseKPerS = (ambientWm2 * faceAreaM2(part.diameterM)) / (Math.max(part.dryMassKg, 1) * tuning.specificHeatJKgK);
    const tauS = partCoolingTimeS(tuning, riseKPerS);
    const steady = tuning.equilibriumK + riseKPerS * tauS;
    const limit = maxTempK(part, tuning);
    if (steady <= limit) continue;
    if (start >= limit) return 0;
    soonest = Math.min(soonest, tauS * Math.log((steady - start) / (steady - limit)));
  }
  return soonest;
}
