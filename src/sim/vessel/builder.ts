import { withoutPlaces } from './placement';
import type { AttachNode, Blueprint, PartInstance, PartParams } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { isStageable } from '../data/partSchema';
import { clamp } from '../math/angles';
import { blueprintFromStack } from './blueprint';
import { autoStage, hasManualStaging } from './staging';
import { crossfeedOf } from './sizing';

export { hasManualStaging };
import { columnThrough, coreColumn, sideChildren } from './tree';

/**
 * The builder's operations. Each takes a blueprint and returns a new one;
 * none changes its input.
 *
 * A design is columns of main parts: the core column, and side columns held
 * by radial decouplers. Within a column the parts are a list, top first, and
 * the operations keep the list's links (top root for the core; for a side
 * column, the held part stays held and the others chain up and down from it).
 * Side parts (radial decouplers, legs) sit on the side nodes of tanks and
 * capsules. Mirror twins are edited together.
 *
 * Staging: a design either has no stage numbers (the automatic sequence) or a
 * stage number on every part the stage key fires (staging the player edited).
 * Operations keep a manually staged design manually staged: new parts take the
 * stage the automatic sequence would give them, and the numbers are closed up.
 */

export const MIN_THRUST_LIMIT = 0.01;

/** Which column: the core (null), or the side column held by this radial decoupler. */
export type ColumnKey = string | null;

const byId = (blueprint: Blueprint, id: string): PartInstance | undefined => blueprint.parts.find((part) => part.id === id);

/** The part a radial decoupler holds in its side column, if any. */
const heldBy = (blueprint: Blueprint, decouplerId: string): PartInstance | undefined => sideChildren(blueprint, decouplerId)[0];

/**
 * Whether a column key names a column hanging from the side of a tank or
 * capsule with no decoupler (format 3): its key is the id of the part held,
 * where a decoupler's column is keyed by the decoupler. Needs the catalog to
 * tell the two apart; without it every key is taken for a decoupler's.
 */
const isSurfaceKey = (blueprint: Blueprint, column: string, catalog?: Catalog): boolean => {
  if (!catalog) return false;
  const key = byId(blueprint, column);
  return key !== undefined && !catalog.parts[key.partId]?.radialDecoupler;
};

/** The parts of a column, top first. */
export function columnParts(blueprint: Blueprint, column: ColumnKey, catalog?: Catalog): PartInstance[] {
  if (column === null) return coreColumn(blueprint);
  if (isSurfaceKey(blueprint, column, catalog)) return columnThrough(blueprint, byId(blueprint, column)!);
  const held = heldBy(blueprint, column);
  return held ? columnThrough(blueprint, held) : [];
}

/**
 * The column a main part is in: null for the core, the id of the radial
 * decoupler holding a side column, or the id of the held part of a column
 * hanging from the side of a tank or capsule (those links carry a height).
 */
export function columnOfPart(blueprint: Blueprint, id: string): ColumnKey {
  if (coreColumn(blueprint).some((part) => part.id === id)) return null;
  for (const part of blueprint.parts) {
    if (!part.attachedTo) continue;
    const parent = byId(blueprint, part.attachedTo.instanceId);
    const offAxis = (part.attachedTo.node === 'top' || part.attachedTo.node === 'bottom') && Boolean(part.attachedTo.acrossM);
    if (parent && (part.attachedTo.node === 'left' || part.attachedTo.node === 'right' || offAxis) && columnThrough(blueprint, part).some((p) => p.id === id)) {
      return part.attachedTo.alongM !== undefined || offAxis ? part.id : parent.id;
    }
  }
  return null;
}

/**
 * Relinks a column's parts in the order given, top first. In the core the top
 * part is the root. In a side column the held part stays held by the
 * decoupler (or, if it has gone, the part now nearest where it was).
 */
