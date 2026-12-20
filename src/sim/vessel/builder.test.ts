import { describe, expect, it } from 'vitest';
import { DataError } from '../data/errors';
import { deserializeDesign, DESIGN_FORMAT_VERSION, serializeDesign } from '../save/design';
import { starterRocket, testCatalog } from '../testing/catalog';
import { assemble } from './assemble';
import { designIssues } from './blueprint';
import { coreColumn } from './tree';
import { addPart, movePart, newDesign, removePart, renameDesign, resizeTank, setThrustLimit } from './builder';
import { amend, canRedo, canUndo, record, redo, startHistory, undo } from './history';
import { withStoredPlaces, withoutPlaces } from './placement';

const catalog = testCatalog();
const ids = (blueprint: Parameters<typeof coreColumn>[0]): string[] => coreColumn(blueprint).map((part) => part.id);

describe('builder operations', () => {
  it('starts a new design with a capsule', () => {
    const design = newDesign('Untitled', catalog);
    expect(ids(design)).toEqual(['capsule-1']);
    expect(designIssues(design, catalog)).toEqual([]);
  });

  it('adds parts at a position, with fresh ids and default parameters', () => {
    let design = newDesign('Test', catalog);
    const tank = addPart(design, catalog, 'tank', 1);
    design = tank.blueprint;
    const engine = addPart(design, catalog, 'engine-a', 2);
    design = engine.blueprint;
    const chute = addPart(design, catalog, 'parachute', 0);
    design = chute.blueprint;
    const second = addPart(design, catalog, 'tank', 99);
    design = second.blueprint;

    expect(ids(design)).toEqual(['parachute-1', 'capsule-1', 'tank-1', 'engine-a-1', 'tank-2']);
    expect([tank.id, engine.id, chute.id, second.id]).toEqual(['tank-1', 'engine-a-1', 'parachute-1', 'tank-2']);
    const parts = assemble(design, catalog).core;
    // The tank's catalog size (1 × 1.5 m since the 2026-11-30 0.8 scale).
    expect(parts[2]!.diameterM).toBe(1);
    expect(parts[2]!.heightM).toBe(1.5);
    expect(parts[3]!.thrustLimit).toBe(1);
    expect(designIssues(design, catalog)).toEqual([]);
    expect(() => addPart(design, catalog, 'warp-drive', 0)).toThrow('Unknown part "warp-drive"');
  });

  it('does not change the blueprint it is given', () => {
    const design = starterRocket();
    const snapshot = JSON.stringify(design);
    addPart(design, catalog, 'tank', 3);
    removePart(design, catalog, 'parachute');
    movePart(design, 'parachute', 5);
    resizeTank(design, catalog, 'lander-tank', { lengthM: 5 });
    setThrustLimit(design, catalog, 'lander-engine', 0.5);
    expect(JSON.stringify(design)).toBe(snapshot);
  });

  it('removes a part, but never the last one', () => {
    const design = removePart(starterRocket(), catalog, 'decoupler-1');
    expect(ids(design)).not.toContain('decoupler-1');
    expect(ids(design)).toHaveLength(9);
    expect(removePart(design, catalog, 'no-such-part')).toEqual(withoutPlaces(design));
    const single = newDesign('One', catalog);
    expect(removePart(single, catalog, 'capsule-1')).toBe(single);
  });

  it('reorders: the index is a gap in the stack as it was before the move', () => {
    const design = starterRocket();
    // Parachute (0) to the gap below the capsule (2).
    expect(ids(movePart(design, 'parachute', 2)).slice(0, 3)).toEqual(['capsule', 'parachute', 'lander-tank']);
    // The bottom engine to the top.
    expect(ids(movePart(design, 'stage-1-engine', 0))[0]).toBe('stage-1-engine');
    // Dropping a part on either side of itself changes nothing.
    expect(movePart(design, 'capsule', 1)).toEqual(withoutPlaces(design));
    expect(movePart(design, 'capsule', 2)).toEqual(withoutPlaces(design));
    expect(movePart(design, 'missing', 2)).toEqual(withoutPlaces(design));
    // Parameters travel with the part.
    const moved = movePart(design, 'stage-1-tank', 0);
    expect(assemble(moved, catalog).core[0]!.diameterM).toBe(1.75);
  });

  it('resizes a tank within its limits and leaves other parts alone', () => {
    const design = starterRocket();
    const size = (blueprint: typeof design) => {
      const part = assemble(blueprint, catalog).core.find((p) => p.instanceId === 'lander-tank')!;
      return [part.diameterM, part.heightM];
    };
    expect(size(resizeTank(design, catalog, 'lander-tank', { lengthM: 5 }))).toEqual([1, 5]);
    expect(size(resizeTank(design, catalog, 'lander-tank', { diameterM: 2 }))).toEqual([2, 3]);
    // Clamped to the tank's limits: 0.5–4 m across, 0.375–9.5 m long.
    expect(size(resizeTank(design, catalog, 'lander-tank', { diameterM: 9, lengthM: 99 }))).toEqual([4, 9.5]);
    expect(size(resizeTank(design, catalog, 'lander-tank', { diameterM: 0.1, lengthM: 0 }))).toEqual([0.5, 0.375]);
    expect(resizeTank(design, catalog, 'capsule', { lengthM: 5 })).toEqual(withoutPlaces(design));
  });

  it('sets an engine’s thrust limit within 1–100%', () => {
    const design = starterRocket();
    const limit = (blueprint: typeof design) =>
      assemble(blueprint, catalog).core.find((p) => p.instanceId === 'stage-1-engine')!.thrustLimit;
    expect(limit(setThrustLimit(design, catalog, 'stage-1-engine', 0.4))).toBe(0.4);
    expect(limit(setThrustLimit(design, catalog, 'stage-1-engine', 0))).toBe(0.01);
    expect(limit(setThrustLimit(design, catalog, 'stage-1-engine', 3))).toBe(1);
    expect(setThrustLimit(design, catalog, "stage-1-tank", 0.4)).toBe(design);
  });

  it('renames, ignoring blank names', () => {
    expect(renameDesign(starterRocket(), '  Moonshot ').name).toBe('Moonshot');
    expect(renameDesign(starterRocket(), "   ")).toBe(starterRocket());
  });

  it('every operation leaves a structurally sound blueprint', () => {
    let design = starterRocket();
    design = addPart(design, catalog, 'tank', 4).blueprint;
    design = movePart(design, 'tank-1', 0);
    design = resizeTank(design, catalog, 'tank-1', { diameterM: 0.7 });
    design = removePart(design, catalog, 'decoupler-2');
    expect(designIssues(design, catalog)).toEqual([]);
  });
});

