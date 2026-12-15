/**
 * Records (Milestone UX): bests kept for the whole game. Deliberately not part of `WorldState` (they would change every golden
 * record and need a warp rule): the app updates them from the flown vessel's readouts, and the save keeps them beside the world.
 */
export interface GameRecords {
  /** Highest altitude reached above each body (m), by body id. */
  readonly highestM: Readonly<Record<string, number>>;
  /** Fastest orbital speed around each body (m/s), by body id. */
  readonly fastestMS: Readonly<Record<string, number>>;
  /** Farthest any flown vessel has been from the home world's centre (m). */
  readonly farthestFromHomeM: number;
  /** Longest mission time of a flown vessel (s). */
  readonly longestFlightS: number;
  /** Landings on each body, by body id. */
  readonly landings: Readonly<Record<string, number>>;
  /** Shortest time from launch to entering each gas giant's sphere of influence (s), by body id. */
  readonly fastestTripS?: Readonly<Record<string, number>>;
  /** Milestone A (format 29): all the antimatter the game's rings have made (kg). Absent: none. */
  readonly antimatterMadeKg?: number;
  /** Milestone A: the game time when the antimatter made first passed 1 ng, 1 g and 1 t (s). */
  readonly firstAntimatterS?: Readonly<Partial<Record<AntimatterMark, number>>>;
  /** Milestone A: the first flown arrival in another star's system with real propellant: ship and home time since launch (s). */
  readonly firstStarTrip?: { readonly starId: string; readonly shipS: number; readonly homeS: number };
  /** Milestone I (format 30): the first such arrival by a vessel carrying a ramjet. Absent: none yet. */
  readonly firstRamjetTrip?: { readonly starId: string; readonly shipS: number; readonly homeS: number };
  /** Milestone I (format 30): the first such arrival by a vessel carrying a light sail. Absent: none yet. */
  readonly firstSailTrip?: { readonly starId: string; readonly shipS: number; readonly homeS: number };
  /** Milestone T (format 31): the first flown vessel into the Twins' system (Kindle's sphere), ship and home time since launch (s). */
  readonly firstTwins?: { readonly shipS: number; readonly homeS: number };
  /** Milestone T (format 31): the first flown vessel into Lantern's sphere. */
  readonly firstLantern?: { readonly shipS: number; readonly homeS: number };
  /** Milestone T (format 31): the first flown vessel into the Maw's sphere. */
  readonly firstMaw?: { readonly shipS: number; readonly homeS: number };
  /** Milestone T (format 31): the closest a flown vessel has been to the Maw's centre, in horizon radii. Absent: never there. */
  readonly closestMawRatio?: number;
  /** Milestone T (format 31): the most a flown crewed vessel's clock has fallen behind home time (s). Absent: none yet. */
  readonly largestClockGapS?: number;
}

/** Milestone T: the targets whose first visit is kept, by the body whose sphere a vessel enters to get there. */
export const FIRST_VISITS = { kindle: 'firstTwins', lantern: 'firstLantern', maw: 'firstMaw' } as const;
type FirstVisit = (typeof FIRST_VISITS)[keyof typeof FIRST_VISITS];
const VISIT_WORDS: Readonly<Record<FirstVisit, string>> = { firstTwins: 'the Twins', firstLantern: 'Lantern', firstMaw: 'the Maw' };

/** The amounts of antimatter made that the records mark the first time (kg). */
export const ANTIMATTER_MARKS = { ng: 1e-12, g: 1e-3, t: 1000 } as const;
export type AntimatterMark = keyof typeof ANTIMATTER_MARKS;
const MARK_WORDS: Readonly<Record<AntimatterMark, string>> = { ng: 'nanogram', g: 'gram', t: 'ton' };

export const emptyRecords = (): GameRecords => ({ highestM: {}, fastestMS: {}, farthestFromHomeM: 0, longestFlightS: 0, landings: {}, fastestTripS: {} });

