import type { Blueprint, PartInstance } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import type { PartDef } from '../data/partSchema';
import { columnThrough, coreColumn, sideChildren } from './tree';

/**
 * One part of an assembled vessel, with its real size and where it sits.
 * Positions are in vessel axes, measured from the centre of the core
 * column's base: `along` the axis (up positive) and `across` it (positive to
 * the vessel's left, a quarter turn counter-clockwise from the axis). Every
 * part stays parallel to the axis.
 */
export interface StackPart {
  readonly instanceId: string;
  readonly def: PartDef;
  readonly diameterM: number;
  readonly heightM: number;
  readonly dryMassKg: number;
  /** Zero unless the part is a tank. */
  readonly propellantCapacityKg: number;
  /** Fraction of full thrust an engine may use, 0.01–1. Always 1 for other parts. */
  readonly thrustLimit: number;
  /** The part it is attached to, or null for the root. */
  readonly parentId: string | null;
  /** Its stored stage number, or null (parts the stage key does not fire, and designs not yet staged). */
  readonly stage: number | null;
  /** Radial decouplers: whether propellant flows inward through it. False for every other part. */
  readonly crossfeed: boolean;
  /** Height of the part's lower face above the base of the core column (negative below it). */
  readonly bottomM: number;
  /** Height of the part's centre above the base of the core column. */
  readonly centreM: number;
  /** Offset of the part's centre across the axis. 0 for the core column. */
  readonly acrossM: number;
  /** Index of its column in `Assembly.columns` (0 is the core), or −1 for a side part. */
  readonly column: number;
  /**
   * Turned end for end (and side for side): a part of a docked partner that
   * docked the other way up (Milestone 7b). Absent on every other part.
   */
  readonly reversed?: true;
}

/**
 * A blueprint resolved against the catalog: every part sized and placed.
 * Derived data, never saved.
 */
export interface Assembly {
  /** The core column, top first. A vessel with no side parts has nothing else. */
  readonly core: readonly StackPart[];
  /** Every part: the core column, then each side column, then the side parts. */
  readonly allParts: readonly StackPart[];
  /** Each column top first; `columns[0]` is the core. Side columns hang from radial decouplers. */
  readonly columns: readonly (readonly StackPart[])[];
  /** Radial decouplers and legs. */
  readonly sideParts: readonly StackPart[];
  /** Height of the core column. */
  readonly heightM: number;
  /** The widest part of the core column, which sets its drag and bounding rectangle. */
  readonly maxDiameterM: number;
  /** The lowest face of any part, relative to the base of the core: exactly 0 unless a side part reaches lower. */
  readonly lowestM: number;
  /** The docks joining a merged vessel's parts (Milestone 7b): each pair of port ids. Absent unless something is docked. */
  readonly docks?: readonly { readonly hostPortId: string; readonly portId: string }[];
}

const cache = new WeakMap<Catalog, WeakMap<Blueprint, Assembly>>();

/**
 * Turns a blueprint into an assembly. The result is cached per blueprint
 * object, so blueprints must be treated as immutable (the builder and
 * staging always make new ones).
 */
export function assemble(blueprint: Blueprint, catalog: Catalog): Assembly {
  let perCatalog = cache.get(catalog);
  if (!perCatalog) {
    perCatalog = new WeakMap();
    cache.set(catalog, perCatalog);
  }
  let assembly = perCatalog.get(blueprint);
  if (!assembly) {
    assembly = build(blueprint, catalog);
    perCatalog.set(blueprint, assembly);
  }
  return assembly;
}

type Sized = Omit<StackPart, 'bottomM' | 'centreM' | 'acrossM' | 'column'>;

function sizePart(instance: PartInstance, blueprint: Blueprint, catalog: Catalog): Sized {
  const def = catalog.parts[instance.partId];
  if (!def) throw new Error(`Blueprint "${blueprint.name}" uses unknown part "${instance.partId}".`);
  const params = instance.params ?? {};

  let diameterM = def.diameterM;
  let heightM = def.heightM;
  let dryMassKg = def.dryMassKg;
  let propellantCapacityKg = 0;
  if (def.tank) {
    diameterM = params.diameterM ?? def.diameterM;
    heightM = params.lengthM ?? def.heightM;
    const volumeM3 = Math.PI * (diameterM / 2) ** 2 * heightM;
    propellantCapacityKg = volumeM3 * def.tank.propellantDensityKgM3;
    dryMassKg += propellantCapacityKg * def.tank.dryMassFraction;
  }

  // A resizable part (the nose cone) keeps the catalog's figures exactly at its catalog size, and scales its mass with its volume away from it.
  if (def.resize) {
    diameterM = params.diameterM ?? def.diameterM;
    heightM = params.lengthM ?? def.heightM;
    if (diameterM !== def.diameterM || heightM !== def.heightM) dryMassKg = def.dryMassKg * ((diameterM * diameterM * heightM) / (def.diameterM * def.diameterM * def.heightM));
  }

  return {
    instanceId: instance.id,
    def,
    diameterM,
    heightM,
    dryMassKg,
    propellantCapacityKg,
    thrustLimit: def.engine ? (params.thrustLimit ?? 1) : 1,
    parentId: instance.attachedTo?.instanceId ?? null,
    stage: instance.stage ?? null,
    crossfeed: Boolean(def.radialDecoupler && params.crossfeed),
  };
}

/** +1 for the left node (counter-clockwise from the axis), −1 for the right. */
const sideSign = (node: string): number => (node === 'left' ? 1 : -1);

function build(blueprint: Blueprint, catalog: Catalog): Assembly {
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

/** Propellant per tank instance, in kilograms. Part of a vessel's saved state. */
export type PropellantState = Readonly<Record<string, number>>;

/** Every tank filled to capacity. */
export function fullPropellant(assembly: Assembly): Record<string, number> {
  const propellant: Record<string, number> = {};
  for (const part of assembly.allParts) {
    if (part.propellantCapacityKg > 0) propellant[part.instanceId] = part.propellantCapacityKg;
  }
  return propellant;
}
