import { describe, expect, it } from 'vitest';
import { emptyRecords, recordsBeaten, withFastestTrip, withGiantArrival, type GameRecords } from './records';

describe('withFastestTrip', () => {
  it('records the first valid trip time for each giant', () => {
    const r0 = emptyRecords();
    const r1 = withFastestTrip(r0, 'tempest', 100_000);
    const r2 = withFastestTrip(r1, 'titanus', 250_000);
    expect(r2.fastestTripS).toEqual({ tempest: 100_000, titanus: 250_000 });
  });

  it('replaces a standing record only with a strictly shorter time', () => {
    const r1 = withFastestTrip(emptyRecords(), 'tempest', 100_000);
    expect(withFastestTrip(r1, 'tempest', 100_000)).toBe(r1);
    expect(withFastestTrip(r1, 'tempest', 120_000)).toBe(r1);

    const r2 = withFastestTrip(r1, 'tempest', 80_000);
    expect(r2).not.toBe(r1);
    expect(r2.fastestTripS?.tempest).toBe(80_000);
  });

  it('ignores null, non-positive, or non-finite times', () => {
    const r0 = emptyRecords();
    expect(withFastestTrip(r0, 'tempest', null)).toBe(r0);
    expect(withFastestTrip(r0, 'tempest', 0)).toBe(r0);
    expect(withFastestTrip(r0, 'tempest', -50)).toBe(r0);
    expect(withFastestTrip(r0, 'tempest', Number.NaN)).toBe(r0);
    expect(withFastestTrip(r0, 'tempest', Number.POSITIVE_INFINITY)).toBe(r0);
  });

  it('handles legacy GameRecords objects without fastestTripS', () => {
    const legacy: GameRecords = {
      highestM: {},
      fastestMS: {},
      farthestFromHomeM: 0,
      longestFlightS: 0,
      landings: {},
    };
    const updated = withFastestTrip(legacy, 'aster', 420_000);
    expect(updated.fastestTripS).toEqual({ aster: 420_000 });
  });
});

describe('withGiantArrival', () => {
  it('records only when crossing from another body into a gas giant SOI', () => {
    const r0 = emptyRecords();
    expect(withGiantArrival(r0, 'sun', 'tempest', false, 50_000)).toBe(r0);
    expect(withGiantArrival(r0, null, 'tempest', true, 50_000)).toBe(r0);
    expect(withGiantArrival(r0, 'tempest', 'tempest', true, 50_000)).toBe(r0);

    const r1 = withGiantArrival(r0, 'sun', 'tempest', true, 50_000);
    expect(r1.fastestTripS?.tempest).toBe(50_000);
  });
});

describe('recordsBeaten (fastest trips)', () => {
  const names: Record<string, string> = {
    tempest: 'Tempest',
    titanus: 'Titanus',
    aster: 'Aster',
  };
  const bodyName = (id: string): string => names[id] ?? id;

  it('does not count a first arrival at a giant as a beaten record', () => {
    const before = emptyRecords();
    const after = withFastestTrip(before, 'tempest', 90_000);
    expect(recordsBeaten(before, after, bodyName)).toEqual([]);
  });

  it('reports beaten trip records in days, hours, or minutes', () => {
    const before = withFastestTrip(
      withFastestTrip(withFastestTrip(emptyRecords(), 'tempest', 259_200), 'titanus', 14_400),
      'aster',
      2_400,
    );
    const after = withFastestTrip(
      withFastestTrip(withFastestTrip(before, 'tempest', 172_800), 'titanus', 7_200),
      'aster',
      1_800,
    );
    expect(recordsBeaten(before, after, bodyName)).toEqual([
      'Record: fastest trip to Tempest, 2.0 d (was 3.0 d)',
      'Record: fastest trip to Titanus, 2.0 h (was 4.0 h)',
      'Record: fastest trip to Aster, 30 min (was 40 min)',
    ]);
  });

  it('ignores improvements under one second', () => {
    const before = withFastestTrip(emptyRecords(), 'tempest', 100_000);
    const after = withFastestTrip(before, 'tempest', 99_999.5);
    expect(recordsBeaten(before, after, bodyName)).toEqual([]);
  });
});
