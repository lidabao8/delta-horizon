import type { Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import type { PartDef } from '../data/partSchema';
import { stackOrder } from './blueprint';

/** One part of an assembled stack, with its real size and where it sits. */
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
  /** Height of the part's lower face above the bottom of the stack. */
  readonly bottomM: number;
  /** Height of the part's centre above the bottom of the stack. */
  readonly centreM: number;
}

/**
 * A blueprint resolved against the catalog: every part sized and placed
 * along the vessel's axis. Derived data, never saved.
 */
export interface Assembly {
  /** Top first. */
  readonly parts: readonly StackPart[];
  readonly heightM: number;
  /** The widest part, which sets the drag area and the bounding rectangle. */
  readonly maxDiameterM: number;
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

function build(blueprint: Blueprint, catalog: Catalog): Assembly {
  const sized = stackOrder(blueprint).map((instance) => {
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

    return {
      instanceId: instance.id,
      def,
      diameterM,
      heightM,
      dryMassKg,
      propellantCapacityKg,
      thrustLimit: def.engine ? (params.thrustLimit ?? 1) : 1,
    };
  });

  const heightM = sized.reduce((sum, part) => sum + part.heightM, 0);
  let topM = heightM;
  const parts: StackPart[] = sized.map((part) => {
    const bottomM = topM - part.heightM;
    topM = bottomM;
    return { ...part, bottomM, centreM: bottomM + part.heightM / 2 };
  });

  return {
    parts,
    heightM,
    maxDiameterM: parts.reduce((widest, part) => Math.max(widest, part.diameterM), 0),
  };
}

/** Propellant per tank instance, in kilograms. Part of a vessel's saved state. */
export type PropellantState = Readonly<Record<string, number>>;

/** Every tank filled to capacity. */
export function fullPropellant(assembly: Assembly): Record<string, number> {
  const propellant: Record<string, number> = {};
  for (const part of assembly.parts) {
    if (part.propellantCapacityKg > 0) propellant[part.instanceId] = part.propellantCapacityKg;
  }
  return propellant;
}