export function rechain(blueprint: Blueprint, column: ColumnKey, order: readonly PartInstance[], heldIndex = 0, catalog?: Catalog): Blueprint {
  blueprint = withoutPlaces(blueprint);
  const links = new Map<string, PartInstance['attachedTo']>();
  if (column !== null && isSurfaceKey(blueprint, column, catalog)) {
    // Hanging from the side of a tank or capsule: whichever part is held takes the old held part's link (side and height).
    const link = byId(blueprint, column)!.attachedTo!;
    const held = clamp(heldIndex, 0, order.length - 1);
    order.forEach((part, index) => {
      if (index === held) links.set(part.id, link);
      else if (index < held) links.set(part.id, { instanceId: order[index + 1]!.id, node: 'top' });
      else links.set(part.id, { instanceId: order[index - 1]!.id, node: 'bottom' });
    });
  } else if (column === null) {
    order.forEach((part, index) => links.set(part.id, index === 0 ? null : { instanceId: order[index - 1]!.id, node: 'bottom' }));
  } else {
    const decoupler = byId(blueprint, column)!;
    const side = decoupler.attachedTo?.node === 'right' ? 'right' : decoupler.attachedTo?.node === 'left' ? 'left' : (heldBy(blueprint, column)?.attachedTo?.node ?? 'left');
    const held = clamp(heldIndex, 0, order.length - 1);
    order.forEach((part, index) => {
      if (index === held) links.set(part.id, { instanceId: column, node: side as AttachNode });
      else if (index < held) links.set(part.id, { instanceId: order[index + 1]!.id, node: 'top' });
      else links.set(part.id, { instanceId: order[index - 1]!.id, node: 'bottom' });
    });
  }
  const inColumn = new Set(order.map((part) => part.id));
  const listed = column === null ? [...order, ...blueprint.parts.filter((part) => !inColumn.has(part.id))] : blueprint.parts;
  return {
    ...blueprint,
    parts: listed.map((part) => (links.has(part.id) ? { ...part, attachedTo: links.get(part.id)! } : part)),
  };
}

/** Index of the held part within its side column (0 for the core). */
export const heldIndexOf = (blueprint: Blueprint, column: ColumnKey, catalog?: Catalog): number => {
  if (column === null) return 0;
  if (isSurfaceKey(blueprint, column, catalog)) return columnParts(blueprint, column, catalog).findIndex((part) => part.id === column);
  const held = heldBy(blueprint, column);
  return held ? columnParts(blueprint, column).findIndex((part) => part.id === held.id) : 0;
};

/** An instance id not yet used in the blueprint: "tank-1", "tank-2" and so on. */
export function freshId(blueprint: Blueprint, partId: string, taken: ReadonlySet<string> = new Set()): string {
  const used = new Set([...blueprint.parts.map((part) => part.id), ...taken]);
  for (let n = 1; ; n += 1) {
    const id = `${partId}-${n}`;
    if (!used.has(id)) return id;
  }
}

/** A tank starts at its default size, an engine at full thrust. */
export const defaultParams = (catalog: Catalog, partId: string): PartParams | undefined => {
  const def = catalog.parts[partId]!;
  return def.tank ? { diameterM: def.diameterM, lengthM: def.heightM } : def.engine ? { thrustLimit: 1 } : undefined;
};

/** Closes up gaps in the stage numbers, keeping their order. */
export function compactStages(blueprint: Blueprint): Blueprint {
  const used = [...new Set(blueprint.parts.flatMap((part) => (part.stage === undefined ? [] : [part.stage])))].sort((a, b) => a - b);
  const renumber = new Map(used.map((stage, index) => [stage, index]));
  return { ...blueprint, parts: blueprint.parts.map((part) => (part.stage === undefined ? part : { ...part, stage: renumber.get(part.stage)! })) };
}

/**
 * After a structural change: a manually staged design gives its new parts the
 * stage the automatic sequence would (within the stages there are, or one
 * after them), and closes up the numbers. A design with automatic staging is
 * left without numbers.
 */
export function restage(before: Blueprint, after: Blueprint, catalog: Catalog): Blueprint {
  if (!hasManualStaging(before, catalog)) return after;
  const auto = autoStage(after, catalog);
  const highest = Math.max(-1, ...after.parts.flatMap((part) => (part.stage === undefined ? [] : [part.stage])));
  return compactStages({
    ...after,
    parts: after.parts.map((part) => {
      const def = catalog.parts[part.partId];
      if (!def || !isStageable(def) || part.stage !== undefined) return part;
      return { ...part, stage: clamp(byId(auto, part.id)!.stage!, 0, highest + 1) };
    }),
  });
}

