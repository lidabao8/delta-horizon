import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { deserializeDesign } from './design';
import { deserializeSave, serializeSave } from './game';
import { golden, normalise, record } from '../testing/golden';
import { starterRocket, testCatalog } from '../testing/catalog';
import { testSim } from '../testing/sim';

/**
 * Milestone 5b step B1: design format 3 and save format 11 (blueprints are
 * format 3; nothing else changed). The format 10 save and the format 2
 * design here were written once from the format 9 docked save and the format
 * 1 design (with the changes those versions' successors made) and are never
 * rewritten.
 */

const sim = testSim();
const catalog = testCatalog();
const fixture = (name: string): any => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));

describe('design format 3', () => {
  it('a format 2 design file loads as the same design, format 3', () => {
    const design = deserializeDesign(fixture('design-v2.json'), catalog, 'design-v2.json');
    expect(design).toEqual(starterRocket());
    expect(design.formatVersion).toBe(4);
  });
});

describe('save format 11', () => {
  it('a format 10 save with a docked pair loads, every blueprint (partners too) format 3, and saves as format 11', () => {
    const raw = fixture('save-v10-docked.json');
    expect(raw.formatVersion).toBe(10);
    const loaded = deserializeSave(raw, sim.catalog, 'save-v10-docked.json').world;
    const docked = loaded.vessels.flatMap((vessel) => [vessel, ...vessel.docked.map((dock) => dock.partner)]);
    expect(docked.length).toBeGreaterThan(1);
    for (const vessel of docked) expect(vessel.blueprint.formatVersion).toBe(4);
    const saved = serializeSave({ world: loaded, revertToLaunch: null, revertToBuilder: null }, sim.catalog);
    expect(saved.formatVersion).toBe(14);
    // Loading the saved file again (the migration is safe to apply twice) gives the same world.
    expect(normalise(deserializeSave(JSON.parse(JSON.stringify(saved)), sim.catalog, 'again').world)).toEqual(normalise(loaded));
  });

  it('goes on exactly as recorded from the format 10 save', () => {
    const fly = () => record(deserializeSave(fixture('save-v10-docked.json'), sim.catalog, 'save-v10-docked.json').world, sim, () => [], 600, 150, 'warp');
    const after = golden('../save/fixtures/save-v10-docked-after.json', () => normalise({ checkpoints: fly().checkpoints, events: fly().events }), { writeOnce: true });
    expect(normalise({ checkpoints: fly().checkpoints, events: fly().events })).toEqual(after);
  });
});
