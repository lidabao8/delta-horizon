import type { Blueprint, Place } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { assembleStack } from './stackAssemble';

/**
 * Where every part of a blueprint sits (Milestone SFS). A blueprint whose
 * parts all carry a `place` is placed by them. One with none is placed by
 * the stacking rules, which read only the attachment tree: that is how old
 * designs get their places at migration, and how a blueprint the builder has
 * just edited (it does not write places yet) is placed.
 *
 * Positions are `x` right and `y` up, in meters from the root part's centre.
 */

/** The places the stacking rules give a blueprint: its current assembly, read off. */
export function stackPlaces(blueprint: Blueprint, catalog: Catalog): Map<string, Place> {
  const assembly = assembleStack(blueprint, catalog);
  const rootId = blueprint.parts.find((part) => part.attachedTo === null)?.id;
  const root = assembly.allParts.find((part) => part.instanceId === rootId);
  const links = new Map(blueprint.parts.map((part) => [part.id, part.attachedTo]));
  const places = new Map<string, Place>();
  for (const part of assembly.allParts) {
    // `0 - x` and `a - a`, never a negation or a missing term, so a zero stays +0.
    places.set(part.instanceId, {
      x: 0 - (part.acrossM - (root?.acrossM ?? 0)),
      y: part.centreM - (root?.centreM ?? 0),
      rot: 0,
      flip: links.get(part.instanceId)?.node === 'right',
    });
  }
  return places;
}

const cache = new WeakMap<Catalog, WeakMap<Blueprint, ReadonlyMap<string, Place>>>();

/** The place of every part: the stored ones when every part has one, otherwise the stacking rules'. Cached per blueprint object. */
export function placesOf(blueprint: Blueprint, catalog: Catalog): ReadonlyMap<string, Place> {
  let perCatalog = cache.get(catalog);
  if (!perCatalog) {
    perCatalog = new WeakMap();
    cache.set(catalog, perCatalog);
  }
  let places = perCatalog.get(blueprint);
  if (!places) {
    if (blueprint.parts.every((part) => part.place)) {
      places = new Map(blueprint.parts.map((part) => [part.id, part.place!]));
    } else if (blueprint.parts.some((part) => part.place && (part.place.rot !== 0))) {
      // The stacking rules cannot place a turned part: a blueprint that mixes placed and unplaced parts must not lose its turns silently.
      throw new Error(`Blueprint "${blueprint.name}" has turned parts but not every part has a place.`);
    } else {
      places = stackPlaces(blueprint, catalog);
    }
    perCatalog.set(blueprint, places);
  }
  return places;
}