/** Drops mirror links that point at parts no longer there. */
export const tidyMirrors = (blueprint: Blueprint): Blueprint => {
  const ids = new Set(blueprint.parts.map((part) => part.id));
  return {
    ...blueprint,
    parts: blueprint.parts.map((part) => {
      if (part.mirror === undefined || ids.has(part.mirror)) return part;
      const { mirror: _gone, ...rest } = part;
      return rest;
    }),
  };
};

/** A new design: a capsule on its own. */
export function newDesign(name: string, catalog: Catalog): Blueprint {
  const capsule = catalog.partList.find((part) => part.command);
  if (!capsule) throw new Error('The part catalog has no capsule.');
  return blueprintFromStack(name, [{ id: `${capsule.id}-1`, partId: capsule.id }]);
}

export interface Added {
  readonly blueprint: Blueprint;
  /** The instance id of the new part (the first, when a twin was added too). */
  readonly id: string;
}

/**
 * Inserts a new main part so that it ends up at position `index` in a column
 * (0 is the top; the column's length is below everything). Into a side
 * column whose decoupler has a mirror twin, with `symmetric`, the same part
 * goes into the twin's column too, as its mirror twin.
 */
export function addPart(
  blueprint: Blueprint,
  catalog: Catalog,
  partId: string,
  index: number,
  column: ColumnKey = null,
  symmetric = true,
): Added {
  blueprint = withoutPlaces(blueprint);
  const def = catalog.parts[partId];
  if (!def) throw new Error(`Unknown part "${partId}".`);
  if (def.sideMount) throw new Error(`"${def.name}" goes on the side of a part, not in a column.`);
  const params = defaultParams(catalog, partId);
  const id = freshId(blueprint, partId);

  const insert = (into: Blueprint, key: ColumnKey, newId: string, mirror?: string): Blueprint => {
    const order = columnParts(into, key, catalog);
    const held = heldIndexOf(into, key, catalog);
    const at = clamp(index, 0, order.length);
    const part: PartInstance = {
      id: newId,
      partId,
      ...(params ? { params } : {}),
      ...(mirror ? { mirror } : {}),
      attachedTo: null,
    };
    const withPart: Blueprint = { ...into, parts: [...into.parts, part] };
    order.splice(at, 0, part);
    // A part put above the held one shifts it down the list; the held part stays held.
    return rechain(withPart, key, order, order.length === 1 ? 0 : at <= held ? held + 1 : held, catalog);
  };

  const twinColumn = column !== null && symmetric ? byId(blueprint, column)?.mirror : undefined;
  let next: Blueprint;
  if (twinColumn) {
    const twinId = freshId(blueprint, partId, new Set([id]));
    next = insert(insert(blueprint, column, id, twinId), twinColumn, twinId, id);
  } else {
    next = insert(blueprint, column, id);
  }
  return { blueprint: restage(blueprint, next, catalog), id };
}

const opposite = (node: 'left' | 'right'): 'left' | 'right' => (node === 'left' ? 'right' : 'left');

/**
 * Puts a side part (a radial decoupler or a leg) on the `node` side of a tank
 * or capsule, `alongM` below its top. With `symmetric`, a twin goes on the
 * mirror place: the other side of the same part for the core, or the mirror
 * side of the parent's own twin.
 */
export function addSidePart(
  blueprint: Blueprint,
  catalog: Catalog,
  partId: string,
  parentId: string,
  node: 'left' | 'right',
  alongM: number,
  symmetric = true,
): Added {
  blueprint = withoutPlaces(blueprint);
  const def = catalog.parts[partId];
  if (!def) throw new Error(`Unknown part "${partId}".`);
  if (!def.sideMount) throw new Error(`"${def.name}" is not a side part.`);
  const parent = byId(blueprint, parentId);
  if (!parent) throw new Error(`No part "${parentId}".`);
  const id = freshId(blueprint, partId);
  const twinParent = symmetric ? (parent.mirror ?? parent.id) : null;
  const twinId = twinParent ? freshId(blueprint, partId, new Set([id])) : null;
  const parts: PartInstance[] = [
    { id, partId, ...(twinId ? { mirror: twinId } : {}), attachedTo: { instanceId: parentId, node, alongM } },
  ];
  if (twinId && twinParent) {
    parts.push({ id: twinId, partId, mirror: id, attachedTo: { instanceId: twinParent, node: opposite(node), alongM } });
  }
  return { blueprint: restage(blueprint, { ...blueprint, parts: [...blueprint.parts, ...parts] }, catalog), id };
}

