import type { Blueprint, PartInstance } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';

/**
 * Walking a blueprint's attachment tree. Kept apart from `blueprint.ts` so
 * that both the blueprint rules and the assembly can use it.
 */

/** The part attached to `parentId` on `node`, for the top and bottom nodes (which hold one part each on the axis; parts off the axis start columns of their own). */
const childOn = (blueprint: Blueprint, parentId: string, node: 'top' | 'bottom'): PartInstance | undefined =>
  blueprint.parts.find((part) => part.attachedTo?.instanceId === parentId && part.attachedTo.node === node && !part.attachedTo.acrossM);

/**
 * The column a part belongs to, top first: the part, everything stacked on
 * its top node and up, and everything on its bottom node and down. Side
 * nodes are not followed.
 */
export function columnThrough(blueprint: Blueprint, part: PartInstance): PartInstance[] {
  const above: PartInstance[] = [];
  for (let next = childOn(blueprint, part.id, 'top'); next; next = childOn(blueprint, next.id, 'top')) above.unshift(next);
  const below: PartInstance[] = [];
  for (let next = childOn(blueprint, part.id, 'bottom'); next; next = childOn(blueprint, next.id, 'bottom')) below.push(next);
  return [...above, part, ...below];
}

/**
 * The core column, top first: the root and everything stacked on it. It is
 * every part of a vessel with no side parts. Code that must also see side
 * parts and side columns uses the assembly's `allParts` instead.
 */
export function coreColumn(blueprint: Blueprint): PartInstance[] {
  const root = blueprint.parts.find((part) => part.attachedTo === null);
  return root ? columnThrough(blueprint, root) : [];
}

/** The parts on the left or right node of `parentId`. */
export const sideChildren = (blueprint: Blueprint, parentId: string): PartInstance[] =>
  blueprint.parts.filter(
    (part) => part.attachedTo?.instanceId === parentId && (part.attachedTo.node === 'left' || part.attachedTo.node === 'right'),
  );

/**
 * Whether a part is a booster's: a radial decoupler, or attached (however
 * far out) through one. A radial mount, which never separates, does not count. False for a part that is not in the blueprint.
 */
export function onBooster(blueprint: Blueprint, catalog: Catalog, partId: string): boolean {
  const byId = new Map(blueprint.parts.map((part) => [part.id, part]));
  for (let part = byId.get(partId); part; part = part.attachedTo ? byId.get(part.attachedTo.instanceId) : undefined) {
    const radial = catalog.parts[part.partId]?.radialDecoupler;
    if (radial && !radial.fixed) return true;
  }
  return false;
}
