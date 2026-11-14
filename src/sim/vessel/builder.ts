import type { Blueprint, PartInstance, PartParams } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { clamp } from '../math/angles';
import { blueprintFromStack, type StackEntry } from './blueprint';
import { coreColumn } from './tree';

/**
 * The builder's operations. Each takes a blueprint and returns a new one;
 * none changes its input. The stack is treated as a list, top first.
 */

export const MIN_THRUST_LIMIT = 0.01;

const toEntries = (blueprint: Blueprint): StackEntry[] =>
  coreColumn(blueprint).map((part: PartInstance) => ({
    id: part.id,
    partId: part.partId,
    ...(part.params ? { params: part.params } : {}),
  }));

const rebuild = (blueprint: Blueprint, entries: readonly StackEntry[]): Blueprint =>
  blueprintFromStack(blueprint.name, entries);

/** An instance id not yet used in the blueprint: "tank-1", "tank-2" and so on. */
function freshId(blueprint: Blueprint, partId: string): string {
  const used = new Set(blueprint.parts.map((part) => part.id));
  for (let n = 1; ; n += 1) {
    const id = `${partId}-${n}`;
    if (!used.has(id)) return id;
  }
}

/** A new design: a capsule on its own. */
export function newDesign(name: string, catalog: Catalog): Blueprint {
  const capsule = catalog.partList.find((part) => part.command);
  if (!capsule) throw new Error('The part catalog has no capsule.');
  return blueprintFromStack(name, [{ id: `${capsule.id}-1`, partId: capsule.id }]);
}

export interface Added {
  readonly blueprint: Blueprint;
  /** The instance id of the new part. */
  readonly id: string;
}

/**
 * Inserts a new part so that it ends up at position `index` in the stack
 * (0 is the top; the stack's length is below everything). A tank starts at
 * its default size and an engine at full thrust.
 */
export function addPart(blueprint: Blueprint, catalog: Catalog, partId: string, index: number): Added {
  const def = catalog.parts[partId];
  if (!def) throw new Error(`Unknown part "${partId}".`);
  const entries = toEntries(blueprint);
  const id = freshId(blueprint, partId);
  const params: PartParams | undefined = def.tank
    ? { diameterM: def.diameterM, lengthM: def.heightM }
    : def.engine
      ? { thrustLimit: 1 }
      : undefined;
  entries.splice(clamp(index, 0, entries.length), 0, { id, partId, ...(params ? { params } : {}) });
  return { blueprint: rebuild(blueprint, entries), id };
}

/** Removes a part. The last part cannot be removed: a blueprint is never empty. */
export function removePart(blueprint: Blueprint, id: string): Blueprint {
  const entries = toEntries(blueprint);
  if (entries.length <= 1 || !entries.some((entry) => entry.id === id)) return blueprint;
  return rebuild(blueprint, entries.filter((entry) => entry.id !== id));
}

/**
 * Moves a part to sit at position `index` of the stack as it is before the
 * move (so "between parts 2 and 3" is index 3 wherever the part started).
 */
export function movePart(blueprint: Blueprint, id: string, index: number): Blueprint {
  const entries = toEntries(blueprint);
  const from = entries.findIndex((entry) => entry.id === id);
  if (from === -1) return blueprint;
  const target = clamp(index, 0, entries.length);
  const to = target > from ? target - 1 : target;
  if (to === from) return blueprint;
  const [moved] = entries.splice(from, 1);
  entries.splice(to, 0, moved!);
  return rebuild(blueprint, entries);
}

function withParams(blueprint: Blueprint, id: string, change: (params: PartParams) => PartParams): Blueprint {
  return rebuild(
    blueprint,
    toEntries(blueprint).map((entry) => (entry.id === id ? { ...entry, params: change(entry.params ?? {}) } : entry)),
  );
}

const instance = (blueprint: Blueprint, id: string): PartInstance | undefined =>
  blueprint.parts.find((part) => part.id === id);

/** Sets a tank's size, kept within the range the part allows. Other parts are left alone. */
export function resizeTank(
  blueprint: Blueprint,
  catalog: Catalog,
  id: string,
  size: { readonly diameterM?: number; readonly lengthM?: number },
): Blueprint {
  const part = instance(blueprint, id);
  const def = part ? catalog.parts[part.partId] : undefined;
  if (!part || !def?.tank) return blueprint;
  const tank = def.tank;
  return withParams(blueprint, id, (params) => ({
    ...params,
    diameterM: clamp(size.diameterM ?? params.diameterM ?? def.diameterM, tank.minDiameterM, tank.maxDiameterM),
    lengthM: clamp(size.lengthM ?? params.lengthM ?? def.heightM, tank.minLengthM, tank.maxLengthM),
  }));
}

/** Sets an engine's thrust limit, kept within 1–100%. Other parts are left alone. */
export function setThrustLimit(blueprint: Blueprint, catalog: Catalog, id: string, thrustLimit: number): Blueprint {
  const part = instance(blueprint, id);
  if (!part || !catalog.parts[part.partId]?.engine) return blueprint;
  return withParams(blueprint, id, (params) => ({ ...params, thrustLimit: clamp(thrustLimit, MIN_THRUST_LIMIT, 1) }));
}

/** Renames the design. A blank name is ignored. */
export function renameDesign(blueprint: Blueprint, name: string): Blueprint {
  const trimmed = name.trim();
  return trimmed && trimmed !== blueprint.name ? { ...blueprint, name: trimmed } : blueprint;
}
