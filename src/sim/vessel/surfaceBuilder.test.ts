import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { columnKeys, surfaceTargetAt } from '../../render/builderView/targets';
import { testCatalog } from '../testing/catalog';
import { assemble } from './assemble';
import { designIssues } from './blueprint';
import { addPart, columnOfPart, columnParts, removePart, resizeTank } from './builder';
import { attachSection, detachSection } from './sections';

const catalog = testCatalog();

/** A capsule on a 2 m tank and an engine: room beside it for a long tank hanging from its side. */
const base = (): Blueprint => ({
  formatVersion: 4,
  name: 'Base',
  parts: [
    { id: 'capsule', partId: 'capsule', attachedTo: null },
    { id: 'core', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
    { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'core', node: 'bottom' } },
  ],
});

/** The starter rocket with a tank and engine hanging from the side of its lander tank, no decoupler. */
function withSide(design = base()): Blueprint {
  const placed = attachSection(
    design,
    catalog,
    {
      parts: [
        { id: 'st', partId: 'tank', params: { diameterM: 1, lengthM: 5 }, attachedTo: null },
        { id: 'se', partId: 'engine-a', attachedTo: { instanceId: 'st', node: 'bottom' } },
      ],
      roots: ['st'],
    },
    { kind: 'side', parentId: 'core', node: 'left', alongM: 1 },
    false,
  );
  if (!placed.ok) throw new Error(placed.reason);
  return placed.blueprint;
}

describe('the builder with parts hanging from the side of a tank', () => {
  it('attaches a main part to a side, with its height, and the design is sound', () => {
    const design = withSide();
    const root = design.parts.find((part) => part.id === 'st')!;
    expect(root.attachedTo).toEqual({ instanceId: 'core', node: 'left', alongM: 1 });
    expect(designIssues(design, catalog)).toEqual([]);
  });

  it('gives a column its own key, the id of the held part', () => {
    const design = withSide();
    expect(columnOfPart(design, 'st')).toBe('st');
    expect(columnOfPart(design, 'se')).toBe('st');
    expect(columnParts(design, 'st', catalog).map((part) => part.id)).toEqual(['st', 'se']);
    expect(columnKeys(assemble(design, catalog))).toEqual([null, 'st']);
  });

  it('puts a part into the gap of such a column, keeping the held part held at its height', () => {
    const design = withSide();
    const added = addPart(design, catalog, 'decoupler', 1, 'st', false).blueprint;
    expect(columnParts(added, 'st', catalog).map((part) => part.id)).toEqual(['st', 'decoupler-1', 'se']);
    expect(added.parts.find((part) => part.id === 'st')!.attachedTo).toEqual({ instanceId: 'core', node: 'left', alongM: 1 });
    expect(designIssues(added, catalog)).toEqual([]);
    // Above the held part: the new top part takes the held link only if it becomes held; the held part stays held.
    const above = addPart(design, catalog, 'parachute', 0, 'st', false).blueprint;
    expect(above.parts.find((part) => part.id === 'st')!.attachedTo!.alongM).toBe(1);
  });

  it('deleting the held part takes only its own column, and deleting one below it keeps the held part', () => {
    const design = withSide();
    const gone = removePart(design, catalog, 'st');
    expect(gone.parts.map((part) => part.id).sort()).toEqual(base().parts.map((part) => part.id).sort());
    const lower = removePart(design, catalog, 'se');
    expect(lower.parts.map((part) => part.id)).toContain('st');
    expect(lower.parts.map((part) => part.id)).not.toContain('se');
    expect(lower.parts).toHaveLength(base().parts.length + 1);
  });

  it('lifts the column and puts it back where it was, with mirror giving a twin on the other side', () => {
    const design = withSide();
    const lifted = detachSection(design, catalog, 'st', false);
    if (!lifted.ok || !lifted.rest) throw new Error('lift failed');
    expect(lifted.section.parts.map((part) => part.id).sort()).toEqual(['se', 'st']);
    const back = attachSection(lifted.rest, catalog, lifted.section, { kind: 'side', parentId: 'core', node: 'left', alongM: 1 }, false);
    expect(back.ok && assemble(back.blueprint, catalog).allParts.map((p) => [p.instanceId, p.bottomM, p.acrossM])).toEqual(assemble(design, catalog).allParts.map((p) => [p.instanceId, p.bottomM, p.acrossM]));
    const twin = attachSection(lifted.rest, catalog, lifted.section, { kind: 'side', parentId: 'core', node: 'left', alongM: 1 }, true);
    expect(twin.ok).toBe(true);
    if (!twin.ok) return;
    const across = assemble(twin.blueprint, catalog).allParts.filter((part) => part.def.tank && part.instanceId.startsWith('tank-') || part.instanceId === 'st').map((part) => part.acrossM);
    expect(Math.max(...across)).toBeGreaterThan(0);
    expect(Math.min(...across)).toBeLessThan(0);
    expect(designIssues(twin.blueprint, catalog)).toEqual([]);
  });

  it('refuses the capsule on a side', () => {
    expect(attachSection(base(), catalog, { parts: [{ id: 'c2', partId: 'capsule', attachedTo: null }], roots: ['c2'] }, { kind: 'side', parentId: 'core', node: 'left', alongM: 1 }, false)).toEqual({ ok: false, reason: 'The capsule cannot hang from the side of another part.' });
  });

  it('a held part beside a tank is a surface target, level with its centre, and over the tank it is not', () => {
    const assembly = assemble(base(), catalog);
    const tank = assembly.core.find((part) => part.instanceId === 'core')!;
    const y = tank.bottomM + tank.heightM - 0.5;
    const beside = surfaceTargetAt(assembly, { x: tank.diameterM / 2 + 0.5 + 0.1, y }, 0.5);
    expect(beside).toMatchObject({ kind: 'side', parentId: 'core', node: 'right', alongM: 0.5 });
    expect(surfaceTargetAt(assembly, { x: 0.1, y }, 0.5)).toBeNull();
    expect(surfaceTargetAt(assembly, { x: tank.diameterM / 2 + 4, y }, 0.5)).toBeNull();
  });
});

