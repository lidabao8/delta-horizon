import { describe, expect, it } from 'vitest';
import { testCatalog } from '../../sim/testing/catalog';
import { assemble } from '../../sim/vessel/assemble';
import { blueprintFromStack } from '../../sim/vessel/blueprint';
import { foldingWingSpanM } from '../parts/power';
import { extendedShapes, insideShape } from './extendedShapes';
import { drawnX } from './vesselGraphic';

describe('open shapes of moving parts (2026-12-12)', () => {
  const catalog = testCatalog();
  const stack = blueprintFromStack('Test', [
    { id: 'capsule', partId: 'capsule' },
    { id: 'tank', partId: 'tank', params: { diameterM: 2, lengthM: 3 } },
  ]);
  const assembly = assemble(
    {
      ...stack,
      parts: [
        ...stack.parts,
        { id: 'radiator-l', partId: 'radiator', attachedTo: { instanceId: 'tank', node: 'left' as const, alongM: 1.5 } },
        { id: 'radiator-r', partId: 'radiator', attachedTo: { instanceId: 'tank', node: 'right' as const, alongM: 1.5 } },
      ],
    },
    catalog,
  );
  const radiator = (id: string) => assembly.sideParts.find((part) => part.instanceId === id)!;

  it('lists nothing for folded parts', () => {
    expect(extendedShapes(assembly, undefined)).toEqual([]);
    expect(extendedShapes(assembly, { 'radiator-l': 0, 'radiator-r': 0 })).toEqual([]);
  });

  it('covers an open radiator wing, away from the tank, and not the far side', () => {
    const shapes = extendedShapes(assembly, { 'radiator-l': 1, 'radiator-r': 1 });
    expect(shapes.map((shape) => shape.partId).sort()).toEqual(['radiator-l', 'radiator-r']);
    for (const id of ['radiator-l', 'radiator-r']) {
      const part = radiator(id);
      const shape = shapes.find((candidate) => candidate.partId === id)!;
      // Outward is away from the tank's axis (drawing x = 0).
      const away = Math.sign(drawnX(part));
      const span = foldingWingSpanM(part.heightM, 1);
      expect(span).toBeGreaterThan(part.heightM * 0.8);
      const middleOfWing = { x: drawnX(part) + away * (part.diameterM / 2 + span / 2), y: part.centreM };
      expect(insideShape(shape, middleOfWing)).toBe(true);
      // Beyond its tip, and over the tank, it is not the wing.
      expect(insideShape(shape, { x: drawnX(part) + away * (part.diameterM / 2 + span + 0.1), y: part.centreM })).toBe(false);
      expect(insideShape(shape, { x: 0, y: part.centreM })).toBe(false);
      // Above the wing is not it either.
      expect(insideShape(shape, { x: middleOfWing.x, y: part.bottomM + part.heightM + 0.1 })).toBe(false);
    }
  });

  it('grows the shape as the wing opens', () => {
    const half = extendedShapes(assembly, { 'radiator-l': 0.5 })[0]!;
    const full = extendedShapes(assembly, { 'radiator-l': 1 })[0]!;
    const width = (shape: typeof half) => Math.max(...shape.corners.map((c) => c.x)) - Math.min(...shape.corners.map((c) => c.x));
    expect(width(half)).toBeGreaterThan(0);
    expect(width(half)).toBeLessThan(width(full));
  });
});
