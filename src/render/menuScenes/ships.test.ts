import { describe, expect, it } from 'vitest';
import { testCatalog } from '../../sim/testing/catalog';
import { assemble } from '../../sim/vessel/assemble';
import { beamCore, catalyzedShip, fusionSkimmer, lander, magSailShip, ramjetShip, torchRunner } from './ships';

describe('menu ships', () => {
  it('each assembles from the shipped parts', () => {
    const catalog = testCatalog();
    for (const make of [lander, fusionSkimmer, torchRunner, beamCore, catalyzedShip, ramjetShip, magSailShip]) {
      const assembly = assemble(make(), catalog);
      expect(assembly.heightM).toBeGreaterThan(2);
      expect(assembly.allParts.length).toBe(make().parts.length);
    }
  });
});

describe('menu ships pass the stacking rules', () => {
  it('has no stack issues', async () => {
    const { stackIssues } = await import('../../sim/vessel/blueprint');
    const catalog = testCatalog();
    for (const make of [lander, fusionSkimmer, torchRunner, beamCore, catalyzedShip, ramjetShip, magSailShip]) {
      expect(stackIssues(make(), catalog), make().name).toEqual([]);
    }
  });
});
