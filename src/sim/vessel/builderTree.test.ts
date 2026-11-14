import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { parseBlueprint } from '../data/blueprintSchema';
import { testCatalog } from '../testing/catalog';
import { assemble } from './assemble';
import { designIssues } from './blueprint';
import {
  addPart,
  addSidePart,
  columnParts,
  hasManualStaging,
  movePart,
  moveSidePart,
  newDesign,
  removePart,
  resetStaging,
  resizeTank,
  setCrossfeed,
  setStage,
  setThrustLimit,
} from './builder';
import { staged } from './deltaV';
import { coreColumn } from './tree';

/** Milestone 3, step 7: builder operations on the attachment tree, with mirror twins and staging. */

const catalog = testCatalog();
const ids = (parts: readonly { id: string }[]) => parts.map((part) => part.id);
const part = (blueprint: Blueprint, id: string) => blueprint.parts.find((candidate) => candidate.id === id)!;
const sound = (blueprint: Blueprint) => {
  expect(() => parseBlueprint(blueprint, 'test')).not.toThrow();
  expect(designIssues(blueprint, catalog)).toEqual([]);
};

/** Capsule, a 4 m tank and an engine, built with the operations. */
function core(): Blueprint {
  let design = newDesign('Core', catalog);
  design = addPart(design, catalog, 'tank', 1).blueprint;
  design = resizeTank(design, catalog, 'tank-1', { lengthM: 4 });
  return addPart(design, catalog, 'engine-a', 2).blueprint;
}

/** The core with a mirrored pair of radial decouplers 2 m below the tank's top, each holding a tank and an engine. */
function boosted(): Blueprint {
  let design = addSidePart(core(), catalog, 'radial-decoupler', 'tank-1', 'left', 2).blueprint;
  design = addPart(design, catalog, 'tank', 0, 'radial-decoupler-1').blueprint;
  design = addPart(design, catalog, 'engine-a', 1, 'radial-decoupler-1').blueprint;
  return design;
}

describe('side parts and side columns', () => {
  it('puts a twin on the other side, linked as mirrors', () => {
    const design = addSidePart(core(), catalog, 'radial-decoupler', 'tank-1', 'left', 2).blueprint;
    expect(part(design, 'radial-decoupler-1')).toMatchObject({ mirror: 'radial-decoupler-2', attachedTo: { instanceId: 'tank-1', node: 'left', alongM: 2 } });
    expect(part(design, 'radial-decoupler-2')).toMatchObject({ mirror: 'radial-decoupler-1', attachedTo: { instanceId: 'tank-1', node: 'right', alongM: 2 } });
    sound(design);
  });

  it('with symmetry off, puts one part only', () => {
    const design = addSidePart(core(), catalog, 'landing-leg', 'tank-1', 'right', 3.9, false).blueprint;
    expect(design.parts.filter((p) => p.partId === 'landing-leg')).toHaveLength(1);
    expect(part(design, 'landing-leg-1').mirror).toBeUndefined();
    sound(design);
  });

  it('fills a side column and its twin’s together: the first part is held, the rest stack from it', () => {
    const design = boosted();
    expect(ids(columnParts(design, 'radial-decoupler-1'))).toEqual(['tank-2', 'engine-a-2']);
    expect(ids(columnParts(design, 'radial-decoupler-2'))).toEqual(['tank-3', 'engine-a-3']);
    expect(part(design, 'tank-2')).toMatchObject({ mirror: 'tank-3', attachedTo: { instanceId: 'radial-decoupler-1', node: 'left' } });
    expect(part(design, 'engine-a-3').attachedTo).toEqual({ instanceId: 'tank-3', node: 'bottom' });
    // A nose cone above the held tank: the tank stays held, the cone sits on its top.
    const coned = addPart(design, catalog, 'nose-cone', 0, 'radial-decoupler-1').blueprint;
    expect(ids(columnParts(coned, 'radial-decoupler-1'))).toEqual(['nose-cone-1', 'tank-2', 'engine-a-2']);
    expect(part(coned, 'tank-2').attachedTo).toMatchObject({ instanceId: 'radial-decoupler-1' });
    expect(part(coned, 'nose-cone-1').attachedTo).toEqual({ instanceId: 'tank-2', node: 'top' });
    expect(part(coned, 'nose-cone-2').attachedTo).toEqual({ instanceId: 'tank-3', node: 'top' });
    sound(coned);
    expect(assemble(coned, catalog).columns).toHaveLength(3);
  });

  it('refuses side parts in a column and main parts on a side', () => {
    expect(() => addPart(core(), catalog, 'landing-leg', 1)).toThrow(/goes on the side/);
    expect(() => addSidePart(core(), catalog, 'tank', 'tank-1', 'left', 1)).toThrow(/not a side part/);
  });
});