describe('resizing the nose cone', () => {
  it('sets both sizes within its range and leaves it exact at its catalog size', () => {
    const design = addPart(base(), catalog, 'nose-cone', 0).blueprint;
    const bigger = resizeTank(design, catalog, 'nose-cone-1', { diameterM: 2, lengthM: 3 });
    const sized = assemble(bigger, catalog).allParts.find((part) => part.instanceId === 'nose-cone-1')!;
    expect([sized.diameterM, sized.heightM]).toEqual([2, 3]);
    expect(resizeTank(bigger, catalog, 'nose-cone-1', { diameterM: 99 }).parts.find((part) => part.id === 'nose-cone-1')!.params!.diameterM).toBe(5);
    const reset = assemble(resizeTank(bigger, catalog, 'nose-cone-1', { diameterM: 1.25, lengthM: 1 }), catalog).allParts.find((part) => part.instanceId === 'nose-cone-1')!;
    expect(reset.dryMassKg).toBe(catalog.parts['nose-cone']!.dryMassKg);
  });
});

describe('stack decouplers and the side of a tank', () => {
  it('are refused (a radial decoupler is for the side), in the rules and in the builder operation', () => {
    const design = base();
    const bad: Blueprint = { ...design, parts: [...design.parts, { id: 'dec', partId: 'decoupler', attachedTo: { instanceId: 'core', node: 'left', alongM: 1 } }] };
    expect(designIssues(bad, catalog).join()).toMatch(/use a radial decoupler/);
    const result = attachSection(design, catalog, { parts: [{ id: 'd2', partId: 'decoupler', attachedTo: null }], roots: ['d2'] }, { kind: 'side', parentId: 'core', node: 'left', alongM: 1 }, false);
    expect(result).toEqual({ ok: false, reason: 'A stack decoupler goes in a column: use a radial decoupler on the side.' });
  });
});
