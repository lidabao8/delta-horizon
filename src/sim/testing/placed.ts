import type { Blueprint, Place } from '../data/blueprintSchema';
import { stackPlaces } from '../vessel/placement';
import { testCatalog } from './catalog';

/**
 * Test support: a blueprint with a `place` on every part. Each part starts
 * where the stacking rules put it, then `overrides` replace fields of chosen
 * parts (a turn, a new spot), and `stages` give stage numbers.
 */
export function withPlaces(blueprint: Blueprint, overrides: Readonly<Record<string, Partial<Place>>>, stages: Readonly<Record<string, number>> = {}): Blueprint {
  const base = stackPlaces(blueprint, testCatalog());
  return {
    ...blueprint,
    parts: blueprint.parts.map((part) => ({
      ...part,
      ...(stages[part.id] !== undefined ? { stage: stages[part.id]! } : {}),
      place: { ...base.get(part.id)!, ...overrides[part.id] },
    })),
  };
}
