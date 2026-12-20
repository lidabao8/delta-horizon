/**
 * Number formatting for readouts. Every value is shown with its unit, and
 * digits are grouped with thin commas so long numbers stay readable.
 */

import { LIGHT_YEAR_M } from '../sim/math/units';

const grouped = (value: number, decimals: number): string =>
  value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });


/** A distance in metres: "12.4 m", "850 m", "12.35 km", "1,234.5 km", "11,500 km"; from 0.01 light-years up, "0.42 ly". */
export function formatDistance(meters: number): string {
  const size = Math.abs(meters);
  if (size >= 0.01 * LIGHT_YEAR_M) {
    const ly = meters / LIGHT_YEAR_M;
    return `${grouped(ly, Math.abs(ly) < 10 ? 2 : Math.abs(ly) < 1000 ? 1 : 0)} ly`;
  }
  if (size < 100) return `${grouped(meters, 1)} m`;
  if (size < 1000) return `${grouped(meters, 0)} m`;
  if (size < 100_000) return `${grouped(meters / 1000, 2)} km`;
  if (size < 10_000_000) return `${grouped(meters / 1000, 1)} km`;
  return `${grouped(meters / 1000, 0)} km`;
}

/** A speed in m/s: "0.0 m/s", "186.2 m/s", "2,362 m/s". */
export function formatSpeed(metersPerSecond: number): string {
  const decimals = Math.abs(metersPerSecond) < 1000 ? 1 : 0;
  // Avoid showing "-0.0".
  const value = Math.abs(metersPerSecond) < 0.05 ? 0 : metersPerSecond;
  return `${grouped(value, decimals)} m/s`;
}

/** A mass in kilograms: "845 kg", "25.02 t". */
export function formatMass(kilograms: number): string {
  return Math.abs(kilograms) < 1000 ? `${grouped(kilograms, 0)} kg` : `${grouped(kilograms / 1000, 2)} t`;
}

/** A fraction as a whole percentage: "69%". */
export const formatPercent = (fraction: number): string => `${Math.round(fraction * 100)}%`;

const two = (value: number): string => String(value).padStart(2, '0');

/** A duration as h:mm:ss, with hours growing as large as needed: "00:01:23", "125:00:07". */
/** A game day, as the date shows it: one turn of the home world, Cradle (6 hours: `rotationPeriodS` in data/bodies.json, checked by a test). A Cradle year is about 464 of them, a transfer to Rust about 328 (82 days of 24 hours). */
export const GAME_DAY_S = 21_600;

/** A Cradle year in game days (Milestone N): Cradle's orbit takes about 464 of them. */
export const GAME_YEAR_DAYS = 464;

/**
 * Past a thousand hours (a transfer between planets is months) a duration counts game days: "324d 04:00:00". Past a Cradle year
 * (Milestone N: the trips between the stars) it counts years and days: "12 y 140 d".
 */
export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const days = Math.floor(whole / GAME_DAY_S);
  if (days >= GAME_YEAR_DAYS) return `${grouped(Math.floor(days / GAME_YEAR_DAYS), 0)} y ${days % GAME_YEAR_DAYS} d`;
  if (whole >= 1000 * 3600) return `${grouped(Math.floor(whole / GAME_DAY_S), 0)}d ${formatClock(whole % GAME_DAY_S)}`;
  return `${two(Math.floor(whole / 3600))}:${two(Math.floor(whole / 60) % 60)}:${two(whole % 60)}`;
}

/**
 * A span of time in words, its two largest units in game days and years (2026-12-20, the crew age): "2 y 41 d", "41 d 3 h",
 * "3 h 12 min", "12 min 5 s", "5 s".
 */
export function formatSpan(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const days = Math.floor(whole / GAME_DAY_S);
  if (days >= GAME_YEAR_DAYS) return `${grouped(Math.floor(days / GAME_YEAR_DAYS), 0)} y ${days % GAME_YEAR_DAYS} d`;
  const hours = Math.floor((whole % GAME_DAY_S) / 3600);
  if (days > 0) return `${days} d ${hours} h`;
  const minutes = Math.floor((whole % 3600) / 60);
  if (whole >= 3600) return `${hours} h ${minutes} min`;
  if (whole >= 60) return `${minutes} min ${whole % 60} s`;
  return `${whole} s`;
}

/** Mission time since lift-off: "T+ 00:01:23", or "T− --:--:--" before launch. */
export const formatMissionTime = (seconds: number | null): string =>
  seconds === null ? 'T− --:--:--' : `T+ ${formatClock(seconds)}`;

/** The game date: a day number, counting from 1, and the time of day. */
export function formatGameDate(timeS: number, dayLengthS: number): string {
  const day = Math.floor(timeS / dayLengthS);
  return `Day ${grouped(day + 1, 0)}  ${formatClock(timeS - day * dayLengthS)}`;
}

/** Funds, rounded to whole units: "₣12,500". */
export const formatFunds = (funds: number): string => `₣${Math.round(funds).toLocaleString('en-US')}`;

/** Science, to one decimal place when it has a fraction: "12 science", "4.5 science". */
export const formatScience = (science: number): string => {
  const rounded = Math.round(science * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} science`;
};

/** A power in W, kW, MW or GW, to three figures (Milestone A): "100 W", "1.00 kW", "250 MW", "1.00 GW". */
export function formatPower(watts: number): string {
  const units: readonly [number, string][] = [
    [1e9, 'GW'],
    [1e6, 'MW'],
    [1e3, 'kW'],
  ];
  const abs = Math.abs(watts);
  for (const [size, unit] of units) if (abs >= size) return `${(watts / size).toPrecision(3)} ${unit}`;
  return `${Math.round(watts)} W`;
}
