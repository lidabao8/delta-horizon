import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { testCatalog } from '../testing/catalog';
import { assemble, type Assembly, type StackPart } from './assemble';
import { blueprintFromStack } from './blueprint';
import { canAttachAroundInflatable, inflatablePlacementIssues, inflatedBounds, inflatedDiameterM, partBounds } from './inflatableRules';
import { overlapIssues } from './overlap';

const catalog = testCatalog();
const TANK = { diameterM: 2, lengthM: 2 };

const part = (assembly: Assembly, id: string): StackPart => assembly.allParts.find((candidate) => candidate.instanceId === id)!;

/** Capsule, tank, then the sphere at the bottom end of the stack. */
const sphereAtBottom = (inflated?: number): Blueprint =>
  blueprintFromStack('Sphere at the end', [
    { id: 'capsule', partId: 'capsule' },
    { id: 'tank', partId: 'tank', params: TANK },
    { id: 'sphere', partId: 'inflatable-tank', ...(inflated !== undefined ? { params: { inflatedDiameterM: inflated } } : {}) },
  ]);

/** The sphere between the capsule and a tank: not allowed. */
const sphereInMiddle = (): Blueprint =>
  blueprintFromStack('Sphere in the middle', [
    { id: 'capsule', partId: 'capsule' },
    { id: 'sphere', partId: 'inflatable-tank' },
    { id: 'tank', partId: 'tank', params: TANK },
  ]);

/** A sphere hung from a tank's side node. */
const sphereOnSide = (): Blueprint => {
  const stack = blueprintFromStack('Sphere on the side', [
    { id: 'capsule', partId: 'capsule' },
    { id: 'tank', partId: 'tank', params: TANK },
  ]);
  return { ...stack, parts: [...stack.parts, { id: 'sphere', partId: 'inflatable-tank', attachedTo: { instanceId: 'tank', node: 'right', alongM: 1 } }] };
};

describe('the Inflatable Sphere rules (Milestone F)', () => {
  it('reads the inflated size from the part, clamped to the catalog range, and is null for other parts', () => {
    const def = catalog.parts['inflatable-tank']!.tank!.inflatable!;
    expect(inflatedDiameterM(part(assemble(sphereAtBottom(), catalog), 'sphere'))).toBe(def.defaultDiameterM);
    expect(inflatedDiameterM(part(assemble(sphereAtBottom(10), catalog), 'sphere'))).toBe(10);
    expect(inflatedDiameterM(part(assemble(sphereAtBottom(), catalog), 'tank'))).toBeNull();
  });

  it('leaves every other part at its packed outline', () => {
    const assembly = assemble(sphereAtBottom(), catalog);
    expect(inflatedBounds(part(assembly, 'tank'), assembly)).toEqual(partBounds(part(assembly, 'tank')));
  });

  it('grows away from the part it hangs from: down from the bottom of a stack, outward from a side', () => {
    const bottom = assemble(sphereAtBottom(8), catalog);
    const packed = partBounds(part(bottom, 'sphere'));
    const grown = inflatedBounds(part(bottom, 'sphere'), bottom);
    expect(grown.alongMax).toBeCloseTo(packed.alongMax, 9); // stays against the tank above
    expect(grown.alongMax - grown.alongMin).toBeCloseTo(8, 9);
    expect(grown.acrossMax - grown.acrossMin).toBeCloseTo(8, 9);

    const side = assemble(sphereOnSide(), catalog);
    const sidePacked = partBounds(part(side, 'sphere'));
    const sideGrown = inflatedBounds(part(side, 'sphere'), side);
    const tank = partBounds(part(side, 'tank'));
    const outward = sidePacked.acrossMin >= tank.acrossMax - 1e-6;
    // Anchored on the face against the tank, so it never swells back into it.
    if (outward) expect(sideGrown.acrossMin).toBeCloseTo(sidePacked.acrossMin, 9);
    else expect(sideGrown.acrossMax).toBeCloseTo(sidePacked.acrossMax, 9);
    expect(sideGrown.acrossMax - sideGrown.acrossMin).toBeCloseTo(8, 9);
  });

  it('allows a sphere at the end of a stack or on the side, not in the middle', () => {
    expect(inflatablePlacementIssues(assemble(sphereAtBottom(), catalog))).toEqual([]);
    expect(inflatablePlacementIssues(assemble(sphereOnSide(), catalog))).toEqual([]);
    const issues = inflatablePlacementIssues(assemble(sphereInMiddle(), catalog));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('end of a stack or mounted on the side');
  });

  it('a sphere at the root may carry parts on one face only', () => {
    const rootSphere = blueprintFromStack('Root sphere', [
      { id: 'sphere', partId: 'inflatable-tank' },
      { id: 'tank', partId: 'tank', params: TANK },
    ]);
    expect(inflatablePlacementIssues(assemble(rootSphere, catalog))).toEqual([]);
  });

  it('the builder may not attach onto a sphere that hangs from something, nor onto a second face of a root sphere', () => {
    expect(canAttachAroundInflatable(sphereAtBottom(), catalog, 'sphere', 'bottom')).toBe(false);
    expect(canAttachAroundInflatable(sphereAtBottom(), catalog, 'tank', 'right')).toBe(true); // not a sphere
    const rootSphere = blueprintFromStack('Root sphere', [
      { id: 'sphere', partId: 'inflatable-tank' },
      { id: 'tank', partId: 'tank', params: TANK },
    ]);
    expect(canAttachAroundInflatable(rootSphere, catalog, 'sphere', 'bottom')).toBe(true); // the face already in use
    expect(canAttachAroundInflatable(rootSphere, catalog, 'sphere', 'top')).toBe(false);
    const bare: Blueprint = { ...rootSphere, parts: [rootSphere.parts[0]!] };
    expect(canAttachAroundInflatable(bare, catalog, 'sphere', 'top')).toBe(true);
  });

  it('the overlap check flags a part the sphere would swell into, and says so', () => {
    // A small tank on the tank's side, hanging below its bottom face: clear of the packed sphere, inside the 14 m one.
    const base = sphereAtBottom(14);
    const crowded: Blueprint = { ...base, parts: [...base.parts, { id: 'pod', partId: 'tank', params: { diameterM: 1, lengthM: 1 }, attachedTo: { instanceId: 'tank', node: 'left', alongM: 2.3 } }] };
    const issues = overlapIssues(assemble(crowded, catalog));
    expect(issues).toContain('"sphere" and "pod" overlap when inflated');
    expect(issues).not.toContain('"sphere" and "pod" overlap');
  });

  it('a lone sphere at the end of a stack overlaps nothing', () => {
    expect(overlapIssues(assemble(sphereAtBottom(14), catalog))).toEqual([]);
  });
});
