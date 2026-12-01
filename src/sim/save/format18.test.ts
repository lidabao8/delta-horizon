import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';
import { subjectPayout, transmitShare } from '../career/experiments';

/**
 * Save format 18 (Milestone KS, KSP-style science): a version-17 career's experiment lists become science collected per subject,
 * at today's values; old automatic situation science is no longer tracked (the science in the bank stays); results on board are
 * renamed to their subjects, and flyby results, which no longer exist, are dropped.
 */
const catalog = testSim().catalog;
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('save format 18', () => {
  const loaded = deserializeSave(fixture('save-v17-career-science.json'), catalog, 'v17');

  it('turns the career’s paid experiments into science collected per subject', () => {
    const career = loaded.world.career!;
    expect(career.science).toBe(42.5);
    expect(Object.keys(career.scienceCollected).sort()).toEqual(['magnetometer@cradle:lowSpace#plains', 'thermometer@cradle:lowAir']);
    // Brought home: one full return of a thermometer flying low over Cradle; the region goes, as the thermometer is
    // biome-dependent only landed and in space low. Values come from today's catalog, as the migration's do.
    expect(career.scienceCollected['thermometer@cradle:lowAir']).toBeCloseTo(subjectPayout('thermometer@cradle:lowAir', 0, catalog), 9);
    // Only sent: the magnetometer's transmit share of its first result.
    const mag = 'magnetometer@cradle:lowSpace#plains';
    expect(career.scienceCollected[mag]).toBeCloseTo(subjectPayout(mag, 0, catalog, transmitShare(mag, catalog)), 9);
    // A Pip landing from before Pip had biomes cannot be placed in one now: it is dropped, not kept as a subject that pays twice.
    expect(Object.keys(career.scienceCollected).some((key) => key.includes('pip'))).toBe(false);
    expect(Object.keys(career)).not.toContain('recorded');
  });

  it('renames the results on board and drops the flyby ones and those with no biome to go in', () => {
    expect(loaded.world.vessels[0]!.science).toEqual([{ partId: 'x-1', key: 'thermometer@cradle:highAir' }]);
  });

  it('saves again at the current format, the same after a round trip', () => {
    const saved = serializeSave(loaded, catalog);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    const again = serializeSave(deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'again'), catalog);
    expect(JSON.stringify(again)).toBe(JSON.stringify(saved));
  });
});
