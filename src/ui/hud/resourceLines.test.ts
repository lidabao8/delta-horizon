import { describe, expect, it } from 'vitest';
import { formatMass } from '../format';
import { boilOffText, buildResourceLines, fusionFuelName, harvestText, totalBoilOffKgPerDay, type ResourceLinesInput } from './resourceLines';

const emptyInput: ResourceLinesInput = {
  tanks: [],
  stagePropellantKg: 0,
  stagePropellantCapacityKg: 0,
  harvest: null,
  boilOffKgPerDay: 0,
  hasFusionTanks: false,
  power: null,
  ablatorNowKg: 0,
  ablatorMaxKg: 0,
};

describe('the Resources panel fuel lines', () => {
  it('shows chemical propellant, deuterium and helium-3 on separate lines', () => {
    const lines = buildResourceLines({
      ...emptyInput,
      hasFusionTanks: true,
      tanks: [
        { id: 'c1', nowKg: 1200, maxKg: 2000 },
        { id: 'c2', nowKg: 300, maxKg: 500 },
        { id: 'h1', fuel: 'helium3', nowKg: 100, maxKg: 400 },
        { id: 'd1', fuel: 'deuterium', nowKg: 600, maxKg: 1000 },
      ],
    });

    const prop = lines.find((line) => line.name === 'Propellant');
    const deut = lines.find((line) => line.name === 'Deuterium');
    const he3 = lines.find((line) => line.name === 'Helium-3');
    expect(prop).toEqual({ name: 'Propellant', now: 1500, max: 2500, text: `${formatMass(1500)} / ${formatMass(2500)}` });
    expect(deut).toEqual({ name: 'Deuterium', now: 600, max: 1000, text: `${formatMass(600)} / ${formatMass(1000)}` });
    expect(he3).toEqual({ name: 'Helium-3', now: 100, max: 400, text: `${formatMass(100)} / ${formatMass(400)}` });
    expect(lines.map((line) => line.name).slice(0, 3)).toEqual(['Propellant', 'Deuterium', 'Helium-3']);
  });

  it('normalizes fusion fuel labels', () => {
    expect(fusionFuelName('deuterium')).toBe('Deuterium');
    expect(fusionFuelName('helium3')).toBe('Helium-3');
    expect(fusionFuelName('he3')).toBe('Helium-3');
  });
});

describe('the harvest readout', () => {
  it('formats collection in kg per hour and appears only while collecting', () => {
    expect(harvestText({ fuel: 'deuterium', kgS: 0.01 })).toBe('+36.0 kg/h Deuterium');
    expect(harvestText({ fuel: 'helium3', kgS: 0.5 })).toBe('+1,800 kg/h Helium-3');
    expect(harvestText({ fuel: 'helium3', kgS: 1e-6 })).toBe('+<0.01 kg/h Helium-3');

    const collecting = buildResourceLines({ ...emptyInput, harvest: { fuel: 'deuterium', kgS: 0.01 } });
    expect(collecting).toContainEqual({ name: 'Harvest', now: 0, max: 0, text: '+36.0 kg/h Deuterium', kind: 'rate' });

    const idle = buildResourceLines(emptyInput);
    expect(idle.find((line) => line.name === 'Harvest')).toBeUndefined();
  });
});

describe('the boil-off readout', () => {
  it('sums tank boil-off rates into kg per day and warns when losing fuel', () => {
    const kgPerDay = totalBoilOffKgPerDay(
      { d1: 1000, h1: 500, cooled: 800 },
      new Map([
        ['d1', 0.01 / 86_400],
        ['h1', 0.02 / 86_400],
        ['cooled', 0],
      ]),
    );
    expect(kgPerDay).toBeCloseTo(20, 6);
    expect(boilOffText(kgPerDay)).toBe('-20.0 kg/day');
    expect(boilOffText(0)).toBe('0 kg/day');

    const losing = buildResourceLines({
      ...emptyInput,
      hasFusionTanks: true,
      tanks: [{ id: 'd1', fuel: 'deuterium', nowKg: 1000, maxKg: 1000 }],
      boilOffKgPerDay: kgPerDay,
    });
    expect(losing).toContainEqual({ name: 'Boil-off', now: 0, max: 0, text: '-20.0 kg/day', kind: 'rate', warning: true });

    const cooled = buildResourceLines({
      ...emptyInput,
      hasFusionTanks: true,
      tanks: [{ id: 'd1', fuel: 'deuterium', nowKg: 1000, maxKg: 1000 }],
      boilOffKgPerDay: 0,
    });
    expect(cooled).toContainEqual({ name: 'Boil-off', now: 0, max: 0, text: '0 kg/day', kind: 'rate', warning: false });

    const chemicalOnly = buildResourceLines({
      ...emptyInput,
      tanks: [{ id: 'c1', nowKg: 1000, maxKg: 1000 }],
    });
    expect(chemicalOnly.find((line) => line.name === 'Boil-off')).toBeUndefined();
  });
});
