import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket, testCatalog } from '../testing/catalog';
import { assemblyFigures } from '../testing/assemblyFigures';
import { boosterRocket } from '../testing/designs';
import { golden, normalise } from '../testing/golden';
import { addPart, addSidePart } from '../vessel/builder';

/**
 * Golden regression for Milestone 5b, step B0, taken before design format 3
 * and the assembly of surface-attached parts change anything: the assembly
 * figures of a design with every kind of side part, and of the starter rocket
 * with its nose cone. Recorded on their own; every number must match bit for
 * bit. To record: `UPDATE_GOLDEN=1 npx vitest run src/sim/world/goldenFreePlacement.test.ts`.
 */

const catalog = testCatalog();

function everySidePart(): Blueprint {
  let design = boosterRocket({});
  design = addSidePart(design, catalog, 'landing-leg', 'core', 'left', 3, true).blueprint;
  design = addSidePart(design, catalog, 'rcs-block', 'core', 'left', 1, true).blueprint;
  design = addSidePart(design, catalog, 'side-docking-port', 'capsule', 'left', 0.5, false).blueprint;
  return design;
}

const designs: Record<string, () => Blueprint> = {
  'every-side-part': everySidePart,
  'starter-nose-cone': () => addPart(starterRocket(), catalog, 'nose-cone', 0).blueprint,
};

describe('golden regression: designs before free placement (Milestone 5b)', () => {
  it.each(Object.keys(designs))('%s', (name) => {
    const fresh = () => assemblyFigures(designs[name]!());
    expect(normalise(fresh())).toEqual(golden(`golden/free-placement/assembly-${name}.json`, fresh));
  });

  it('the designs really have the parts they are named for', () => {
    const ids = everySidePart().parts.map((part) => part.partId);
    for (const partId of ['radial-decoupler', 'landing-leg', 'rcs-block', 'side-docking-port']) expect(ids).toContain(partId);
    expect(designs['starter-nose-cone']!().parts.some((part) => part.partId === 'nose-cone')).toBe(true);
  });
});
