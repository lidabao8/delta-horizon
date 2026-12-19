import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../../sim/data/blueprintSchema';
import { testSim } from '../../sim/testing/sim';
import { assemble } from '../../sim/vessel/assemble';
import { shroudsOf } from './shrouds';
import { assemblePlaced } from '../../sim/vessel/placed';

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

  it('in flight a decoupler at the bottom of the rocket keeps its shroud, as in the builder (2026-12-19)', () => {
    expect(shroudsOf(assemble(rocket(false), catalog), true).map((shroud) => shroud.engineIds)).toEqual([['engine']]);
    expect(shroudsOf(assemble(rocket(true), catalog), true)).toHaveLength(1);
  });
});

describe('the shroud over a tucked engine', () => {
  it('comes down to the tucked engine\'s bottom, so the overlap looks like the shroud, and reaches the engine top', () => {
    const engineH = catalog.parts['engine-a']!.heightM;
    const decouplerH = catalog.parts['decoupler']!.heightM;
    const depth = decouplerH / 2;
    const blueprint: Blueprint = {
      formatVersion: 5,
      name: 'Tuck',
      parts: [
        { id: 'engine', partId: 'engine-a', attachedTo: null, place: { x: 0, y: engineH / 2, rot: 0, flip: false } },
        { id: 'dec', partId: 'decoupler', attachedTo: { instanceId: 'engine', node: 'bottom' }, place: { x: 0, y: depth - decouplerH / 2, rot: 0, flip: false } },
      ],
    };
    const assembly = assemblePlaced(blueprint, catalog, new Map(blueprint.parts.map((part) => [part.id, part.place!])));
    const dec = assembly.allParts.find((part) => part.instanceId === 'dec')!;
    const engine = assembly.allParts.find((part) => part.instanceId === 'engine')!;
    const [shroud] = shroudsOf(assembly, false);
    expect(shroud).toBeDefined();
    expect(engine.bottomM).toBeLessThan(dec.bottomM + dec.heightM - 0.01);
    expect(shroud!.bottomY).toBeCloseTo(engine.bottomM, 9);
    expect(shroud!.bottomY).toBeGreaterThan(dec.bottomM);
    expect(shroud!.diameterM).toBeCloseTo(dec.diameterM, 9);
    expect(shroud!.bottomY + shroud!.heightM).toBeCloseTo(engine.bottomM + engine.heightM, 9);
  });
});
