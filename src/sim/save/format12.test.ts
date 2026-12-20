import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BLUEPRINT_FORMAT_VERSION, parseBlueprint } from '../data/blueprintSchema';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { golden, normalise, record } from '../testing/golden';
import { testSim } from '../testing/sim';
import { withPlaces } from '../testing/placed';
import { assemble } from '../vessel/assemble';
import { moveSidePart, resizeTank } from '../vessel/builder';
import { assemblyFigures } from '../testing/assemblyFigures';
import { stackPlaces, withStoredPlaces } from '../vessel/placement';
import { deserializeDesign, DESIGN_FORMAT_VERSION, serializeDesign } from './design';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Milestone SFS, F1: blueprint and design format 4, save format 12. Every
 * part of a loaded design or save has a `place`, written from what the stacking
 * rules made of the old design. The format 3 design and format 11 save here
 * were written once from the format 2 design and the format 10 save and are
 * never rewritten.
 */
const sim = testSim();
const catalog = testCatalog();
const fixture = (name: string): any => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));

describe('design format 4', () => {
  it('a format 3 design loads with every place equal to the stacking rules\' and the same figures', () => {
    const raw = fixture('design-v3.json');
    expect(raw.formatVersion).toBe(3);
    const design = deserializeDesign(raw, catalog, 'design-v3.json');
    expect(design.formatVersion).toBe(BLUEPRINT_FORMAT_VERSION);
    const places = stackPlaces({ ...design, parts: design.parts.map(({ place: _p, ...part }) => part) }, catalog);
    for (const part of design.parts) expect(part.place).toEqual(places.get(part.id));
    const unplaced = { ...design, parts: design.parts.map(({ place: _p, ...part }) => part) };
    // Same figures; the staged stats may differ in the last digit, because a piece cut away keeps its parent's places.
    const [now, then] = [assemblyFigures(design), assemblyFigures(unplaced)];
    expect(normalise({ ...now, stats: null })).toEqual(normalise({ ...then, stats: null }));
    expect(now.stats.totalVacuumDeltaVMS).toBeCloseTo(then.stats.totalVacuumDeltaVMS, 9);
    expect(serializeDesign(design).formatVersion).toBe(DESIGN_FORMAT_VERSION);
  });

  it('writing places twice changes nothing', () => {
    const once = withStoredPlaces(parseBlueprint({ ...starterRocket(), parts: starterRocket().parts.map(({ place: _p, ...part }) => part) }, 'x'), catalog);
    expect(withStoredPlaces(once, catalog)).toBe(once);
  });

  it('mirror twins have places that are exact negations in x and equal in y', () => {
    const design = withStoredPlaces(boosterRocket({}), catalog);
    for (const part of design.parts) {
      if (!part.mirror) continue;
      const twin = design.parts.find((other) => other.id === part.mirror)!;
      expect(Object.is(part.place!.x, 0 - twin.place!.x)).toBe(true);
      expect(part.place!.y).toBe(twin.place!.y);
    }
  });

  it('refuses a blueprint with places on some parts only', () => {
    const half = { ...starterRocket(), parts: starterRocket().parts.map((part, index) => (index === 0 ? part : { ...part, place: undefined })) };
    expect(() => parseBlueprint(JSON.parse(JSON.stringify(half)), 'half')).toThrow(/every part has a place or none does/);
  });

  it('keeps quarter turns and flips through a save and load', () => {
    const turned = withPlaces(starterRocket(), { 'lander-tank': { rot: 1, flip: true } });
    const back = parseBlueprint(JSON.parse(JSON.stringify(turned)), 'turned');
    expect(back).toEqual(turned);
    expect(assemble(back, catalog).allParts.find((part) => part.instanceId === 'lander-tank')!.turns).toBe(1);
  });

  it('an edit made through the builder functions is not flown with the old places', () => {
    const resized = resizeTank(starterRocket(), catalog, 'lander-tank', { lengthM: 3.3 });
    expect(resized.parts.every((part) => part.place === undefined)).toBe(true);
    expect(assemble(resized, catalog).allParts.find((part) => part.instanceId === 'lander-tank')!.heightM).toBeCloseTo(3.3, 12);
    const booster = withStoredPlaces(boosterRocket({}), catalog);
    const slid = assemble(moveSidePart(booster, 'rd-l', 0.5), catalog);
    expect(slid.allParts.find((part) => part.instanceId === 'rd-l')!.centreM).not.toBe(assemble(booster, catalog).allParts.find((part) => part.instanceId === 'rd-l')!.centreM);
  });
});

describe('save format 12', () => {
  it('a format 11 save with a docked pair gets places on every vessel, partner and revert world, and saves as format 12', () => {
    const raw = fixture('save-v11-docked.json');
    expect(raw.formatVersion).toBe(11);
    const loaded = deserializeSave(raw, sim.catalog, 'save-v11-docked.json');
    const worlds = [loaded.world, loaded.revertToLaunch, loaded.revertToBuilder].filter((world) => world !== null);
    let count = 0;
    for (const world of worlds) {
      for (const vessel of world.vessels.flatMap((v) => [v, ...v.docked.map((dock) => dock.partner)])) {
        count += 1;
        expect(vessel.blueprint.formatVersion).toBe(BLUEPRINT_FORMAT_VERSION);
        expect(vessel.blueprint.parts.every((part) => part.place)).toBe(true);
      }
    }
    expect(count).toBeGreaterThan(1);
    const saved = serializeSave(loaded, sim.catalog);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(normalise(deserializeSave(JSON.parse(JSON.stringify(saved)), sim.catalog, 'again'))).toEqual(normalise(loaded));
  });

  it('goes on exactly as recorded from the format 11 save', () => {
    const fly = () => record(deserializeSave(fixture('save-v11-docked.json'), sim.catalog, 'save-v11-docked.json').world, sim, () => [], 600, 150, 'warp');
    const after = golden('../save/fixtures/save-v11-docked-after.json', () => normalise({ checkpoints: fly().checkpoints, events: fly().events }), { writeOnce: true });
    expect(normalise({ checkpoints: fly().checkpoints, events: fly().events })).toEqual(after);
  });
});
