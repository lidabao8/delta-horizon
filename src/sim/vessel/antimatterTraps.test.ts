import { describe, expect, it } from 'vitest';
import { testCatalog } from '../testing/catalog';
import { tankParts } from '../power/summary';
import { withoutFusionFuel } from '../world/spawn';
import { assemble, fullPropellant, fuelOf, isTrap } from './assemble';
import { blueprintFromStack } from './blueprint';
import { fireableEngines } from './feed';
import { massProps } from './massProps';
import { pumpBlocker } from './pump';

const catalog = testCatalog();

/** Every fuel family in one stack: chemical, deuterium, helium-3 and two traps, over a chemical and a fusion engine. */
const ship = () =>
  assemble(
    blueprintFromStack('Mixed ship', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'trapA', partId: 'penning-trap-1' },
      { id: 'trapB', partId: 'penning-trap-3', params: { diameterM: 2, lengthM: 2 } },
      { id: 'chem', partId: 'tank', params: { diameterM: 2, lengthM: 2 } },
      { id: 'he3', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 2, fuel: 'helium3' } },
      { id: 'cryo', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 2 } },
      { id: 'drive', partId: 'fusion-drive' },
    ]),
    catalog,
  );

const part = (assembly: ReturnType<typeof ship>, id: string) => assembly.allParts.find((candidate) => candidate.instanceId === id)!;

describe('Penning traps as tanks (Milestone A)', () => {
  it('hold antimatter by size, a family of their own', () => {
    const assembly = ship();
    const small = part(assembly, 'trapA');
    const big = part(assembly, 'trapB');
    expect(isTrap(small) && isTrap(big)).toBe(true);
    expect(fuelOf(small)).toBe('antimatter');
    expect(fuelOf(big)).toBe('antimatter');
    expect(small.propellantCapacityKg).toBeCloseTo(0.01, 6);
    expect(small.dryMassKg).toBe(400);
    // Trap III: a tonne per cubic meter, and 5% of that in mass.
    const volume = Math.PI * 1 * 2;
    expect(big.propellantCapacityKg).toBeCloseTo(volume * 1000, 6);
    expect(big.dryMassKg).toBeCloseTo(volume * 1000 * 0.05, 6);
    expect(part(assembly, 'capsule').def.tank).toBeUndefined();
  });

  it('no engine of another family reaches a trap', () => {
    const assembly = ship();
    const drive = fireableEngines(assembly).find((engine) => engine.part.instanceId === 'drive')!;
    expect(drive.reach.map((tank) => tank.instanceId)).toEqual(['cryo']);
    // Fuel cells and other chemical users never see a trap either.
    expect(tankParts(assembly).map((tank) => tank.instanceId)).toEqual(['chem']);
  });

  it('pumps antimatter only from trap to trap, and nothing else into a trap', () => {
    const assembly = ship();
    expect(pumpBlocker(assembly, 'trapA', 'trapB')).toBeNull();
    expect(pumpBlocker(assembly, 'trapB', 'trapA')).toBeNull();
    for (const other of ['chem', 'he3', 'cryo']) {
      expect(pumpBlocker(assembly, 'trapA', other), other).toBe('otherFuel');
      expect(pumpBlocker(assembly, other, 'trapB'), other).toBe('otherFuel');
    }
    // The other families still keep apart from each other, as before.
    expect(pumpBlocker(assembly, 'chem', 'cryo')).toBe('otherFuel');
    expect(pumpBlocker(assembly, 'he3', 'cryo')).toBe('otherFuel');
  });

  it('what a trap holds counts in the mass', () => {
    const assembly = ship();
    const empty = massProps(assembly, { ...fullPropellant(assembly), trapB: 0 });
    const full = massProps(assembly, fullPropellant(assembly));
    expect(full.massKg - empty.massKg).toBeCloseTo(part(assembly, 'trapB').propellantCapacityKg, 6);
  });

  it('traps start full or empty with the fusion tanks, by the same rule', () => {
    const assembly = ship();
    const empty = withoutFusionFuel(assembly);
    expect(empty.trapA).toBe(0);
    expect(empty.trapB).toBe(0);
    expect(empty.cryo).toBe(0);
    expect(empty.chem).toBe(part(assembly, 'chem').propellantCapacityKg);
    const full = fullPropellant(assembly);
    expect(full.trapB).toBe(part(assembly, 'trapB').propellantCapacityKg);
  });
});
