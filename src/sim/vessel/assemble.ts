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
  /** Milestone F: the fusion fuel a fusion tank holds or a fusion engine burns. Absent on every other part (chemical propellant). */
  readonly fuel?: FusionFuel;
  /** Milestone LF: a tank's colour scheme, for drawing only (the sim never reads it). */
  readonly skin?: string;
  /** A tapering stack decoupler's top width as a fraction of its bottom one, for drawing only (absent: a cylinder). */
  readonly topFraction?: number;
  /** A strut placed end to end (2026-11-30): the vector from its first end to its second, in table metres (x right, y up); its centre is the part's centre. */
  readonly strutSpan?: { readonly x: number; readonly y: number };
  /** A beam or panel drawn in front of the other parts (2026-12-20), for drawing only. Absent: behind them (and on every other part). */
  readonly inFront?: true;
  /** An inflatable tank's inflated diameter in metres (Milestone F), for the builder's overlap check. Absent on every other part. */
  readonly inflatedDiameterM?: number;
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
  /** A part of a docked partner that docked the other way up (Milestone 7b): its frame is turned half a turn against the vessel's. Not set by a part's own place. */
  readonly dockTurned?: true;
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
  /**
   * Overlay parts (Milestone 8b), placed like the others but in no column: they count for mass, cost and research, and for nothing
   * of the shape. Absent unless the vessel has some, so every vessel without them runs the same arithmetic as before.
   */
  readonly overlays?: readonly StackPart[];
}

/** Every part that has mass: the assembly's parts, and its overlays when it has any (the same array when it has none). */
export const massParts = (assembly: Assembly): readonly StackPart[] => (assembly.overlays ? [...assembly.allParts, ...assembly.overlays] : assembly.allParts);

/** Whether a part lies on its side (a quarter turn either way): its length runs across the axis. */
export const isSideways = (part: Pick<StackPart, 'turns'>): boolean => part.turns === 1 || part.turns === 3;

/** How far a part reaches along the vessel's axis: its length, or its diameter when it lies on its side. */
export const alongSpanM = (part: Pick<StackPart, 'turns' | 'heightM' | 'diameterM'>): number => (isSideways(part) ? part.diameterM : part.heightM);

/** How far a part reaches across the vessel's axis: its diameter, or its length when it lies on its side. */
export const acrossSpanM = (part: Pick<StackPart, 'turns' | 'heightM' | 'diameterM'>): number => (isSideways(part) ? part.heightM : part.diameterM);

const UPS = [
  { along: 1, across: 0 },
  { along: 0, across: 1 },
  { along: -1, across: 0 },
  { along: 0, across: -1 },
] as const;

/**
 * Which way a part's top points, in vessel axes (a unit vector along and across the axis; across is positive to the vessel's left).
 * An engine pushes the vessel this way: its nozzle faces the opposite way.
 */
export const partUp = (part: Pick<StackPart, 'turns'>): { readonly along: number; readonly across: number } => UPS[part.turns ?? 0]!;

/** +1 for a part that points the way the vessel does, −1 for one turned end for end, 0 for one lying on its side: the part of its push along the nose. */
export const partDirection = (part: Pick<StackPart, 'turns'>): number => (part.turns === undefined ? 1 : partUp(part).along);

/** +1 for a part pushing toward the vessel's left, −1 toward its right, 0 for one pushing along the axis. */
export const partAcrossDirection = (part: Pick<StackPart, 'turns'>): number => (part.turns === undefined ? 0 : partUp(part).across);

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

/** The two fusion fuels (Milestone F). */
export type FusionFuel = 'deuterium' | 'helium3';

/** What a tank holds or an engine (or RCS block, or fuel cell) burns: chemical propellant unless it is a fusion part (Milestone F). */
/** The fuel a tank holds or an engine burns: liquid propellant, a solid motor's own solid fuel (2026-12-04), or a fusion fuel. */
/** Milestone A: a Penning trap holds `antimatter`, a family of its own that no tank, engine or pump mixes with the others. */
export type FuelKind = 'propellant' | 'solid' | FusionFuel | 'antimatter';
export const fuelOf = (part: Pick<StackPart, 'fuel' | 'def'>): FuelKind =>
  part.fuel ?? (part.def.tank?.trap ? 'antimatter' : part.def.engine?.solid ? 'solid' : 'propellant');
/** Each fuel's name for the player. */
export const FUEL_NAMES: Readonly<Record<FuelKind, string>> = { propellant: 'Propellant', solid: 'Solid fuel', deuterium: 'Deuterium', helium3: 'Helium-3', antimatter: 'Antimatter' };
/** Milestone A: whether a part is a Penning trap. */
export const isTrap = (part: Pick<StackPart, 'def'>): boolean => part.def.tank?.trap !== undefined;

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
