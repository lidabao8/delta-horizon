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
}

export const emptyRecords = (): GameRecords => ({ highestM: {}, fastestMS: {}, farthestFromHomeM: 0, longestFlightS: 0, landings: {} });

/** What the flown vessel is doing now, for the records. */
export interface RecordSample {
  readonly bodyId: string;
  readonly altitudeM: number;
  readonly orbitalSpeedMS: number;
  readonly fromHomeM: number;
  readonly missionTimeS: number | null;
}

/** The records with the sample counted; the same object when nothing is beaten, so callers can tell. */
export function withSample(records: GameRecords, sample: RecordSample): GameRecords {
  const high = Math.max(records.highestM[sample.bodyId] ?? 0, sample.altitudeM);
  const fast = Math.max(records.fastestMS[sample.bodyId] ?? 0, sample.orbitalSpeedMS);
  const far = Math.max(records.farthestFromHomeM, sample.fromHomeM);
  const long = Math.max(records.longestFlightS, sample.missionTimeS ?? 0);
  if (high === (records.highestM[sample.bodyId] ?? 0) && fast === (records.fastestMS[sample.bodyId] ?? 0) && far === records.farthestFromHomeM && long === records.longestFlightS) return records;
  return {
    ...records,
    highestM: high > (records.highestM[sample.bodyId] ?? 0) ? { ...records.highestM, [sample.bodyId]: high } : records.highestM,
    fastestMS: fast > (records.fastestMS[sample.bodyId] ?? 0) ? { ...records.fastestMS, [sample.bodyId]: fast } : records.fastestMS,
    farthestFromHomeM: far,
    longestFlightS: long,
  };
}

export const withLanding = (records: GameRecords, bodyId: string): GameRecords => ({ ...records, landings: { ...records.landings, [bodyId]: (records.landings[bodyId] ?? 0) + 1 } });
