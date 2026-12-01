import type { Blueprint, Place } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { assembleStack } from './stackAssemble';
import { sizePart } from './sizing';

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
  if (blueprint.parts.every((part) => part.place)) return closeChuteGaps(blueprint, catalog);
  const places = stackPlaces(blueprint, catalog);
  return { ...blueprint, parts: blueprint.parts.map((part) => ({ ...part, place: places.get(part.id)! })) };
}

/** The blueprint with every part's `place` removed: what the builder returns until it writes places itself. */
export function withoutPlaces(blueprint: Blueprint): Blueprint {
  if (blueprint.parts.every((part) => !part.place)) return blueprint;
  return { ...blueprint, parts: blueprint.parts.map(({ place: _place, ...rest }) => rest) };
}

/**
 * The parachute was made shorter (2026-12-01: 0.5 m to 0.25 m tall). A stored design keeps the old centre, which would leave the
 * chute floating clear of the part it sits on; such a chute (and anything on it) is moved back flush. Only an upright chute on an
 * upright part's top or bottom face, with a gap of up to 0.3 m, is moved; anything else is returned as it is.
 */
export function closeChuteGaps(blueprint: Blueprint, catalog: Catalog): Blueprint {
  const byId = new Map(blueprint.parts.map((part) => [part.id, part]));
  const shifts = new Map<string, number>();
  for (const part of blueprint.parts) {
    const link = part.attachedTo;
    if (!catalog.parts[part.partId]?.parachute || !link || (link.node !== 'top' && link.node !== 'bottom') || link.acrossM) continue;
    const parent = byId.get(link.instanceId);
    if (!part.place || !parent?.place || part.place.rot !== 0 || parent.place.rot !== 0) continue;
    const sign = link.node === 'top' ? 1 : -1;
    const wantY = parent.place.y + sign * (sizePart(parent, blueprint, catalog).heightM / 2 + sizePart(part, blueprint, catalog).heightM / 2);
    const gap = (part.place.y - wantY) * sign;
    if (gap <= 0.02 || gap > 0.3) continue;
    // The chute and everything beyond it.
    const moving = new Set([part.id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const other of blueprint.parts) if (!moving.has(other.id) && other.attachedTo && moving.has(other.attachedTo.instanceId)) (moving.add(other.id), (grew = true));
    }
    for (const id of moving) shifts.set(id, wantY - part.place.y);
  }
  if (shifts.size === 0) return blueprint;
  return { ...blueprint, parts: blueprint.parts.map((part) => (shifts.has(part.id) && part.place ? { ...part, place: { ...part.place, y: part.place.y + shifts.get(part.id)! } } : part)) };
}
