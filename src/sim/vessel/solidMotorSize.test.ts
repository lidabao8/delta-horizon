import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { partCostFunds } from '../career/costs';
import { assemble } from './assemble';
import { blueprintFromStack } from './blueprint';

const { catalog } = testSim();
const motor = (params?: { diameterM: number; lengthM: number }) =>
  assemble(blueprintFromStack('m', [{ id: 'm', partId: 'solid-motor', ...(params ? { params } : {}) }]), catalog).allParts[0]!;

describe('a resized solid rocket motor (2026-11-30)', () => {
  it('at its catalog size uses the catalog definition itself, unchanged', () => {
    const part = motor();
    expect(part.def).toBe(catalog.parts['solid-motor']);
    expect(motor({ diameterM: 1, lengthM: 2 }).def).toBe(catalog.parts['solid-motor']);
  });

  it('scales thrust, its own dry mass and its price with its volume, so it burns for the same time', () => {
    const base = motor();
    const big = motor({ diameterM: 2, lengthM: 4 });
    const scale = 8;
    expect(big.def.engine!.thrustVacN).toBeCloseTo(base.def.engine!.thrustVacN * scale, 6);
    expect(big.propellantCapacityKg).toBeCloseTo(base.propellantCapacityKg * scale, 6);
    expect(big.dryMassKg).toBeCloseTo(base.dryMassKg * scale, 6);
    const burn = (part: typeof base) => part.propellantCapacityKg / (part.def.engine!.thrustVacN / (part.def.engine!.ispVacS * 9.80665));
    expect(burn(big)).toBeCloseTo(burn(base), 6);
    expect(partCostFunds(big, catalog)).toBeCloseTo(partCostFunds(base, catalog) * scale, 6);
  });
});
