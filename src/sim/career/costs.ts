import type { Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { assemble, massParts, type PropellantState, type StackPart } from '../vessel/assemble';
import { massProps } from '../vessel/massProps';
import { fullPropellant } from '../vessel/assemble';

/** A part's cost without its propellant: the catalog price, plus a tank's structure by volume. */
export function partCostFunds(part: StackPart, catalog: Catalog, partCostMult = 1): number {
  const structure = part.def.tank ? Math.PI * (part.diameterM / 2) ** 2 * part.heightM * catalog.career.tankCostPerM3 : 0;
  // A resizable part (the nose cone) costs the catalog price at its catalog size, and scales with its volume away from it.
  const def = part.def;
  // A solid motor resized like a tank (2026-11-30) scales its own price the same way.
  const scales = Boolean(def.resize || (def.tank && def.engine));
  const scale = scales && (part.diameterM !== def.diameterM || part.heightM !== def.heightM) ? (part.diameterM ** 2 * part.heightM) / (def.diameterM ** 2 * def.heightM) : 1;
  return (def.costFunds * scale + structure) * partCostMult;
}

/** What launching a design costs: every part, and full tanks. */
export interface DesignCost {
  readonly partsFunds: number;
  readonly propellantFunds: number;
  readonly totalFunds: number;
  readonly massKg: number;
}

export function designCost(blueprint: Blueprint, catalog: Catalog, partCostMult = 1): DesignCost {
  const assembly = assemble(blueprint, catalog);
  const partsFunds = massParts(assembly).reduce((sum, part) => sum + partCostFunds(part, catalog, partCostMult), 0);
  const full = fullPropellant(assembly);
  const propellantKg = Object.values(full).reduce((sum, kg) => sum + kg, 0);
  const propellantFunds = propellantKg * catalog.career.propellantCostPerKg;
  return {
    partsFunds,
    propellantFunds,
    totalFunds: partsFunds + propellantFunds,
    massKg: massProps(assembly, full).massKg,
  };
}

/** What recovering a vessel pays back: a share of its parts and of the propellant left in it. */
export function recoveryFunds(blueprint: Blueprint, propellant: PropellantState, catalog: Catalog, partCostMult = 1): number {
  const assembly = assemble(blueprint, catalog);
  const partsFunds = massParts(assembly).reduce((sum, part) => sum + partCostFunds(part, catalog, partCostMult), 0);
  const leftKg = Object.values(propellant).reduce((sum, kg) => sum + kg, 0);
  return (
    partsFunds * catalog.career.recoveryPartFraction +
    leftKg * catalog.career.propellantCostPerKg * catalog.career.recoveryPropellantFraction
  );
}

/** The sponsorship a recovered capsule earns: the best of the places it carries records of. */
export function sponsorshipFunds(records: readonly string[], catalog: Catalog): number {
  let best = 0;
  for (const record of records) {
    const [bodyId = '', band = ''] = record.split(':');
    const value = catalog.career.sponsorship[band as keyof typeof catalog.career.sponsorship] ?? 0;
    best = Math.max(best, value * (catalog.career.science.bodies[bodyId]?.multiplier ?? 0));
  }
  return best;
}
