import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket, comparisonBoosted, comparisonStack, lumenRocket, orbiter, sounder, spaceHopper } from '../testing/designs';
import { legLander } from '../testing/landers';
import { rcsCraft } from '../testing/rcs';
import { tanker, tug } from '../testing/docking';
import { assemble } from './assemble';
import { designIssues } from './blueprint';
import { joinsOf, lift, mergePiece, retree, rootOf } from './freeBuilder';
import { withStoredPlaces } from './placement';

/**
 * Milestone SFS, F8: every existing design opens in the free builder, and
 * taking a part off and putting it back where it was gives the same rocket
 * (the same parts joined to the same parents).
 */
const catalog = testCatalog();
const designs: Record<string, () => Blueprint> = {
  sounder: () => sounder,
  spaceHopper: () => spaceHopper,
  orbiter: () => orbiter,
  lumen: () => lumenRocket('Lumen', 0.5),
  boosters: () => boosterRocket({}),
  'boosters-crossfeed-upper': () => boosterRocket({ crossfeed: true, upperStage: true }),
  boosted: () => comparisonBoosted(false),
  asparagus: () => comparisonBoosted(true),
  comparison: () => comparisonStack(6),
  rcs: () => rcsCraft(),
  legs: () => legLander(),
  tug: () => tug(),
  tanker: () => tanker(),
  starter: () => starterRocket(),
};

describe('every existing design in the free builder', () => {
  it.each(Object.keys(designs))('%s opens, is a sound design, and lifts and drops back unchanged', (name) => {
    const design = withStoredPlaces(designs[name]!(), catalog);
    expect(designIssues(design, catalog)).toEqual([]);
    // Its stored tree survives a re-derivation from the geometry: every stored link is a join, and nothing comes loose.
    const again = retree(design, catalog, rootOf(design).id);
    expect(again.loose).toEqual([]);
    expect(again.rocket.parts.map((part) => [part.id, part.attachedTo?.instanceId ?? null])).toEqual(design.parts.map((part) => [part.id, part.attachedTo?.instanceId ?? null]));
    const joins = new Set(joinsOf(design, catalog).flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
    for (const part of design.parts) if (part.attachedTo) expect(joins.has(`${part.id}|${part.attachedTo.instanceId}`), `${part.id} joins ${part.attachedTo.instanceId}`).toBe(true);

    for (const part of design.parts) {
      if (part.attachedTo === null) continue;
      const lifted = lift(design, catalog, part.id)!;
      const back = mergePiece(lifted.rest, lifted.piece, catalog, lifted.at.x, lifted.at.y, lifted);
      expect(back.ok, `${name}: putting ${part.id} back`).toBe(true);
      if (!back.ok) continue;
      expect(back.loose).toEqual([]);
      // The same parts, in the same order, with the same links, twins and stages.
      expect(back.rocket.parts.map((p) => [p.id, p.attachedTo?.instanceId ?? null, p.mirror ?? null, p.stage ?? null, p.params ?? null])).toEqual(
        design.parts.map((p) => [p.id, p.attachedTo?.instanceId ?? null, p.mirror ?? null, p.stage ?? null, p.params ?? null]),
      );
      expect(assemble(back.rocket, catalog).allParts.length).toBe(design.parts.length);
    }
  });
});
