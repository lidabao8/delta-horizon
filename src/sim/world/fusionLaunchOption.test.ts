import { describe, expect, it } from 'vitest';
import { shouldFillFusionTanks, startingPropellant, type FuelTankPart } from './spawn';

describe('shouldFillFusionTanks', () => {
  it('defaults to full in Sandbox and empty in Science/Career', () => {
    expect(shouldFillFusionTanks({ career: null })).toBe(true);
    expect(shouldFillFusionTanks({})).toBe(true);
    expect(shouldFillFusionTanks({ career: { mode: 'science' } })).toBe(false);
  });

  it('honors an explicit game option override in either mode', () => {
    expect(shouldFillFusionTanks({ career: null }, false)).toBe(false);
    expect(shouldFillFusionTanks({ career: null }, true)).toBe(true);
    expect(shouldFillFusionTanks({ career: { mode: 'science' } }, true)).toBe(true);
    expect(shouldFillFusionTanks({ career: { mode: 'career' } }, false)).toBe(false);
  });
});

describe('startingPropellant', () => {
  const parts: FuelTankPart[] = [
    { instanceId: 'chem-1', def: { tank: { capacityKg: 4000 } } },
    { instanceId: 'fusion-d', fuel: 'deuterium', def: { tank: { capacityKg: 1200 } } },
    { instanceId: 'fusion-he3', fuel: 'helium3', def: { tank: { capacityKg: 600 } } },
    { instanceId: 'engine-1', fuel: 'deuterium', def: {} },
  ];
  const full: Record<string, number> = {
    'chem-1': 4000,
    'fusion-d': 1200,
    'fusion-he3': 600,
  };

  it('keeps both chemical and fusion tanks full when fillFusion is true', () => {
    const result = startingPropellant(full, parts, true);
    expect(result).toEqual({
      'chem-1': 4000,
      'fusion-d': 1200,
      'fusion-he3': 600,
    });
    expect(result).not.toBe(full);
  });

  it('empties only fusion tanks when fillFusion is false without mutating input', () => {
    const result = startingPropellant(full, parts, false);
    expect(result).toEqual({
      'chem-1': 4000,
      'fusion-d': 0,
      'fusion-he3': 0,
    });
    expect(full['fusion-d']).toBe(1200);
    expect(full['fusion-he3']).toBe(600);
    expect('engine-1' in result).toBe(false);
  });
});