/** Every part attached beyond `id` (away from the root), and `id` itself. */
export function subtree(blueprint: Blueprint, id: string): Set<string> {
  blueprint = withoutPlaces(blueprint);
  const ids = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const part of blueprint.parts) {
      if (!ids.has(part.id) && part.attachedTo && ids.has(part.attachedTo.instanceId)) {
        ids.add(part.id);
        grew = true;
      }
    }
  }
  return ids;
}

/**
 * Removes a part. A side part takes everything it holds (a radial decoupler,
 * its whole side column); a main part takes the side parts on it; the held
 * part of a side column takes the column and its decoupler. Twins go
 * together. The last part of the core cannot be removed: a blueprint is never
 * empty.
 */
export function removePart(blueprint: Blueprint, catalog: Catalog, id: string): Blueprint {
  blueprint = withoutPlaces(blueprint);
  const part = byId(blueprint, id);
  if (!part) return blueprint;
  const core = coreColumn(blueprint);

  const removing = new Set<string>();
  const columnsToRechain = new Map<ColumnKey, PartInstance[]>();
  const take = (targetId: string): void => {
    const target = byId(blueprint, targetId);
    if (!target) return;
    const link = target.attachedTo;
    const parent = link ? byId(blueprint, link.instanceId) : undefined;
    const onSide = link?.node === 'left' || link?.node === 'right';
    if (link && parent && (link.node === 'top' || link.node === 'bottom') && link.acrossM) {
      // The held part of a column off the axis on a face: it and everything beyond it (the whole column).
      for (const gone of subtree(blueprint, target.id)) removing.add(gone);
      return;
    }
    if (onSide && parent && catalog.parts[target.partId]?.sideMount) {
      // A side part: it and all it holds.
      for (const gone of subtree(blueprint, target.id)) removing.add(gone);
      return;
    }
    if (onSide && parent && !catalog.parts[parent.partId]?.radialDecoupler) {
      // The held part of a column hanging from the side of a tank or capsule: it and everything beyond it (the whole column).
      for (const gone of subtree(blueprint, target.id)) removing.add(gone);
      return;
    }
    if (onSide && parent) {
      // The held part of a side column: the column goes with its decoupler.
      take(parent.id);
      return;
    }
    // A main part in a column: it and the side parts on it; the column closes up.
    const column = core.some((p) => p.id === target.id) ? null : columnOfPart(blueprint, target.id);
    removing.add(target.id);
    for (const side of sideChildren(blueprint, target.id)) for (const gone of subtree(blueprint, side.id)) removing.add(gone);
    columnsToRechain.set(column, columnParts(blueprint, column, catalog));
  };
  take(id);
  if (part.mirror) take(part.mirror);
  if (removing.size === 0 || core.every((p) => removing.has(p.id))) return blueprint;

  let next: Blueprint = { ...blueprint, parts: blueprint.parts.filter((p) => !removing.has(p.id)) };
  for (const [column, before] of columnsToRechain) {
    if (column !== null && removing.has(column)) continue;
    const held = heldIndexOf(blueprint, column, catalog);
    const order = before.filter((p) => !removing.has(p.id)).map((p) => byId(next, p.id)!);
    if (order.length === 0) continue;
    // The held part is gone: the part below it (or above, if none) is held instead.
    const heldId = before[held]?.id;
    const newHeld = heldId && !removing.has(heldId) ? order.findIndex((p) => p.id === heldId) : Math.min(held, order.length - 1);
    next = rechain(next, column, order, newHeld, catalog);
  }
  next = tidyMirrors(next);
  return hasManualStaging(blueprint, catalog) ? compactStages(next) : next;
}

/**
 * Moves a main part to sit at position `index` of its column as it is before
 * the move (so "between parts 2 and 3" is index 3 wherever the part started).
 * Parts on its sides go with it.
 */
