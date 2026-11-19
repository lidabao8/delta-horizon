import type { Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import type { PartDef } from '../data/partSchema';
import { assemblePlaced } from './placed';
import { placesOf } from './placement';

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
  /**
   * Quarter turns counter-clockwise from upright, in the vessel's frame
   * (Milestone SFS): 1 lies the part on its side with its top toward the
   * vessel's left, 3 toward its right. Absent for an upright part (0) and for
   * one turned end for end (2, which also sets `reversed`).
   */
  readonly turns?: 1 | 2 | 3;
  /** Mirrored left for right (placed that way). Only legs, ports and radial decouplers have a left and a right to mirror. */
  readonly flipped?: true;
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
    assembly = assemblePlaced(blueprint, catalog, placesOf(blueprint, catalog));
    perCatalog.set(blueprint, assembly);
  }
  return assembly;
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
