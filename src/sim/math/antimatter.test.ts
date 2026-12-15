import { describe, expect, it } from 'vitest';
import { testCatalog } from '../testing/catalog';
import { blastRadiusM, formatAntimatter, timeUntilEmptyS } from './antimatter';

const tuning = { blastRadiusPerCbrtKgM: 10_000, blastMaxRadiusM: 20_000 };

describe('Milestone A: antimatter formulas', () => {
  it('a blast reaches 10 km × kg^(1/3), capped at 20 km', () => {
    expect(blastRadiusM(1e-12, tuning)).toBeCloseTo(1, 9);
    expect(blastRadiusM(1e-9, tuning)).toBeCloseTo(10, 9);
    expect(blastRadiusM(1e-3, tuning)).toBeCloseTo(1_000, 6);
    expect(blastRadiusM(1, tuning)).toBeCloseTo(10_000, 6);
    expect(blastRadiusM(8, tuning)).toBeCloseTo(20_000, 6);
    expect(blastRadiusM(500, tuning)).toBe(20_000);
    expect(blastRadiusM(0, tuning)).toBe(0);
  });

  it('time until empty is a plain division, with the edge cases settled', () => {
    expect(timeUntilEmptyS(10, 2)).toBe(5);
    expect(timeUntilEmptyS(10, 0)).toBe(Infinity);
    expect(timeUntilEmptyS(10, -1)).toBe(Infinity);
    expect(timeUntilEmptyS(0, 2)).toBe(0);
  });

  it('shows amounts from nanograms to tonnes', () => {
    expect(formatAntimatter(0)).toBe('0 ng');
    expect(formatAntimatter(1e-12)).toBe('1.00 ng');
    expect(formatAntimatter(3.2e-3)).toBe('3.20 g');
    expect(formatAntimatter(0.01)).toBe('10.0 g');
    expect(formatAntimatter(12.5)).toBe('12.5 kg');
    expect(formatAntimatter(314_000)).toBe('314 t');
    expect(formatAntimatter(2.5e-7)).toBe('250 µg');
  });

  it('the catalog takes the new parts and tuning', () => {
    const catalog = testCatalog();
    expect(catalog.tuning.antimatter?.blastMaxRadiusM).toBe(20_000);
    for (const id of ['penning-trap-1', 'penning-trap-2', 'penning-trap-3', 'accelerator-ring-1', 'accelerator-ring-6', 'fusion-power-plant', 'antimatter-reactor', 'catalyzed-fusion-drive', 'beam-core-drive']) {
      expect(catalog.parts[id], id).toBeDefined();
    }
    expect(catalog.parts['beam-core-drive']!.engine!.fusion!.helium3).toBeUndefined();
    expect(catalog.parts['beam-core-drive']!.engine!.antimatter!.share).toBe(0.5);
    // The beam-core's exhaust is 0.6c (Isp × g0), the user's choice of 2026-12-15.
    expect((catalog.parts['beam-core-drive']!.engine!.ispVacS * 9.80665) / 299_792_458).toBeCloseTo(0.6, 9);
  });
});
