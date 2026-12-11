import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { assemble } from '../vessel/assemble';
import { blueprintFromStack } from '../vessel/blueprint';
import { findScenario } from './scenarios';

describe('playtest scenarios (2026-12-05)', () => {
  const sim = testSim();
  const rocket = blueprintFromStack('Unused', [{ id: 'capsule', partId: 'capsule' }]);
  it.each(['fusion-tempest', 'fusion-titanus', 'fusion-aster', 'fusion-torch-cradle', 'inflatable-orbit'])('%s builds one vessel in orbit', (id) => {
    const world = findScenario(id).build(sim, rocket);
    expect(world.vessels).toHaveLength(1);
    expect(world.vessels[0]!.motion.kind).not.toBe('landed');
  });
});

describe('the inflatable playtest ship', () => {
  it('inflates against the capsule, with no gap', () => {
    const sim = testSim();
    const world = findScenario('inflatable-orbit').build(sim, blueprintFromStack('Unused', [{ id: 'capsule', partId: 'capsule' }]));
    const blueprint = world.vessels[0]!.blueprint;
    const inflated = { ...blueprint, parts: blueprint.parts.map((part) => (part.id === 'balloon' ? { ...part, params: { ...(part.params ?? {}), inflated: true as const } } : part)) };
    const parts = assemble(inflated, sim.catalog).allParts;
    const balloon = parts.find((part) => part.instanceId === 'balloon')!;
    const capsule = parts.find((part) => part.instanceId === 'capsule')!;
    expect(balloon.diameterM).toBeGreaterThan(4);
    expect(balloon.bottomM).toBeCloseTo(capsule.bottomM + capsule.heightM, 6);
  });
});
