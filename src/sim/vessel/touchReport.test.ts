import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket, comparisonBoosted, comparisonStack, lumenRocket, orbiter, sounder, spaceHopper } from '../testing/designs';
import { legLander } from '../testing/landers';
import { rcsCraft } from '../testing/rcs';
import { tanker, tug } from '../testing/docking';
import { nonTreeTouches } from '../testing/touches';
import { assemble } from './assemble';
import { addPart, addSidePart } from './builder';

/**
 * Milestone SFS, F0: every geometric touch that is not an attachment-tree edge,
 * for every existing design. The builder will work joins out from geometry; the
 * sim never does. Where a design has such a touch, a geometry-derived join would
 * differ from its stored tree, and the record below says where.
 */
const catalog = testCatalog();
const designs: Record<string, () => Blueprint> = {
  sounder: () => sounder,
  spaceHopper: () => spaceHopper,
  orbiter: () => orbiter,
  lumen: () => lumenRocket('Lumen', 0.5),
  boosters: () => boosterRocket({}),
  'boosters-crossfeed-upper': () => boosterRocket({ crossfeed: true, upperStage: true }),
  'one-booster': () => boosterRocket({ sides: ['left'] }),
  boosted: () => comparisonBoosted(false),
  asparagus: () => comparisonBoosted(true),
  comparison: () => comparisonStack(6),
  rcs: () => rcsCraft(),
  legs: () => legLander(),
  tug: () => tug({ sidePort: true }),
  tanker: () => tanker(),
  starter: () => starterRocket(),
  nose: () => addPart(starterRocket(), catalog, 'nose-cone', 0).blueprint,
  sides: () => {
    let design = boosterRocket({});
    design = addSidePart(design, catalog, 'landing-leg', 'core', 'left', 3, true).blueprint;
    design = addSidePart(design, catalog, 'rcs-block', 'core', 'left', 1, true).blueprint;
    return addSidePart(design, catalog, 'side-docking-port', 'capsule', 'left', 0.5, false).blueprint;
  },
};

describe('geometric touches that are not tree edges, for every existing design', () => {
  it('prints and records them', () => {
    const report = Object.fromEntries(Object.entries(designs).map(([name, make]) => [name, nonTreeTouches(assemble(make(), catalog)).map(([a, b]) => `${a}~${b}`)]));
    if (process.env['SHOW_TOUCHES']) process.stderr.write(`${JSON.stringify(report, null, 1)}\n`);
    expect(report).toEqual(EXPECTED);
  });
});

const none: string[] = [];
const EXPECTED: Record<string, string[]> = {
  sounder: none,
  spaceHopper: none,
  orbiter: none,
  lumen: none,
  boosters: none,
  'boosters-crossfeed-upper': none,
  'one-booster': none,
  boosted: none,
  asparagus: none,
  comparison: none,
  rcs: none,
  // The leg lander's legs sit beside its engine: a geometry-derived join would tie the engine to both legs.
  legs: ['engine~leg-l', 'engine~leg-r'],
  tug: none,
  tanker: none,
  starter: none,
  nose: none,
  // The RCS blocks on the core sit against the boosters' tanks; the capsule's side port meets the left booster's nose cone
  // since the capsule became 1 m tall (2026-11-30).
  sides: ['nc-l~side-docking-port-1', 'bt-l~rcs-block-1', 'bt-r~rcs-block-2'],
};
