/**
 * Milestone A: the small formulas of antimatter, kept in one place so the sim, the warp catch-up and the panels agree.
 * See `docs/milestone-a.md` sections 1.2 and 1.5.
 */

/** Seconds in a day of ship time: a ring's `kgPerDay` and a plant's daily burn are per this many seconds. */
export const DAY_S = 86_400;

/** The figures of a failed trap's blast (the tuning file's `antimatter` block). */
export interface BlastTuning {
  readonly blastRadiusPerCbrtKgM: number;
  readonly blastMaxRadiusM: number;
}

/** How far a blast of `kg` of antimatter reaches (m): `blastRadiusPerCbrtKgM` × kg^(1/3), at most `blastMaxRadiusM`. Zero for nothing. */
export function blastRadiusM(kg: number, tuning: BlastTuning): number {
  if (!(kg > 0)) return 0;
  return Math.min(tuning.blastMaxRadiusM, tuning.blastRadiusPerCbrtKgM * Math.cbrt(kg));
}

/**
 * How long `amount` lasts when it falls at `rate` per second: Infinity when it does not fall, 0 when it is already gone.
 * Every catch-up moment in Milestone A (fuel out, traps full, charge at zero) is one of these.
 */
export function timeUntilEmptyS(amount: number, rate: number): number {
  if (!(amount > 0)) return 0;
  if (!(rate > 0)) return Infinity;
  return amount / rate;
}

/** The units antimatter is shown in, smallest first: each is 1,000 times the last. */
const UNITS: readonly { readonly kg: number; readonly name: string }[] = [
  { kg: 1e-12, name: 'ng' },
  { kg: 1e-9, name: 'µg' },
  { kg: 1e-6, name: 'mg' },
  { kg: 1e-3, name: 'g' },
  { kg: 1, name: 'kg' },
  { kg: 1e3, name: 't' },
];

/**
 * An amount of antimatter in the largest unit it fills at least once, with three significant figures: "0 ng", "3.20 g",
 * "12.5 kg", "314 t". Anything under a nanogram shows in ng with the same figures.
 */
export function formatAntimatter(kg: number): string {
  if (!(kg > 0)) return '0 ng';
  let unit = UNITS[0]!;
  for (const candidate of UNITS) if (kg >= candidate.kg * (1 - 1e-9)) unit = candidate;
  const value = kg / unit.kg;
  const text = value >= 100 ? Math.round(value).toLocaleString('en-US') : value >= 10 ? value.toFixed(1) : value.toFixed(2);
  return `${text} ${unit.name}`;
}