describe('removing and moving', () => {
  it('removes a side part with its twin and everything they hold', () => {
    const design = removePart(boosted(), catalog, 'radial-decoupler-2');
    expect(ids(design.parts).sort()).toEqual(['capsule-1', 'engine-a-1', 'tank-1']);
    sound(design);
  });

  it('removing a held part takes its whole side column and decoupler, on both sides', () => {
    const design = removePart(boosted(), catalog, 'tank-2');
    expect(ids(design.parts).sort()).toEqual(['capsule-1', 'engine-a-1', 'tank-1']);
  });

  it('removing a part below the held one closes up its column, and its twin’s', () => {
    const design = removePart(boosted(), catalog, 'engine-a-2');
    expect(ids(columnParts(design, 'radial-decoupler-1'))).toEqual(['tank-2']);
    expect(ids(columnParts(design, 'radial-decoupler-2'))).toEqual(['tank-3']);
    sound(design);
  });

  it('removing a core tank takes the side parts on it', () => {
    const design = removePart(boosted(), catalog, 'tank-1');
    expect(ids(design.parts).sort()).toEqual(['capsule-1', 'engine-a-1']);
    expect(ids(coreColumn(design))).toEqual(['capsule-1', 'engine-a-1']);
  });

  it('moving a core part carries its side parts with it, and side parts slide along their parent with their twin', () => {
    let design = addPart(boosted(), catalog, 'tank', 3).blueprint;
    design = movePart(design, 'tank-1', 4);
    expect(ids(coreColumn(design))).toEqual(['capsule-1', 'engine-a-1', 'tank-4', 'tank-1']);
    expect(part(design, 'radial-decoupler-1').attachedTo!.instanceId).toBe('tank-1');
    design = moveSidePart(boosted(), 'radial-decoupler-1', 1.5);
    expect(part(design, 'radial-decoupler-2').attachedTo!.alongM).toBe(1.5);
  });
});

describe('editing twins together', () => {
  it('resizes, limits and switches crossfeed on both twins', () => {
    let design = resizeTank(boosted(), catalog, 'tank-2', { diameterM: 1 });
    expect(part(design, 'tank-3').params!.diameterM).toBe(1);
    design = setThrustLimit(design, catalog, 'engine-a-3', 0.6);
    expect(part(design, 'engine-a-2').params!.thrustLimit).toBe(0.6);
    design = setCrossfeed(design, catalog, 'radial-decoupler-1', true);
    expect(part(design, 'radial-decoupler-2').params!.crossfeed).toBe(true);
    expect(setCrossfeed(design, catalog, 'tank-1', true)).toBe(design);
  });
});

describe('editing the staging', () => {
  it('moves a part and its twin to another stage, and keeps the design manually staged after that', () => {
    const design = boosted();
    expect(hasManualStaging(design, catalog)).toBe(false);
    // Automatic: all engines light together (0), the boosters drop next (1). Drop them one stage later instead.
    const auto = staged(design, catalog);
    expect(part(auto, 'radial-decoupler-1').stage).toBe(1);
    const later = setStage(design, catalog, 'radial-decoupler-1', 2);
    expect(hasManualStaging(later, catalog)).toBe(true);
    expect(part(later, 'radial-decoupler-2').stage).toBe(part(later, 'radial-decoupler-1').stage);
    // Moving them into a stage of their own past the end closes up any gap.
    const stages = new Set(later.parts.flatMap((p) => (p.stage === undefined ? [] : [p.stage])));
    expect([...stages].sort()).toEqual([...Array(stages.size).keys()]);
    // A part added afterwards gets a stage too, and the panel and launch use the player's numbers.
    const added = addPart(later, catalog, 'parachute', 0).blueprint;
    expect(part(added, 'parachute-1').stage).toBeDefined();
    expect(staged(added, catalog)).toBe(added);
    expect(hasManualStaging(resetStaging(added), catalog)).toBe(false);
  });
});