describe('undo and redo', () => {
  it('steps back and forward through recorded values', () => {
    let history = startHistory('a');
    history = record(history, 'b');
    history = record(history, 'c');
    expect(history.present).toBe('c');
    history = undo(history);
    expect(history.present).toBe('b');
    history = undo(history);
    expect(history.present).toBe('a');
    expect(canUndo(history)).toBe(false);
    expect(undo(history)).toBe(history);
    history = redo(redo(history));
    expect(history.present).toBe('c');
    expect(canRedo(history)).toBe(false);
    expect(redo(history)).toBe(history);
  });

  it('a new change after undoing discards what was undone', () => {
    let history = record(record(startHistory('a'), 'b'), 'c');
    history = record(undo(history), 'd');
    expect(history.present).toBe('d');
    expect(canRedo(history)).toBe(false);
    expect(undo(history).present).toBe('b');
  });

  it('ignores a change that changes nothing, and amends without adding a step', () => {
    const history = record(startHistory('a'), 'b');
    expect(record(history, 'b')).toBe(history);
    const amended = amend(history, 'b2');
    expect(amended.present).toBe('b2');
    expect(undo(amended).present).toBe('a');
  });

  it('undoes builder operations on a real design', () => {
    const start = starterRocket();
    let history = startHistory(start);
    history = record(history, removePart(history.present, catalog, 'parachute'));
    history = record(history, resizeTank(history.present, catalog, 'stage-1-tank', { lengthM: 6 }));
    expect(ids(history.present)).not.toContain('parachute');
    history = undo(undo(history));
    expect(history.present).toBe(start);
    history = redo(history);
    expect(ids(history.present)).not.toContain('parachute');
  });
});

describe('the design file format', () => {
  it('a design survives a save and load unchanged', () => {
    const design = resizeTank(starterRocket(), catalog, 'lander-tank', { lengthM: 3.3 });
    const stored = JSON.parse(JSON.stringify(serializeDesign(design)));
    expect(stored.kind).toBe('delta-horizon-design');
    expect(stored.formatVersion).toBe(DESIGN_FORMAT_VERSION);
    expect(deserializeDesign(stored, catalog, "test")).toEqual(withStoredPlaces(design, catalog));
  });

  const issuesOf = (raw: unknown): string => {
    try {
      deserializeDesign(raw, catalog, 'design "Broken"');
    } catch (error) {
      if (error instanceof DataError) return error.message;
      throw error;
    }
    throw new Error('expected a DataError');
  };

  it('rejects a corrupt design with a readable message', () => {
    expect(issuesOf('not a design')).toMatch(/^design "Broken" is not valid:/);
    expect(issuesOf({ kind: 'something-else', formatVersion: 1 })).toMatch(/this is not a Delta Horizon design/);
    const missingBlueprint = { kind: 'delta-horizon-design', formatVersion: 1 };
    expect(issuesOf(missingBlueprint)).toMatch(/design "Broken" is not valid:/);
    const stored = JSON.parse(JSON.stringify(serializeDesign(starterRocket())));
    stored.blueprint.parts[2].partId = 'tnak';
    expect(issuesOf(stored)).toMatch(/unknown part "tnak"/);
    stored.blueprint.parts = stored.blueprint.parts.filter((part: { id: string }) => part.id !== 'capsule');
    expect(issuesOf(stored)).toMatch(/design "Broken" is not valid/);
  });

  it('refuses a design from a newer version of the game', () => {
    const stored = { ...serializeDesign(starterRocket()), formatVersion: 7 };
    expect(issuesOf(stored)).toMatch(/saved by a newer version of the game/);
  });
});
