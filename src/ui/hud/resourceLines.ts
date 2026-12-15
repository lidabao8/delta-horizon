import { formatAntimatter } from '../../sim/math/antimatter';
import { formatMass } from '../format';
import type { ResourceLine } from './flightHud';

const HOUR_S = 3_600;
const DAY_S = 86_400;

/** One tank's stored mass and capacity, optionally tagged with its fuel: 'solid' for a solid motor, or a fusion fuel key. */
export interface FuelStore {
  readonly id: string;
  readonly fuel?: string;
  readonly nowKg: number;
  readonly maxKg: number;
}

export interface ResourceLinesInput {
  readonly tanks: readonly FuelStore[];
  readonly stagePropellantKg: number;
  readonly stagePropellantCapacityKg: number;
  readonly harvest: { readonly fuel: string; readonly kgS: number } | null;
  /** Total fusion fuel lost per day across all fusion tanks, in kg/day. */
  readonly boilOffKgPerDay: number;
  /** Whether the vessel carries any fusion tanks. */
  readonly hasFusionTanks: boolean;
  readonly power: { readonly chargeJ: number; readonly capacityJ: number } | null;
  readonly ablatorNowKg: number;
  readonly ablatorMaxKg: number;
}

/** Display label for a fusion fuel identifier. */
export function fusionFuelName(fuel: string): string {
  const key = fuel.toLowerCase();
  if (key === 'deuterium' || key === 'd') return 'Deuterium';
  if (key === 'helium3' || key === 'helium-3' || key === 'he3' || key === 'he-3') return 'Helium-3';
  return fuel.charAt(0).toUpperCase() + fuel.slice(1);
}

/** Formats a positive mass flow rate cleanly across small and large magnitudes. */
export function formatRateKg(kg: number): string {
  if (kg <= 0) return '0';
  if (kg < 0.01) return '<0.01';
  if (kg < 1) return kg.toFixed(2);
  if (kg < 100) return kg.toFixed(1);
  return Math.round(kg).toLocaleString('en-US');
}

/** Harvest rate in kg/h with the collected fuel name, e.g. "+12.4 kg/h Deuterium". */
export function harvestText(harvest: { readonly fuel: string; readonly kgS: number }): string {
  return `+${formatRateKg(harvest.kgS * HOUR_S)} kg/h ${fusionFuelName(harvest.fuel)}`;
}

/** Boil-off rate in kg/day lost, e.g. "-4.2 kg/day" or "0 kg/day". */
export function boilOffText(kgPerDay: number): string {
  if (kgPerDay <= 0) return '0 kg/day';
  return `-${formatRateKg(kgPerDay)} kg/day`;
}

/** Total fusion fuel boiled off per day (kg/day) from held tank masses and fractional boil-off rates (1/s). */
export function totalBoilOffKgPerDay(
  propellant: Readonly<Record<string, number>>,
  ratesPerS: ReadonlyMap<string, number>,
): number {
  let total = 0;
  for (const [id, ratePerS] of ratesPerS) {
    const heldKg = propellant[id] ?? 0;
    if (ratePerS > 0 && heldKg > 0) total += heldKg * ratePerS * DAY_S;
  }
  return total;
}

const FUSION_ORDER = ['Deuterium', 'Helium-3'] as const;

