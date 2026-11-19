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
      // Only parts with a left and a right (side parts, radial decouplers, ports) can be mirrored.
      flip: links.get(part.instanceId)?.node === 'right' && Boolean(part.def.sideMount || part.def.radialDecoupler || part.def.dockingPort),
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
    } else if (blueprint.parts.some((part) => part.place)) {
      // The schema refuses this; reaching it is a bug (a half-edited blueprint), and silently re-placing would lose places and turns.
      throw new Error(`Blueprint "${blueprint.name}" has places on some parts but not all.`);
    } else {
      places = stackPlaces(blueprint, catalog);
    }
    perCatalog.set(blueprint, places);
  }
  return places;
}

/**
 * The blueprint with a `place` on every part: itself when it has them, otherwise with the stacking rules' places written in.
 * Applied when an old design or save is loaded (format 4), so everything that is stored carries its places.
 */
export function withStoredPlaces(blueprint: Blueprint, catalog: Catalog): Blueprint {
  if (blueprint.parts.every((part) => part.place)) return blueprint;
  const places = stackPlaces(blueprint, catalog);
  return { ...blueprint, parts: blueprint.parts.map((part) => ({ ...part, place: places.get(part.id)! })) };
}

/** The blueprint with every part's `place` removed: what the builder returns until it writes places itself. */
export function withoutPlaces(blueprint: Blueprint): Blueprint {
  if (blueprint.parts.every((part) => !part.place)) return blueprint;
  return { ...blueprint, parts: blueprint.parts.map(({ place: _place, ...rest }) => rest) };
}
