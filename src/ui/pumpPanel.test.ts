import { describe, expect, it } from 'vitest';
import { testCatalog } from '../sim/testing/catalog';
import { assemble, fullPropellant } from '../sim/vessel/assemble';
import { blueprintFromStack } from '../sim/vessel/blueprint';
import { pumpAmountsText, pumpRefusalText, pumpTankRows } from './pumpPanel';

const catalog = testCatalog();
const assembly = assemble(
  blueprintFromStack('Lander', [
    { id: 'capsule', partId: 'capsule' },
    { id: 'upper', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 } },
    { id: 'lower', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
    { id: 'engine', partId: 'engine-l' },
    { id: 'decoupler', partId: 'decoupler' },
    { id: 'stage-tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
    { id: 'stage-engine', partId: 'engine-a' },
  ]),
  catalog,
);

describe('the pump panel', () => {
  it('lists the tanks top first with what each holds', () => {
    const full = fullPropellant(assembly);
    const rows = pumpTankRows(assembly, { ...full, upper: 10 });
    expect(rows.map((row) => [row.id, row.label])).toEqual([
      ['upper', 'Tank 1'],
      ['lower', 'Tank 2'],
      ['stage-tank', 'Tank 3'],
    ]);
    expect(rows[0]!.amountKg).toBe(10);
    expect(rows[1]!.amountKg).toBe(rows[1]!.capacityKg);
  });

  it('says why it cannot pump', () => {
    const full = fullPropellant(assembly);
    const some = { ...full, upper: 10 };
    expect(pumpRefusalText(assembly, some, null, null, false)).toMatch(/Choose a tank/);
    expect(pumpRefusalText(assembly, some, 'lower', 'upper', true)).toBe('Not while engines or RCS fire');
    expect(pumpRefusalText(assembly, some, 'lower', 'stage-tank', false)).toMatch(/decoupler/);
    expect(pumpRefusalText(assembly, { ...some, lower: 0 }, 'lower', 'upper', false)).toBe('That tank is empty');
    expect(pumpRefusalText(assembly, full, 'lower', 'upper', false)).toBe('That tank is full');
    expect(pumpRefusalText(assembly, some, 'lower', 'upper', false)).toBeNull();
  });

  it("shows a trap's antimatter in its own units (Milestone A, A10)", () => {
    const withTrap = assemble(
      blueprintFromStack('Trap carrier', [
        { id: 'core', partId: 'probe-core' },
        { id: 'trap', partId: 'penning-trap-2' },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 } },
      ]),
      catalog,
    );
    const rows = pumpTankRows(withTrap, { trap: 3.2e-3, tank: 120 });
    const trap = rows.find((row) => row.id === 'trap')!;
    expect(trap.trap).toBe(true);
    expect(pumpAmountsText(trap)).toMatch(/^3\.20 g \/ /);
    const tank = rows.find((row) => row.id === 'tank')!;
    expect(tank.trap).toBeUndefined();
    expect(pumpAmountsText(tank)).toMatch(/^120 kg \/ /);
  });
});
