import { describe, expect, it } from 'vitest';
import { testCatalog } from '../../sim/testing/catalog';
import { mergePiece, newPiece } from '../../sim/vessel/freeBuilder';
import { assemble } from '../../sim/vessel/assemble';
import { leanOf } from './lean';

describe('leaning side parts', () => {
  const catalog = testCatalog();
  const capsuleDef = catalog.parts['capsule']!;
  const onCapsuleSide = (partId: string, params: Record<string, number>, widthM: number) => {
    const result = mergePiece(newPiece(catalog, 'capsule', undefined), newPiece(catalog, partId, params), catalog, capsuleDef.diameterM / 2 + widthM / 2, 0);
    if (!result.ok) throw new Error(result.reason);
    const assembly = assemble(result.rocket, catalog);
    return leanOf(assembly, assembly.allParts.find((part) => part.instanceId === result.ids[0])!);
  };

  it('leans a tank against the capsule cone', () => {
    expect(onCapsuleSide('tank', { diameterM: 0.5, lengthM: 0.5 }, 0.5)).not.toBeNull();
  });

  it('never leans a sphere tank, so its collar stays square to the face it joins', () => {
    expect(onCapsuleSide('sphere-tank', { diameterM: 1, lengthM: 1 }, 1)).toBeNull();
  });
});
