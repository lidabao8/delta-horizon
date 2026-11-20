import type { Blueprint, PartInstance, Place } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { acrossSpanM, alongSpanM, type Assembly, type StackPart } from './assemble';
import { sizePart } from './sizing';

/**
 * The assembler (Milestone SFS): turns a blueprint and the place of each of
 * its parts into an `Assembly`. The attachment tree says what holds what
 * (staging, feed, separation read it); the places say where each part is and
 * which way it points. Nothing here derives joins from geometry.
 *
 * Positions are in vessel axes from the base of the core column (the column
 * through the root): `along` the table's up, `across` to its left, which is
 * the table's x negated. A part with an odd `rot` lies on its side: its
 * footprint is its diameter along the axis and its length across it.
 *
 * Columns keep the shape the stack rules gave them: runs of parts joined top
 * to bottom with the same orientation and axis, listed top first in the
 * parts' own frame. A part lying on its side is a column of its own.
 */

const AXIS_TOLERANCE_M = 1e-9;
const sideSign = (node: string): number => (node === 'left' ? 1 : -1);

export function assemblePlaced(blueprint: Blueprint, catalog: Catalog, places: ReadonlyMap<string, Place>): Assembly {
  const placeOf = (id: string): Place => {
    const place = places.get(id);
    if (!place) throw new Error(`Blueprint "${blueprint.name}" has no place for part "${id}".`);
    return place;
  };
  const root = blueprint.parts.find((instance) => instance.attachedTo === null);
  const sized = new Map(blueprint.parts.map((instance) => [instance.id, sizePart(instance, blueprint, catalog)]));
  const sizeOf = (id: string) => sized.get(id)!;
  const sideways = (id: string): boolean => placeOf(id).rot % 2 === 1;
  const spanAlongM = (id: string): number => (sideways(id) ? sizeOf(id).diameterM : sizeOf(id).heightM);
  // Measured from the root, so a piece cut away from a bigger vessel (its places still the vessel's) sits where it did.
  const rootX = root ? placeOf(root.id).x : 0;
  const acrossOf = (id: string): number => rootX - placeOf(id).x;
  const isSideMount = (instance: PartInstance): boolean => Boolean(sizeOf(instance.id).def.sideMount);

  const childrenOf = new Map<string, PartInstance[]>();
  for (const instance of blueprint.parts) {
    if (!instance.attachedTo) continue;
    const list = childrenOf.get(instance.attachedTo.instanceId) ?? [];
    list.push(instance);
    childrenOf.set(instance.attachedTo.instanceId, list);
  }
  const childrenOn = (id: string, test: (instance: PartInstance) => boolean) => (childrenOf.get(id) ?? []).filter(test);

  /** Whether `child` continues `parent`'s column: joined top to bottom, the same way up, on the same axis, neither on its side. */
  const continuesColumn = (parent: PartInstance, child: PartInstance): boolean => {
    const node = child.attachedTo?.node;
    if (node !== 'top' && node !== 'bottom') return false;
    const [a, b] = [placeOf(parent.id), placeOf(child.id)];
    return a.rot === b.rot && a.rot % 2 === 0 && Math.abs(0 - a.x - (0 - b.x)) < AXIS_TOLERANCE_M && !isSideMount(parent) && !isSideMount(child);
  };
  const chainNode = (instance: PartInstance, node: 'top' | 'bottom'): PartInstance | undefined =>
    childrenOn(instance.id, (child) => child.attachedTo?.node === node && continuesColumn(instance, child))[0];
  /** The column through a part, top first in the parts' own frame. */
  const columnThrough = (part: PartInstance): PartInstance[] => {
    const above: PartInstance[] = [];
    for (let next = chainNode(part, 'top'); next; next = chainNode(next, 'top')) above.unshift(next);
    const below: PartInstance[] = [];
    for (let next = chainNode(part, 'bottom'); next; next = chainNode(next, 'bottom')) below.push(next);
    return [...above, part, ...below];
  };

  // Which parts are in which column, in the order the stack rules always gave them.
  const columnIds: string[][] = [];
  const sideIds: string[] = [];
  const seen = new Set<string>();
  const isSideChild = (child: PartInstance) => child.attachedTo?.node === 'left' || child.attachedTo?.node === 'right';
  const addColumn = (held: PartInstance): void => {
    const instances = columnThrough(held);
    columnIds.push(instances.map((instance) => instance.id));
    for (const instance of instances) seen.add(instance.id);
    placeSides(instances);
  };
  const placeSides = (column: readonly PartInstance[]): void => {
    for (const parent of column) {
      if (sizeOf(parent.id).def.radialDecoupler) {
        const held = childrenOn(parent.id, isSideChild)[0];
        if (held) addColumn(held);
        continue;
      }
      // Height first (highest first), then left before right, so mirrored twins come out in the same order on both sides.
      const sideChildren = childrenOn(parent.id, isSideChild).sort(
        (a, b) => placeOf(b.id).y - placeOf(a.id).y || sideSign(b.attachedTo!.node) - sideSign(a.attachedTo!.node),
      );
      for (const child of sideChildren) {
        if (!isSideMount(child)) continue;
        sideIds.push(child.id);
        seen.add(child.id);
        if (sizeOf(child.id).def.radialDecoupler) {
          const held = childrenOn(child.id, isSideChild)[0];
          if (held) addColumn(held);
        }
      }
      for (const child of sideChildren) if (!isSideMount(child)) addColumn(child);
      // Top or bottom joins that are not this column's: off its axis, or a part lying on its side.
      const offAxis = childrenOn(parent.id, (child) => !isSideChild(child) && !continuesColumn(parent, child)).sort(
        (a, b) => (a.attachedTo!.node === b.attachedTo!.node ? 0 : a.attachedTo!.node === 'bottom' ? -1 : 1) || acrossOf(a.id) - acrossOf(b.id),
      );
      for (const child of offAxis) addColumn(child);
    }
  };
  if (!root) throw new Error(`Blueprint "${blueprint.name}" has no root.`);
  addColumn(root);
  // A part nothing reaches (a blueprint the rules above do not describe) still exists: a column of its own.
  for (const instance of blueprint.parts) if (!seen.has(instance.id)) addColumn(instance);

  // The base of the core column is where heights start.
  const faceBottomM = (id: string): number => placeOf(id).y - spanAlongM(id) / 2;
  const baseM = columnIds[0]!.reduce((lowest, id) => Math.min(lowest, faceBottomM(id)), Infinity);

  const build = (id: string, column: number): StackPart => {
    const sizedPart = sizeOf(id);
    const place = placeOf(id);
    const bottomM = faceBottomM(id) - baseM;
    return {
      ...sizedPart,
      bottomM,
      centreM: bottomM + spanAlongM(id) / 2,
      acrossM: acrossOf(id),
      column,
      ...(place.rot === 2 ? { reversed: true as const } : {}),
      ...(place.rot !== 0 ? { turns: place.rot } : {}),
      ...(place.flip && (sizedPart.def.sideMount || sizedPart.def.radialDecoupler || sizedPart.def.dockingPort) ? { flipped: true as const } : {}),
    };
  };

  const columns: StackPart[][] = columnIds.map((ids, index) => ids.map((id) => build(id, index)));
  const sideParts = sideIds.map((id) => build(id, -1));
  const core = columns[0]!;
  const sideColumnParts = columns.slice(1).flat();
  const heightM = core.reduce((highest, part) => Math.max(highest, part.bottomM + alongSpanM(part)), 0);

  return {
    core,
    allParts: [...core, ...sideColumnParts, ...sideParts],
    columns,
    sideParts,
    heightM,
    maxDiameterM: core.reduce((widest, part) => Math.max(widest, acrossSpanM(part)), 0),
    lowestM: [...sideColumnParts, ...sideParts].reduce((lowest, part) => Math.min(lowest, part.bottomM), 0),
  };
}
