import type { Blueprint, PartInstance } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import type { Assembly, StackPart } from './assemble';
import { sizePart } from './sizing';
import { columnThrough, coreColumn, sideChildren } from './tree';

/**
 * The stack assembler: places a blueprint's parts by the stacking rules of
 * formats 1 to 3 (a core column, side columns, side parts), reading only the
 * `attachedTo` tree. Since format 4 it is used for two things only: to write
 * each old part's `place` when an old blueprint is migrated, and to place a
 * blueprint that has no places yet (what the builder still makes). Everything
 * that flies goes through the placed assembler (`placed.ts`).
 */

/** +1 for the left node (counter-clockwise from the axis), −1 for the right. */
const sideSign = (node: string): number => (node === 'left' ? 1 : -1);

export function assembleStack(blueprint: Blueprint, catalog: Catalog): Assembly {
  // The core column, placed exactly as a single stack always was: top down from its total height.
  const sized = coreColumn(blueprint).map((instance) => sizePart(instance, blueprint, catalog));
  const heightM = sized.reduce((sum, part) => sum + part.heightM, 0);
  let topM = heightM;
  const core: StackPart[] = sized.map((part) => {
    const bottomM = topM - part.heightM;
    topM = bottomM;
    return { ...part, bottomM, centreM: bottomM + part.heightM / 2, acrossM: 0, column: 0 };
  });

  const columns: StackPart[][] = [core];
  const sideParts: StackPart[] = [];

  /** Places the side parts of every part in `column`, and the side columns they hold, depth first. */
  const placeSides = (column: readonly StackPart[]): void => {
    for (const parent of column) {
      // A radial decoupler at the root (a dropped booster) holds its side column directly.
      if (parent.def.radialDecoupler) {
        const held = sideChildren(blueprint, parent.instanceId)[0];
        if (held) placeSideColumn(parent, sideSign(held.attachedTo!.node));
        continue;
      }
      // Geometry decides the order (height, then left before right), so mirrored designs
      // place their twins in the same order on both sides whatever order the blueprint lists them.
      const children = sideChildren(blueprint, parent.instanceId)
        .map((instance) => ({ instance, link: instance.attachedTo! }))
        .sort((a, b) => (a.link.alongM ?? 0) - (b.link.alongM ?? 0) || sideSign(b.link.node) - sideSign(a.link.node));
      for (const { instance, link } of children) {
        // A main part on the side of a tank or capsule (format 3) is a column of its own, placed after the side parts.
        if (!catalog.parts[instance.partId]?.sideMount) continue;
        const part = sizePart(instance, blueprint, catalog);
        const sign = sideSign(link.node);
        const centreM = parent.bottomM + parent.heightM - (link.alongM ?? 0);
        const acrossM = parent.acrossM + sign * (parent.diameterM / 2 + part.diameterM / 2);
        const placed: StackPart = { ...part, bottomM: centreM - part.heightM / 2, centreM, acrossM, column: -1 };
        sideParts.push(placed);
        if (part.def.radialDecoupler) placeSideColumn(placed, sign);
      }
      for (const { instance, link } of children) {
        if (catalog.parts[instance.partId]?.sideMount) continue;
        const sign = sideSign(link.node);
        // The column's held part sits flush against the parent's side at the given height: a decoupler of no thickness.
        const anchor = { acrossM: parent.acrossM + sign * (parent.diameterM / 2), diameterM: 0, centreM: parent.bottomM + parent.heightM - (link.alongM ?? 0) };
        placeSideColumn(anchor, sign, instance);
      }
      // Parts off the axis on this part's top or bottom face (Milestone 5): each a column of its own, flush against the face.
      const offAxis = blueprint.parts
        .filter((instance) => instance.attachedTo?.instanceId === parent.instanceId && (instance.attachedTo.node === 'top' || instance.attachedTo.node === 'bottom') && instance.attachedTo.acrossM)
        .sort((a, b) => (a.attachedTo!.node === b.attachedTo!.node ? 0 : a.attachedTo!.node === 'bottom' ? -1 : 1) || a.attachedTo!.acrossM! - b.attachedTo!.acrossM!);
      for (const instance of offAxis) {
        const heldPart = sizePart(instance, blueprint, catalog);
        const below = instance.attachedTo!.node === 'bottom';
        const centreM = below ? parent.bottomM - heldPart.heightM / 2 : parent.bottomM + parent.heightM + heldPart.heightM / 2;
        placeColumnAt(instance, parent.acrossM + instance.attachedTo!.acrossM!, centreM);
      }
    }
  };

  /** A column whose held part has its axis at `acrossM` and its centre at `centreM`: the held part first, then the rest of its column up and down. */
  const placeColumnAt = (held: PartInstance, acrossM: number, centreM: number): void => {
    const instances = columnThrough(blueprint, held);
    const index = columns.length;
    const parts = instances.map((instance) => sizePart(instance, blueprint, catalog));
    const heldIndex = instances.indexOf(held);
    const heldPart = parts[heldIndex]!;
    const placed: StackPart[] = new Array(parts.length);
    const heldBottom = centreM - heldPart.heightM / 2;
    placed[heldIndex] = { ...heldPart, bottomM: heldBottom, centreM, acrossM, column: index };
    for (let i = heldIndex - 1; i >= 0; i -= 1) {
      const below = placed[i + 1]!;
      const bottomM = below.bottomM + below.heightM;
      placed[i] = { ...parts[i]!, bottomM, centreM: bottomM + parts[i]!.heightM / 2, acrossM, column: index };
    }
    for (let i = heldIndex + 1; i < parts.length; i += 1) {
      const bottomM = placed[i - 1]!.bottomM - parts[i]!.heightM;
      placed[i] = { ...parts[i]!, bottomM, centreM: bottomM + parts[i]!.heightM / 2, acrossM, column: index };
    }
    columns.push(placed);
    placeSides(placed);
  };

  /** A side column hanging from a radial decoupler's outer face (or, in format 3, the side of a tank), centred on it. */
  const placeSideColumn = (
    decoupler: Pick<StackPart, 'acrossM' | 'diameterM' | 'centreM'> & { readonly instanceId?: string },
    sign: number,
    heldInstance?: PartInstance,
  ): void => {
    const held =
      heldInstance ??
      blueprint.parts.find(
        (instance) => instance.attachedTo?.instanceId === decoupler.instanceId && instance.attachedTo?.node !== 'top' && instance.attachedTo?.node !== 'bottom',
      );
    if (!held) return;
    const heldPart = sizePart(held, blueprint, catalog);
    placeColumnAt(held, decoupler.acrossM + sign * (decoupler.diameterM / 2 + heldPart.diameterM / 2), decoupler.centreM);
  };

  placeSides(core);
  const sideColumnParts = columns.slice(1).flat();
  const allParts = [...core, ...sideColumnParts, ...sideParts];

  return {
    core,
    allParts,
    columns,
    sideParts,
    heightM,
    maxDiameterM: core.reduce((widest, part) => Math.max(widest, part.diameterM), 0),
    // The core's base is 0 by definition (its arithmetic can leave ±1e-16 there), so only side parts can go lower.
    lowestM: [...sideColumnParts, ...sideParts].reduce((lowest, part) => Math.min(lowest, part.bottomM), 0),
  };
}