/** Builds the ordered lines for the Resources window: chemical propellant, deuterium, helium-3, harvest, boil-off, charge and ablator. */
export function buildResourceLines(input: ResourceLinesInput): ResourceLine[] {
  const lines: ResourceLine[] = [];
  let chemicalNowKg = 0;
  let chemicalMaxKg = 0;
  let solidNowKg = 0;
  let solidMaxKg = 0;
  let antimatterNowKg = 0;
  let antimatterMaxKg = 0;
  const fusionTotals = new Map<string, { nowKg: number; maxKg: number }>();

  for (const tank of input.tanks) {
    if (tank.maxKg <= 0) continue;
    if (tank.fuel === undefined) {
      chemicalNowKg += tank.nowKg;
      chemicalMaxKg += tank.maxKg;
      continue;
    }
    if (tank.fuel === 'solid') {
      solidNowKg += tank.nowKg;
      solidMaxKg += tank.maxKg;
      continue;
    }
    // Milestone A: Penning traps, shown in the unit that fits (ng to t).
    if (tank.fuel === 'antimatter') {
      antimatterNowKg += tank.nowKg;
      antimatterMaxKg += tank.maxKg;
      continue;
    }
    const label = fusionFuelName(tank.fuel);
    const entry = fusionTotals.get(label);
    if (entry) {
      entry.nowKg += tank.nowKg;
      entry.maxKg += tank.maxKg;
    } else {
      fusionTotals.set(label, { nowKg: tank.nowKg, maxKg: tank.maxKg });
    }
  }

  let totalPropellantMaxKg = chemicalMaxKg + solidMaxKg;
  if (chemicalMaxKg > 0) {
    lines.push({
      name: 'Propellant',
      now: chemicalNowKg,
      max: chemicalMaxKg,
      text: `${formatMass(chemicalNowKg)} / ${formatMass(chemicalMaxKg)}`,
    });
  }
  // Solid motors' fuel is its own (2026-12-04): listed apart from the liquid propellant.
  if (solidMaxKg > 0) {
    lines.push({
      name: 'Solid fuel',
      now: solidNowKg,
      max: solidMaxKg,
      text: `${formatMass(solidNowKg)} / ${formatMass(solidMaxKg)}`,
    });
  }
  if (antimatterMaxKg > 0) {
    lines.push({
      name: 'Antimatter',
      now: antimatterNowKg,
      max: antimatterMaxKg,
      text: `${formatAntimatter(antimatterNowKg)} / ${formatAntimatter(antimatterMaxKg)}`,
    });
  }

  const orderedFusionLabels = [
    ...FUSION_ORDER.filter((label) => fusionTotals.has(label)),
    ...[...fusionTotals.keys()].filter((label) => !(FUSION_ORDER as readonly string[]).includes(label)),
  ];
  let fusionNowKg = 0;
  for (const label of orderedFusionLabels) {
    const entry = fusionTotals.get(label);
    if (!entry) continue;
    totalPropellantMaxKg += entry.maxKg;
    fusionNowKg += entry.nowKg;
    lines.push({
      name: label,
      now: entry.nowKg,
      max: entry.maxKg,
      text: `${formatMass(entry.nowKg)} / ${formatMass(entry.maxKg)}`,
    });
  }

  if (totalPropellantMaxKg > 0 && input.stagePropellantCapacityKg > 0 && input.stagePropellantCapacityKg < totalPropellantMaxKg - 1e-6) {
    lines.push({
      name: 'Stage',
      now: input.stagePropellantKg,
      max: input.stagePropellantCapacityKg,
      text: `${formatMass(input.stagePropellantKg)} / ${formatMass(input.stagePropellantCapacityKg)}`,
    });
  }

  if (input.harvest && input.harvest.kgS > 0) {
    lines.push({
      name: 'Harvest',
      now: 0,
      max: 0,
      text: harvestText(input.harvest),
      kind: 'rate',
    });
  }

  if (input.hasFusionTanks && (input.boilOffKgPerDay > 0 || fusionNowKg > 0)) {
    lines.push({
      name: 'Boil-off',
      now: 0,
      max: 0,
      text: boilOffText(input.boilOffKgPerDay),
      kind: 'rate',
      warning: input.boilOffKgPerDay > 0,
    });
  }

  if (input.power && input.power.capacityJ > 0) {
    const kj = (j: number) => (j / 1000).toFixed(j >= 100_000 ? 0 : 1);
    lines.push({
      name: 'Charge',
      now: input.power.chargeJ,
      max: input.power.capacityJ,
      text: `${kj(input.power.chargeJ)} / ${kj(input.power.capacityJ)} kJ`,
    });
  }

  if (input.ablatorMaxKg > 0) {
    lines.push({
      name: 'Ablator',
      now: input.ablatorNowKg,
      max: input.ablatorMaxKg,
      text: `${formatMass(input.ablatorNowKg)} / ${formatMass(input.ablatorMaxKg)}`,
    });
  }

  return lines;
}
