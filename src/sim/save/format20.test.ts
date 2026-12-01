import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { vesselAssembly } from '../vessel/merged';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 20 (2026-12-01): tanks hold propellant at real densities (1000 kg/m³, solids 1700), about half what they held. A
 * vessel saved in flight keeps its propellant only up to its tanks' new capacity.
 */
const catalog = testSim().catalog;
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('save format 20', () => {
  const loaded = deserializeSave(fixture('save-v19-orbit.json'), catalog, 'v19');

  it('fills no tank past its new capacity', () => {
    for (const vessel of loaded.world.vessels) {
      const assembly = vesselAssembly(vessel, catalog);
      for (const part of assembly.allParts) {
        if (part.propellantCapacityKg === 0) continue;
        expect(vessel.propellant[part.instanceId] ?? 0).toBeLessThanOrEqual(part.propellantCapacityKg + 1e-9);
      }
    }
    expect(Object.values(loaded.world.vessels[0]!.propellant).some((kg) => kg > 0)).toBe(true);
  });

  it('saves again at the current format, the same after a round trip', () => {
    const saved = serializeSave(loaded, catalog);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    const again = serializeSave(deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'again'), catalog);
    expect(JSON.stringify(again)).toBe(JSON.stringify(saved));
  });
});
