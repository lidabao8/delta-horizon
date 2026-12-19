import { describe, expect, it } from 'vitest';
import { testCatalog } from '../testing/catalog';
import type { Blueprint } from '../data/blueprintSchema';
import { joinsOf, overlapsOf, rectsOf, retree } from './freeBuilder';
import { assemblePlaced } from './placed';
import { overlapIssues } from './overlap';

/** A decoupler tucked up under an engine (2026-12-11): joined, not overlapping, by up to the decoupler's own height. */
describe('a decoupler tucked under an engine', () => {
  const catalog = testCatalog();
  const engineH = catalog.parts['engine-a']!.heightM;
  const decouplerH = catalog.parts['decoupler']!.heightM;
  /** An engine standing with its bottom at 0 and a decoupler whose top is `depthM` up into it. */
  const pair = (depthM: number): Blueprint => ({
    formatVersion: 5,
    name: 'Tuck',
    parts: [
      { id: 'engine', partId: 'engine-a', attachedTo: null, place: { x: 0, y: engineH / 2, rot: 0, flip: false } },
      { id: 'dec', partId: 'decoupler', attachedTo: { instanceId: 'engine', node: 'bottom' }, place: { x: 0, y: depthM - decouplerH / 2, rot: 0, flip: false } },
    ],
  });

  it.each([0, decouplerH / 2, decouplerH])('joins and does not overlap when tucked %f m up', (depth) => {
    const blueprint = pair(depth);
    expect(joinsOf(blueprint, catalog)).toEqual([['engine', 'dec']]);
    expect(overlapsOf(blueprint, catalog)).toEqual([]);
    const places = new Map(blueprint.parts.map((part) => [part.id, part.place!]));
    expect(overlapIssues(assemblePlaced(blueprint, catalog, places))).toEqual([]);
  });

  it('overlaps when pushed up further than its own height', () => {
    const blueprint = pair(decouplerH + 0.125);
    expect(overlapsOf(blueprint, catalog)).toHaveLength(1);
    expect(joinsOf(blueprint, catalog)).toEqual([]);
  });

  it('only a stack decoupler under an engine tucks: a tank pushed into an engine still overlaps', () => {
    const blueprint: Blueprint = {
      ...pair(0.125),
      parts: [pair(0.125).parts[0]!, { id: 'tank', partId: 'tank', attachedTo: { instanceId: 'engine', node: 'bottom' }, place: { x: 0, y: 0.125 - 0.5, rot: 0, flip: false }, params: { diameterM: 1, lengthM: 1 } }],
    };
    expect(rectsOf(blueprint, catalog).size).toBe(2);
    expect(overlapsOf(blueprint, catalog)).toHaveLength(1);
  });

  it('a stage under a decoupler tucked all the way up hangs from the decoupler, not the engine (2026-12-19)', () => {
    // The decoupler's bottom is level with the engine's: the tank under it touches both.
    const blueprint: Blueprint = {
      formatVersion: 5,
      name: 'Tuck',
      parts: [
        { id: 'engine', partId: 'engine-a', attachedTo: null, place: { x: 0, y: engineH / 2, rot: 0, flip: false } },
        { id: 'dec', partId: 'decoupler', attachedTo: { instanceId: 'engine', node: 'bottom' }, place: { x: 0, y: decouplerH / 2, rot: 0, flip: false } },
        { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 1 }, attachedTo: { instanceId: 'engine', node: 'bottom' }, place: { x: 0, y: -0.5, rot: 0, flip: false } },
      ],
    };
    expect(joinsOf(blueprint, catalog)).toEqual([['engine', 'dec'], ['dec', 'tank']]);
    const tank = retree(blueprint, catalog, 'engine').rocket.parts.find((part) => part.id === 'tank')!;
    expect(tank.attachedTo!.instanceId).toBe('dec');
  });
});