export function movePart(blueprint: Blueprint, id: string, index: number, catalog?: Catalog): Blueprint {
  blueprint = withoutPlaces(blueprint);
  const column = columnOfPart(blueprint, id);
  const order = columnParts(blueprint, column, catalog);
  const from = order.findIndex((part) => part.id === id);
  if (from === -1) return blueprint;
  const target = clamp(index, 0, order.length);
  const to = target > from ? target - 1 : target;
  if (to === from) return blueprint;
  const held = order[heldIndexOf(blueprint, column, catalog)]!.id;
  const [moved] = order.splice(from, 1);
  order.splice(to, 0, moved!);
  return rechain(blueprint, column, order, order.findIndex((part) => part.id === held), catalog);
}

/** Moves a side part (and its twin) to `alongM` below the top of its parent. */
export function moveSidePart(blueprint: Blueprint, id: string, alongM: number): Blueprint {
  blueprint = withoutPlaces(blueprint);
  const part = byId(blueprint, id);
  if (!part?.attachedTo || part.attachedTo.alongM === undefined || part.attachedTo.alongM === alongM) return blueprint;
  const ids = new Set([id, ...(part.mirror ? [part.mirror] : [])]);
  return {
    ...blueprint,
    parts: blueprint.parts.map((p) => (ids.has(p.id) && p.attachedTo ? { ...p, attachedTo: { ...p.attachedTo, alongM } } : p)),
  };
}

/** Changes the params of a part and its twin. */
function withParams(blueprint: Blueprint, id: string, change: (params: PartParams) => PartParams): Blueprint {
  const part = byId(blueprint, id);
  const ids = new Set([id, ...(part?.mirror ? [part.mirror] : [])]);
  return { ...blueprint, parts: blueprint.parts.map((p) => (ids.has(p.id) ? { ...p, params: change(p.params ?? {}) } : p)) };
}

/** Sets a tank's or nose cone's size (and its twin's), kept within the range the part allows. Other parts are left alone. */
export function resizeTank(
  blueprint: Blueprint,
  catalog: Catalog,
  id: string,
  size: { readonly diameterM?: number; readonly lengthM?: number },
): Blueprint {
  blueprint = withoutPlaces(blueprint);
  const part = byId(blueprint, id);
  const def = part ? catalog.parts[part.partId] : undefined;
  // A tank, or a part sized like one (the nose cone).
  const tank = def?.tank ?? def?.resize;
  if (!part || !def || !tank) return blueprint;
  return withParams(blueprint, id, (params) => ({
    ...params,
    diameterM: clamp(size.diameterM ?? params.diameterM ?? def.diameterM, tank.minDiameterM, tank.maxDiameterM),
    lengthM: clamp(size.lengthM ?? params.lengthM ?? def.heightM, tank.minLengthM, tank.maxLengthM),
  }));
}

/**
 * Sets whether a beam or panel (and its twin) draws in front of the other parts or behind them (2026-12-20). The catalog's own
 * choice is stored as no param, so a design only carries the setting where the player changed it. Other parts are left alone.
 */
export function setBeamLayer(blueprint: Blueprint, catalog: Catalog, id: string, layer: 'front' | 'behind'): Blueprint {
  const part = byId(blueprint, id);
  const def = part ? catalog.parts[part.partId] : undefined;
  if (!def?.beam) return blueprint;
  const fallback = def.beam.layer ?? 'behind';
  return withParams(blueprint, id, ({ layer: _old, ...params }) => (layer === fallback ? params : { ...params, layer }));
}

/** Sets an engine's thrust limit (and its twin's), kept within 1–100%. Other parts are left alone. */
export function setThrustLimit(blueprint: Blueprint, catalog: Catalog, id: string, thrustLimit: number): Blueprint {
  const part = byId(blueprint, id);
  if (!part || !catalog.parts[part.partId]?.engine) return blueprint;
  return withParams(blueprint, id, (params) => ({ ...params, thrustLimit: clamp(thrustLimit, MIN_THRUST_LIMIT, 1) }));
}

/** Turns a radial decoupler's crossfeed (and its twin's) on or off. Other parts are left alone. */
export function setCrossfeed(blueprint: Blueprint, catalog: Catalog, id: string, crossfeed: boolean): Blueprint {
  const part = byId(blueprint, id);
  const def = catalog.parts[part?.partId ?? ''];
  if (!part || !def?.radialDecoupler || crossfeedOf(def, part.params) === crossfeed) return blueprint;
  return withParams(blueprint, id, (params) => ({ ...params, crossfeed }));
}

