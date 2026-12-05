import { describe, expect, it } from 'vitest';
import { tankParts } from '../power/summary';
import { testCatalog } from '../testing/catalog';
import { assemble, fuelOf } from './assemble';
import { blueprintFromStack } from './blueprint';
import { fireableEngines } from './feed';

/** Solid fuel is its own fuel (2026-12-04): only the solid motor that holds it burns it. */
describe('solid fuel', () => {
  const catalog = testCatalog();
  const assembly = assemble(
    blueprintFromStack('Mixed', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'cell', partId: 'fuel-cell' },
      { id: 'solid', partId: 'solid-motor' },
      { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 2 } },
      { id: 'engine', partId: 'engine-a' },
    ]),
    catalog,
  );
  const part = (id: string) => assembly.allParts.find((candidate) => candidate.instanceId === id)!;

  it('is a fuel kind of its own', () => {
    expect(fuelOf(part('solid'))).toBe('solid');
    expect(fuelOf(part('tank'))).toBe('propellant');
    expect(fuelOf(part('engine'))).toBe('propellant');
  });

  it('feeds only its own motor, never a liquid engine', () => {
    const reach = (of: typeof assembly, id: string) => fireableEngines(of).find((engine) => engine.part.instanceId === id)!.reach.map((tank) => tank.instanceId);
    expect(reach(assembly, 'engine')).toEqual(['tank']);
    // A solid motor under a liquid tank burns only its own fuel.
    const underTank = assemble(
      blueprintFromStack('Solid under a tank', [
        { id: 'capsule', partId: 'capsule' },
        { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 2 } },
        { id: 'solid', partId: 'solid-motor' },
      ]),
      catalog,
    );
    expect(reach(underTank, 'solid')).toEqual(['solid']);
  });

  it('never feeds a fuel cell', () => {
    expect(tankParts(assembly).map((tank) => tank.instanceId)).toEqual(['tank']);
  });
});