/** What the flown vessel is doing now, for the records. */
export interface RecordSample {
  readonly bodyId: string;
  readonly altitudeM: number;
  readonly orbitalSpeedMS: number;
  readonly fromHomeM: number;
  readonly missionTimeS: number | null;
  /** Milestone T: distance from the Maw's centre in horizon radii, when the vessel is in its sphere. */
  readonly mawRatio?: number | null;
  /** Milestone T: how far the vessel's clock is behind home time (s), when it carries crew. */
  readonly clockGapS?: number | null;
}

/** The records with the sample counted; the same object when nothing is beaten, so callers can tell. */
export function withSample(records: GameRecords, sample: RecordSample): GameRecords {
  const high = Math.max(records.highestM[sample.bodyId] ?? 0, sample.altitudeM);
  const fast = Math.max(records.fastestMS[sample.bodyId] ?? 0, sample.orbitalSpeedMS);
  const far = Math.max(records.farthestFromHomeM, sample.fromHomeM);
  const long = Math.max(records.longestFlightS, sample.missionTimeS ?? 0);
  const ratio = sample.mawRatio;
  const closer = ratio !== undefined && ratio !== null && Number.isFinite(ratio) && ratio > 0 && !(ratio >= (records.closestMawRatio ?? Infinity));
  const gap = sample.clockGapS;
  const wider = gap !== undefined && gap !== null && Number.isFinite(gap) && gap > (records.largestClockGapS ?? 0);
  if (!closer && !wider && high === (records.highestM[sample.bodyId] ?? 0) && fast === (records.fastestMS[sample.bodyId] ?? 0) && far === records.farthestFromHomeM && long === records.longestFlightS) return records;
  return {
    ...records,
    ...(closer ? { closestMawRatio: ratio! } : {}),
    ...(wider ? { largestClockGapS: gap! } : {}),
    highestM: high > (records.highestM[sample.bodyId] ?? 0) ? { ...records.highestM, [sample.bodyId]: high } : records.highestM,
    fastestMS: fast > (records.fastestMS[sample.bodyId] ?? 0) ? { ...records.fastestMS, [sample.bodyId]: fast } : records.fastestMS,
    farthestFromHomeM: far,
    longestFlightS: long,
  };
}

export const withLanding = (records: GameRecords, bodyId: string): GameRecords => ({ ...records, landings: { ...records.landings, [bodyId]: (records.landings[bodyId] ?? 0) + 1 } });

/**
 * Records a trip time from launch to entering `bodyId`'s sphere of influence.
 * Keeps the shortest positive time; returns the same object when the trip is invalid or does not beat the standing record.
 */
export function withFastestTrip(records: GameRecords, bodyId: string, missionTimeS: number | null): GameRecords {
  if (missionTimeS === null || !Number.isFinite(missionTimeS) || missionTimeS <= 0) return records;
  const best = records.fastestTripS?.[bodyId];
  if (best !== undefined && missionTimeS >= best) return records;
  return {
    ...records,
    fastestTripS: { ...(records.fastestTripS ?? {}), [bodyId]: missionTimeS },
  };
}

/**
 * Updates fastest-trip records when a flown vessel crosses from another body's SOI into a gas giant's SOI.
 * Ignores vessels spawned inside the giant's SOI (`prevBodyId === null` or `prevBodyId === bodyId`) and non-giants.
 */
export function withGiantArrival(
  records: GameRecords,
  prevBodyId: string | null,
  bodyId: string,
  isGasGiant: boolean,
  missionTimeS: number | null,
): GameRecords {
  if (!isGasGiant || prevBodyId === null || prevBodyId === bodyId) return records;
  return withFastestTrip(records, bodyId, missionTimeS);
}

/**
 * The records `after` beats in `before`, in words (2026-12-01), for the flight report. Only records that already stood
 * count (a first altitude above a new body is a first, not a record). Distances in km, speeds in m/s.
 */
