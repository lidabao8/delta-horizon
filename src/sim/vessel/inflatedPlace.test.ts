import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { testCatalog } from '../testing/catalog';
import { assemble, type Assembly } from './assemble';
import { defaultParams } from './builder';
import { mergePiece, newPiece } from './freeBuilder';
import { inflatedBounds, partBounds, type Bounds } from './inflatableRules';

/**
 * An inflated Inflatable Sphere (2026-12-04) swells away from the part it is attached to, keeping that face where it was:
 * in flight it sits exactly where the builder's dashed outline (`inflatedBounds`) showed it, never over its neighbour.
 */
describe('an inflated sphere', () => {
  const catalog = testCatalog();
  const capsule = catalog.parts['capsule']!;
  const sphere = catalog.parts['inflatable-tank']!;
  const mount = catalog.parts['radial-mount']!;
  const piece = (partId: string) => newPiece(catalog, partId, defaultParams(catalog, partId));
  const put = (rocket: Blueprint, partId: string, x: number, y: number): Blueprint => {
    const merged = mergePiece(rocket, piece(partId), catalog, x, y);
    if (!merged.ok) throw new Error(merged.reason);
    return merged.rocket;
  };
  const start = (): Blueprint => ({ ...piece('capsule'), name: 'Sphere' });
  const inflate = (design: Blueprint, id: string): Blueprint => ({
    ...design,
    parts: design.parts.map((part) => (part.id === id ? { ...part, params: { ...(part.params ?? {}), inflated: true } } : part)),
  });
  /** A part's bounds relative to the capsule, so a moved base does not count. */
  const relative = (bounds: Bounds, assembly: Assembly): Bounds => {
    const cap = assembly.allParts.find((part) => part.instanceId === 'capsule-1')!;
    return { alongMin: bounds.alongMin - cap.bottomM, alongMax: bounds.alongMax - cap.bottomM, acrossMin: bounds.acrossMin - cap.acrossM, acrossMax: bounds.acrossMax - cap.acrossM };
  };
  const check = (design: Blueprint, id: string) => {
    const packed = assemble(design, catalog);
    const outline = relative(inflatedBounds(packed.allParts.find((part) => part.instanceId === id)!, packed), packed);
    const flown = assemble(inflate(design, id), catalog);
    const actual = relative(partBounds(flown.allParts.find((part) => part.instanceId === id)!), flown);
    for (const key of ['alongMin', 'alongMax', 'acrossMin', 'acrossMax'] as const) expect(actual[key], key).toBeCloseTo(outline[key], 9);
    return actual;
  };
  const capHalf = { across: capsule.diameterM / 2, along: capsule.heightM / 2 };

  it('on top of the stack grows up from the capsule’s top', () => {
    const bounds = check(put(start(), 'inflatable-tank', 0, capHalf.along + sphere.heightM / 2), 'inflatable-tank-1');
    expect(bounds.alongMin).toBeCloseTo(capsule.heightM, 9);
  });

  it('below the stack grows down from the capsule’s bottom', () => {
    const bounds = check(put(start(), 'inflatable-tank', 0, -(capHalf.along + sphere.heightM / 2)), 'inflatable-tank-1');
    expect(bounds.alongMax).toBeCloseTo(0, 9);
  });

  for (const side of [1, -1]) {
    it(`on a radial mount on the ${side > 0 ? 'right' : 'left'} grows outward from the mount`, () => {
      let design = put(start(), 'radial-mount', side * (capHalf.across + mount.diameterM / 2), 0);
      design = put(design, 'inflatable-tank', side * (capHalf.across + mount.diameterM + sphere.diameterM / 2), 0);
      const id = design.parts.find((part) => part.partId === 'inflatable-tank')!.id;
      const bounds = check(design, id);
      // Across is the table's x negated: the right (x > 0) is negative across.
      if (side > 0) expect(bounds.acrossMax).toBeCloseTo(-(capHalf.across + mount.diameterM), 9);
      else expect(bounds.acrossMin).toBeCloseTo(capHalf.across + mount.diameterM, 9);
    });
  }
});
