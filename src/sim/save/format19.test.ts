import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { allowed } from '../career/tech';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 19 (2026-12-01): the tech tree starts with a solid motor ("start"), and "basics" became Liquid engines with shorter
 * tanks. A version-18 career gets "start", and one that had "basics" keeps tanks up to 9.5 m through the retired "liquidBasics".
 */
const catalog = testSim().catalog;
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('save format 19', () => {
  const loaded = deserializeSave(fixture('save-v18-career.json'), catalog, 'v18');

  it('gives an old career the start node and keeps what its old start allowed', () => {
    const career = loaded.world.career!;
    expect(career.researched).toEqual(['start', 'basics', 'liquidBasics']);
    const rules = allowed(career, catalog);
    expect(rules.tankMaxLengthM).toBe(9.5);
    expect(rules.parts!.has('engine-a') && rules.parts!.has('tank') && rules.parts!.has('solid-motor')).toBe(true);
  });

  it('saves again at the current format, the same after a round trip', () => {
    const saved = serializeSave(loaded, catalog);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    const again = serializeSave(deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'again'), catalog);
    expect(JSON.stringify(again)).toBe(JSON.stringify(saved));
  });
});
