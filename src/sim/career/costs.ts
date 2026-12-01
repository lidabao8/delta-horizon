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

/** What recovering a vessel pays back, piece by piece (2026-12-01). */
export interface RecoveryBreakdown {
  /** The share of the parts' cost that always comes back. */
  readonly partsFunds: number;
  /** The share of the propellant left in it. */
  readonly propellantFunds: number;
  /** The extra share of the parts' cost for landing near the launch site. */
  readonly nearPadFunds: number;
}

/**
 * What recovering a vessel pays back: a share of its parts and of the propellant left in it, and, with `nearPadShare`
 * (0 to 1, from `nearPadShare` in update.ts), a bonus on the parts for landing near the pad. Parts never pay back more
 * than their cost.
 */
export function recoveryBreakdown(blueprint: Blueprint, propellant: PropellantState, catalog: Catalog, partCostMult = 1, nearPadShare = 0): RecoveryBreakdown {
  const assembly = assemble(blueprint, catalog);
  const partsCost = massParts(assembly).reduce((sum, part) => sum + partCostFunds(part, catalog, partCostMult), 0);
  const leftKg = Object.values(propellant).reduce((sum, kg) => sum + kg, 0);
  const fraction = catalog.career.recoveryPartFraction;
  const bonus = Math.min((catalog.career.recoveryNearPad?.bonusFraction ?? 0) * Math.min(1, Math.max(0, nearPadShare)), Math.max(0, 1 - fraction));
  return {
    partsFunds: partsCost * fraction,
    propellantFunds: leftKg * catalog.career.propellantCostPerKg * catalog.career.recoveryPropellantFraction,
    nearPadFunds: partsCost * bonus,
  };
}

/** What recovering a vessel pays back: a share of its parts and of the propellant left in it (no near-pad bonus). */
export function recoveryFunds(blueprint: Blueprint, propellant: PropellantState, catalog: Catalog, partCostMult = 1): number {
  const paid = recoveryBreakdown(blueprint, propellant, catalog, partCostMult);
  return paid.partsFunds + paid.propellantFunds;
}

/** The sponsorship a recovered capsule earns: the best of the places it carries records of. */
export function sponsorshipFunds(records: readonly string[], catalog: Catalog): number {
  let best = 0;
  for (const record of records) {
    const [bodyId = '', band = ''] = record.split(':');
    const value = catalog.career.sponsorship[band as keyof typeof catalog.career.sponsorship] ?? 0;
    best = Math.max(best, value * (catalog.career.science.bodies[bodyId]?.sponsorshipMultiplier ?? 0));
  }
  return best;
}
