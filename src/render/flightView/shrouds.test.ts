import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../../sim/data/blueprintSchema';
import { testSim } from '../../sim/testing/sim';
import { assemble } from '../../sim/vessel/assemble';
import { shroudsOf } from './shrouds';

const { catalog } = testSim();
const rocket = (withBelow: boolean): Blueprint => ({
  formatVersion: 5,
  name: 'Shroud test',
  parts: [
    { id: 'capsule', partId: 'capsule', attachedTo: null },
    { id: 'tank', partId: 'tank', params: { diameterM: 1.5, lengthM: 1.5 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
    { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'tank', node: 'bottom' } },
    { id: 'dec', partId: 'decoupler', params: { diameterM: 1.5, lengthM: 0.25 }, attachedTo: { instanceId: 'engine', node: 'bottom' } },
    ...(withBelow ? [{ id: 'tank2', partId: 'tank', params: { diameterM: 1.5, lengthM: 1.5 }, attachedTo: { instanceId: 'dec', node: 'bottom' as const } }] : []),
  ],
});

describe('decoupler shrouds', () => {
  it('stand on the decoupler and cover the whole engine above it, as soon as it is attached, widening to the part above', () => {
    const [shroud] = shroudsOf(assemble(rocket(false), catalog), false);
    expect(shroud).toBeDefined();
    expect(shroud!.engineIds).toEqual(['engine']);
    expect(shroud!.heightM).toBe(catalog.parts['engine-a']!.heightM);
    expect(shroud!.diameterM).toBe(1.5);
    expect(shroud!.topDiameterM).toBe(1.5);
  });

  it('in flight a decoupler with nothing below it has dropped its stage: no shroud on the engine', () => {
    expect(shroudsOf(assemble(rocket(false), catalog), true)).toHaveLength(0);
    expect(shroudsOf(assemble(rocket(true), catalog), true)).toHaveLength(1);
  });
});