/** Paints a tank (and its twin) in a colour scheme (Milestone LF); null goes back to the plain white. Drawing only. */
export function setSkin(blueprint: Blueprint, catalog: Catalog, id: string, skin: string | null): Blueprint {
  const part = byId(blueprint, id);
  if (!part || !catalog.parts[part.partId]?.tank || (part.params?.skin ?? null) === skin) return blueprint;
  return withParams(blueprint, id, ({ skin: _old, ...params }) => (skin === null ? params : { ...params, skin }));
}

/** Chooses whether a landing leg (and its twin) is out when the vessel leaves the pad; off is the default, retracted. */
export function setLegDeployedAtLaunch(blueprint: Blueprint, catalog: Catalog, id: string, deployed: boolean): Blueprint {
  const part = byId(blueprint, id);
  if (!part || !catalog.parts[part.partId]?.leg || Boolean(part.params?.deployedAtLaunch) === deployed) return blueprint;
  return withParams(blueprint, id, ({ deployedAtLaunch: _old, ...params }) => (deployed ? { ...params, deployedAtLaunch: true } : params));
}

/** Tapers a stack decoupler (and its twin): `topFraction` is its top width over its bottom width, 0.4 to 1; 1 makes it a cylinder again. */
export function setTaper(blueprint: Blueprint, catalog: Catalog, id: string, topFraction: number): Blueprint {
  const part = byId(blueprint, id);
  const def = part ? catalog.parts[part.partId] : undefined;
  if (!part || !def?.decoupler || !def.resize) return blueprint;
  const fraction = clamp(topFraction, 0.4, 1);
  if ((part.params?.topFraction ?? 1) === fraction) return blueprint;
  return withParams(blueprint, id, ({ topFraction: _old, ...params }) => (fraction >= 1 ? params : { ...params, topFraction: fraction }));
}

/** Sets an Inflatable Sphere's inflated diameter (Milestone F), clamped to the part's range; the default size keeps no param. */
export function setInflatedDiameter(blueprint: Blueprint, catalog: Catalog, id: string, diameterM: number): Blueprint {
  const part = byId(blueprint, id);
  const range = part ? catalog.parts[part.partId]?.tank?.inflatable : undefined;
  if (!part || !range || part.params?.inflated === true) return blueprint;
  const size = clamp(diameterM, range.minDiameterM, range.maxDiameterM);
  if ((part.params?.inflatedDiameterM ?? range.defaultDiameterM) === size) return blueprint;
  return withParams(blueprint, id, ({ inflatedDiameterM: _old, ...params }) => (size === range.defaultDiameterM ? params : { ...params, inflatedDiameterM: size }));
}

/**
 * Moves a part the stage key fires (and its twin) into stage `stage`; one past
 * the last stage makes a new last stage. The design keeps its stage numbers
 * from then on (manual staging), closed up so there are no empty stages.
 */
export function setStage(blueprint: Blueprint, catalog: Catalog, id: string, stage: number): Blueprint {
  const numbered = hasManualStaging(blueprint, catalog) ? blueprint : autoStage(blueprint, catalog);
  const part = byId(numbered, id);
  if (!part || part.stage === undefined) return blueprint;
  const ids = new Set([id, ...(part.mirror ? [part.mirror] : [])]);
  return compactStages({ ...numbered, parts: numbered.parts.map((p) => (ids.has(p.id) ? { ...p, stage: Math.max(0, stage) } : p)) });
}

/** Back to the automatic staging sequence: the design's stage numbers are dropped. */
export function resetStaging(blueprint: Blueprint): Blueprint {
  if (!blueprint.parts.some((part) => part.stage !== undefined)) return blueprint;
  return { ...blueprint, parts: blueprint.parts.map(({ stage: _stage, ...part }) => part) };
}

/** Renames the design. A blank name is ignored. */
export function renameDesign(blueprint: Blueprint, name: string): Blueprint {
  const trimmed = name.trim();
  return trimmed && trimmed !== blueprint.name ? { ...blueprint, name: trimmed } : blueprint;
}
