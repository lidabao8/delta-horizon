import { withoutPlaces } from './placement';
import { describe, expect, it } from 'vitest';
import { golden, normalise } from '../testing/golden';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { addPart, addSidePart, movePart, moveSidePart, newDesign, removePart, resizeTank, setCrossfeed, setStage, setThrustLimit } from './builder';

/**
 * Milestone 5, step A0: what the builder's operations gave before the builder
 * was reworked, recorded on their own (never re-recorded). Milestone 5 adds
 * section operations and a workbench around these; every result here must
 * stay exactly as it is.
 *
 * To record (only when a change to the operations is meant):
 * `UPDATE_GOLDEN=1 npx vitest run src/sim/vessel/builderRecord.test.ts`.
 */

const catalog = testCatalog();

function script() {
  const results: Record<string, unknown> = {};
  // From nothing.
  let design = newDesign('Built', catalog);
  design = addPart(design, catalog, 'tank', 1).blueprint;
  design = addPart(design, catalog, 'engine-a', 2).blueprint;
  design = addPart(design, catalog, 'decoupler', 2).blueprint;
  design = addPart(design, catalog, 'parachute', 0).blueprint;
  results['built'] = design;
  results['moved'] = movePart(design, 'decoupler-1', 5);
  results['resized'] = resizeTank(design, catalog, 'tank-1', { diameterM: 1.8, lengthM: 3.1 });
  results['limited'] = setThrustLimit(design, catalog, 'engine-a-1', 0.4);
  results['removed'] = removePart(design, catalog, 'decoupler-1');
  // The starter rocket edited.
  const starter = withoutPlaces(starterRocket());
  results['starterStaged'] = setStage(starter, catalog, 'lander-engine', 0);
  results['starterWithoutChute'] = removePart(starter, catalog, 'parachute');
  // A booster rocket: side parts, mirror twins, crossfeed.
  const boosted = boosterRocket({});
  const decoupler = boosted.parts.find((part) => catalog.parts[part.partId]?.radialDecoupler)!;
  results['boosted'] = boosted;
  results['boostedCrossfeed'] = setCrossfeed(boosted, catalog, decoupler.id, true);
  results['boostedSlid'] = moveSidePart(boosted, decoupler.id, 0.5);
  results['boostedLessBooster'] = removePart(boosted, catalog, decoupler.id);
  const withLegs = addSidePart(starter, catalog, 'landing-leg', 'lander-tank', 'left', 0.6, true);
  results['legs'] = withLegs.blueprint;
  return normalise(results);
}

describe('the builder operations, as they were before Milestone 5', () => {
  it('give the recorded designs', () => {
    const recorded = golden('golden/builder-ops.json', script);
    expect(script()).toEqual(recorded);
  });
});
