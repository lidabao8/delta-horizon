import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket, testCatalog } from '../testing/catalog';
import { assemblyFigures } from '../testing/assemblyFigures';
import { golden, normalise, record, type Script } from '../testing/golden';
import { testSim } from '../testing/sim';
import { defaultParams } from '../vessel/builder';
import { mergePiece, newPiece, rectsOf, turned } from '../vessel/freeBuilder';
import { withStoredPlaces } from '../vessel/placement';
import { findScenario } from './scenarios';

/**
 * Golden records for rockets made with the free builder (Milestone SFS): a
 * tank lying on its side hung from the starter rocket, and an engine lying on
 * its side beside an upright one. Recorded when the physics of each was
 * checked by hand (see `sideways.test.ts` and `sidewaysThrust.test.ts`); every
 * number must match bit for bit. To record:
 * `UPDATE_GOLDEN=1 npx vitest run src/sim/world/goldenFree.test.ts`.
 */
const sim = testSim();
const catalog = testCatalog();
const EVERY = 120;

function hung(base: Blueprint, onId: string, partId: string, turns: number, params = defaultParams(catalog, partId)): Blueprint {
  const target = rectsOf(base, catalog).get(onId)!;
  let piece = newPiece(catalog, partId, params);
  for (let i = 0; i < turns; i += 1) piece = turned(piece);
  const size = rectsOf(piece, catalog).values().next().value!;
  const x = target.x1 + (size.x1 - size.x0) / 2;
  const y = (target.y0 + target.y1) / 2;
  const merged = mergePiece(base, piece, catalog, x, y);
  if (!merged.ok) throw new Error(merged.reason);
  return { ...merged.rocket, name: `${base.name} with a ${partId} on its side` };
}

const designs: Record<string, () => Blueprint> = {
  'lying-tank': () => hung(withStoredPlaces(starterRocket(), catalog), 'lander-tank', 'tank', 1, { diameterM: 1, lengthM: 1 }),
  'side-engine': () => hung(withStoredPlaces(starterRocket(), catalog), 'lander-tank', 'engine-a', 1),
};

const ascent: Script = (tick) => (tick === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 1 }] : []);

describe('golden regression: rockets with parts on their side', () => {
  it.each(Object.keys(designs))('%s: its figures', (name) => {
    const fresh = () => assemblyFigures(designs[name]!());
    expect(normalise(fresh())).toEqual(golden(`golden/free/assembly-${name}.json`, fresh));
  });

  it.each(Object.keys(designs))('%s: a short ascent from the pad', (name) => {
    const fresh = () => {
      const { checkpoints, events } = record(findScenario('pad').build(sim, designs[name]!()), sim, ascent, 600, EVERY);
      return { checkpoints, events };
    };
    expect(normalise(fresh())).toEqual(golden(`golden/free/flight-${name}.json`, fresh));
  }, 60_000);

  it('the designs are what they are named for', () => {
    expect(designs['lying-tank']!().parts.some((part) => part.place?.rot === 1 && part.partId === 'tank' && part.id !== 'lander-tank')).toBe(true);
    expect(designs['side-engine']!().parts.some((part) => part.place?.rot === 1 && part.partId === 'engine-a')).toBe(true);
  });
});