export function recordsBeaten(before: GameRecords | null, after: GameRecords, bodyName: (id: string) => string): string[] {
  if (!before) return [];
  const out: string[] = [];
  const km = (m: number): string => `${(m / 1000).toLocaleString('en-US', { maximumFractionDigits: m < 100_000 ? 1 : 0 })} km`;
  const ms = (v: number): string => `${Math.round(v).toLocaleString('en-US')} m/s`;
  const duration = (s: number): string => {
    if (s >= 86_400) return `${(s / 86_400).toFixed(1)} d`;
    if (s >= 3600) return `${(s / 3600).toFixed(1)} h`;
    return `${Math.round(s / 60)} min`;
  };
  for (const [bodyId, value] of Object.entries(after.highestM)) {
    const old = before.highestM[bodyId] ?? 0;
    if (old > 0 && value > old * 1.001) out.push(`Record: highest above ${bodyName(bodyId)}, ${km(value)} (was ${km(old)})`);
  }
  for (const [bodyId, value] of Object.entries(after.fastestMS)) {
    const old = before.fastestMS[bodyId] ?? 0;
    if (old > 0 && value > old * 1.001) out.push(`Record: fastest around ${bodyName(bodyId)}, ${ms(value)} (was ${ms(old)})`);
  }
  if (before.farthestFromHomeM > 0 && after.farthestFromHomeM > before.farthestFromHomeM * 1.001) out.push(`Record: farthest from home, ${km(after.farthestFromHomeM)}`);
  if (before.longestFlightS > 0 && after.longestFlightS > before.longestFlightS + 1) {
    const hours = after.longestFlightS / 3600;
    out.push(`Record: longest flight, ${hours >= 1 ? `${hours.toFixed(1)} h` : `${Math.round(after.longestFlightS / 60)} min`}`);
  }
  if (before.closestMawRatio !== undefined && after.closestMawRatio !== undefined && after.closestMawRatio < before.closestMawRatio * 0.999) {
    out.push(`Record: closest to the Maw, ${after.closestMawRatio.toFixed(3)} horizon radii (was ${before.closestMawRatio.toFixed(3)})`);
  }
  if ((before.largestClockGapS ?? 0) > 0 && (after.largestClockGapS ?? 0) > before.largestClockGapS! + 1) {
    out.push(`Record: largest clock gap, ${duration(after.largestClockGapS!)} behind home (was ${duration(before.largestClockGapS!)})`);
  }
  for (const [bodyId, value] of Object.entries(after.fastestTripS ?? {})) {
    const old = before.fastestTripS?.[bodyId];
    if (old !== undefined && old > 0 && value < old - 1) {
      out.push(`Record: fastest trip to ${bodyName(bodyId)}, ${duration(value)} (was ${duration(old)})`);
    }
  }
  return out;
}

/** Milestone A: `kg` more antimatter made by `timeS`, with the first time each mark is passed. The same object when `kg` is 0. */
export function withAntimatterMade(records: GameRecords, kg: number, timeS: number): GameRecords {
  if (!(kg > 0) || !Number.isFinite(kg)) return records;
  const total = (records.antimatterMadeKg ?? 0) + kg;
  const firsts: Partial<Record<AntimatterMark, number>> = { ...(records.firstAntimatterS ?? {}) };
  for (const mark of Object.keys(ANTIMATTER_MARKS) as AntimatterMark[]) {
    if (firsts[mark] === undefined && total >= ANTIMATTER_MARKS[mark]) firsts[mark] = timeS;
  }
  return { ...records, antimatterMadeKg: total, firstAntimatterS: firsts };
}

/**
 * Milestone A: a flown vessel arriving in another star's system from outside it. The first such arrival with real propellant (the
 * rules have no infinite propellant) is kept; any other leaves the records as they are.
 */
export function withStarArrival(
  records: GameRecords,
  arrival: { readonly fromStarId: string | null; readonly toStarId: string | null; readonly homeStarId: string; readonly homeS: number | null; readonly shipS: number | null; readonly infinitePropellant: boolean },
): GameRecords {
  const { fromStarId, toStarId, homeStarId, homeS, shipS } = arrival;
  if (records.firstStarTrip || arrival.infinitePropellant || toStarId === null || toStarId === homeStarId || fromStarId === toStarId) return records;
  if (homeS === null || shipS === null || !(homeS > 0) || !(shipS > 0)) return records;
  return { ...records, firstStarTrip: { starId: toStarId, shipS, homeS } };
}

/**
 * Milestone I: the same arrival as {@link withStarArrival}, kept as the first ramjet trip and the first sail trip when the vessel
 * carries that drive. The fastest speed between the stars needs nothing new: it is `fastestMS` of the space body.
 */
export function withDriveArrival(
  records: GameRecords,
  arrival: Parameters<typeof withStarArrival>[1] & { readonly ramjet: boolean; readonly sail: boolean },
): GameRecords {
  const trip = withStarArrival({ ...records, firstStarTrip: undefined }, arrival).firstStarTrip;
  if (!trip) return records;
  const ramjet = arrival.ramjet && !records.firstRamjetTrip;
  const sail = arrival.sail && !records.firstSailTrip;
  if (!ramjet && !sail) return records;
  return { ...records, ...(ramjet ? { firstRamjetTrip: trip } : {}), ...(sail ? { firstSailTrip: trip } : {}) };
}

/** Milestone A: the firsts `after` has that `before` did not, in words, for the flight report. */
export function firstsReached(before: GameRecords | null, after: GameRecords, dateOf: (timeS: number) => string, bodyName: (id: string) => string, durationOf: (s: number) => string): string[] {
  const out: string[] = [];
  for (const mark of Object.keys(ANTIMATTER_MARKS) as AntimatterMark[]) {
    const atS = after.firstAntimatterS?.[mark];
    if (atS !== undefined && before?.firstAntimatterS?.[mark] === undefined) out.push(`First ${MARK_WORDS[mark]} of antimatter: ${dateOf(atS)}`);
  }
  const trip = after.firstStarTrip;
  if (trip && !before?.firstStarTrip) out.push(`First trip to another star: ${bodyName(trip.starId)}, ${durationOf(trip.shipS)} ship time, ${durationOf(trip.homeS)} home time`);
  const ramjet = after.firstRamjetTrip;
  if (ramjet && !before?.firstRamjetTrip) out.push(`First ramjet trip to another star: ${bodyName(ramjet.starId)}, ${durationOf(ramjet.shipS)} ship time`);
  const sail = after.firstSailTrip;
  if (sail && !before?.firstSailTrip) out.push(`First sail trip to another star: ${bodyName(sail.starId)}, ${durationOf(sail.shipS)} ship time`);
  for (const key of Object.values(FIRST_VISITS)) {
    const visit = after[key];
    if (visit && !before?.[key]) out.push(`First visit to ${VISIT_WORDS[key]}: ${durationOf(visit.shipS)} ship time, ${durationOf(visit.homeS)} home time`);
  }
  return out;
}

/**
 * Milestone T: a flown vessel entering Kindle's, Lantern's or the Maw's sphere from another body. The first visit to each is kept,
 * with the ship and home time since launch, under the same rule as the first star trip (real propellant only).
 */
export function withFirstVisit(
  records: GameRecords,
  arrival: { readonly fromBodyId: string | null; readonly toBodyId: string; readonly homeS: number | null; readonly shipS: number | null; readonly infinitePropellant: boolean },
): GameRecords {
  const key = (FIRST_VISITS as Readonly<Record<string, FirstVisit>>)[arrival.toBodyId];
  if (!key || records[key] || arrival.infinitePropellant || arrival.fromBodyId === null || arrival.fromBodyId === arrival.toBodyId) return records;
  const { homeS, shipS } = arrival;
  if (homeS === null || shipS === null || !(homeS > 0) || !(shipS > 0)) return records;
  return { ...records, [key]: { shipS, homeS } };
}
