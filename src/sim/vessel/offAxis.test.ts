import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { nodeTargetAt } from '../../render/builderView/targets';
import { testCatalog } from '../testing/catalog';
import { assemble, fullPropellant } from './assemble';
import { designIssues, stackIssues } from './blueprint';
import { columnOfPart, columnParts, removePart } from './builder';
import { massProps } from './massProps';
import { attachSection } from './sections';
import { coreColumn } from './tree';

const catalog = testCatalog();

/** A capsule on a wide (2.5 m) tank, with two engines hanging off the axis from the tank's bottom face, a mirrored pair. */
const twinEngines = (acrossM = 0.7): Blueprint => ({
  formatVersion: 4,
  name: 'Wide tank, two engines',
  parts: [
    { id: 'capsule', partId: 'capsule', attachedTo: null },
    { id: 'tank', partId: 'tank', params: { diameterM: 2.5, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
    { id: 'eng-l', partId: 'engine-a', mirror: 'eng-r', attachedTo: { instanceId: 'tank', node: 'bottom', acrossM } },
    { id: 'eng-r', partId: 'engine-a', mirror: 'eng-l', attachedTo: { instanceId: 'tank', node: 'bottom', acrossM: -acrossM } },
  ],
});

describe('parts off the axis on a face (Milestone 5)', () => {
  it('hang flush against the face, at their offset, each in a column of its own, and the core column ignores them', () => {
    const design = twinEngines();
    expect(designIssues(design, catalog)).toEqual([]);
    expect(coreColumn(design).map((part) => part.id)).toEqual(['capsule', 'tank']);
    const assembly = assemble(design, catalog);
    const tank = assembly.allParts.find((part) => part.instanceId === 'tank')!;
    const left = assembly.allParts.find((part) => part.instanceId === 'eng-l')!;
    const right = assembly.allParts.find((part) => part.instanceId === 'eng-r')!;
    expect(left.acrossM).toBe(0.7);
    expect(right.acrossM).toBe(-0.7);
    expect(left.bottomM + left.heightM).toBeCloseTo(tank.bottomM, 12);
    expect([left.column, right.column].sort()).toEqual([1, 2]);
  });

  it('a mirrored pair keeps the center of mass on the axis, a lone one does not', () => {
    const pair = assemble(twinEngines(), catalog);
    expect(massProps(pair, fullPropellant(pair)).comAcrossM).toBe(0);
    const lone = twinEngines();
    const loneAssembly = assemble({ ...lone, parts: lone.parts.filter((part) => part.id !== 'eng-r').map(({ mirror: _m, ...part }) => part) }, catalog);
    expect(massProps(loneAssembly, fullPropellant(loneAssembly)).comAcrossM).not.toBe(0);
  });

  it('can put a tank off the center of the capsule', () => {
    const design: Blueprint = {
      formatVersion: 4,
      name: 'Off-center tank',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom', acrossM: 0.4 } },
        { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'tank', node: 'bottom' } },
      ],
    };
    expect(designIssues(design, catalog)).toEqual([]);
    const assembly = assemble(design, catalog);
    expect(assembly.allParts.map((part) => [part.instanceId, part.acrossM])).toEqual([['capsule', 0], ['tank', 0.4], ['engine', 0.4]]);
  });

  it('is refused when the faces would not touch, or on a side', () => {
    const far = twinEngines(1.9);
    expect(stackIssues(far, catalog).join()).toMatch(/faces touch/);
    const side: Blueprint = { ...twinEngines(), parts: twinEngines().parts.map((part) => (part.id === 'eng-l' ? { ...part, attachedTo: { instanceId: 'tank', node: 'left' as const, alongM: 1, acrossM: 0.5 } } : part)) };
    expect(stackIssues(side, catalog).join()).toMatch(/only a main part on a top or bottom node/);
  });

  it('are columns for the builder: keyed by the held part, removed whole, nothing goes between them and their face', () => {
    const design = twinEngines();
    expect(columnOfPart(design, 'eng-l')).toBe('eng-l');
    expect(columnParts(design, 'eng-l', catalog).map((part) => part.id)).toEqual(['eng-l']);
    expect(removePart(design, catalog, 'eng-l').parts.map((part) => part.id)).toEqual(['capsule', 'tank']);
    const insert = attachSection(design, catalog, { parts: [{ id: 'x', partId: 'tank', attachedTo: null }], roots: ['x'] }, { kind: 'column', column: 'eng-l', index: 0 }, false);
    expect(insert).toEqual({ ok: false, reason: 'Nothing goes between a part and the face it hangs from.' });
  });

  it('go on a face through the builder operation, with a twin on the other side of the axis', () => {
    const design = twinEngines();
    const bare: Blueprint = { ...design, parts: design.parts.filter((part) => part.partId !== 'engine-a') };
    const section = { parts: [{ id: 'e', partId: 'engine-a', attachedTo: null }], roots: ['e'] };
    const placed = attachSection(bare, catalog, section, { kind: 'node', parentId: 'tank', node: 'bottom', acrossM: 0.7 }, true);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const engines = placed.blueprint.parts.filter((part) => part.partId === 'engine-a');
    expect(engines.map((part) => part.attachedTo!.acrossM).sort()).toEqual([-0.7, 0.7]);
    expect(designIssues(placed.blueprint, catalog)).toEqual([]);
    const lone = attachSection(bare, catalog, section, { kind: 'node', parentId: 'tank', node: 'bottom', acrossM: 0.7 }, false);
    expect(lone.ok && lone.blueprint.parts.filter((part) => part.partId === 'engine-a')).toHaveLength(1);
    expect(attachSection(bare, catalog, section, { kind: 'node', parentId: 'tank', node: 'bottom', acrossM: 0 }, false).ok).toBe(false);
  });

  it('overlapping engines are refused', () => {
    const bare: Blueprint = { ...twinEngines(), parts: twinEngines().parts.filter((part) => part.partId !== 'engine-a') };
    const section = { parts: [{ id: 'e', partId: 'engine-a', attachedTo: null }], roots: ['e'] };
    const first = attachSection(bare, catalog, section, { kind: 'node', parentId: 'tank', node: 'bottom', acrossM: 0.3 }, false);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = attachSection(first.blueprint, catalog, section, { kind: 'node', parentId: 'tank', node: 'bottom', acrossM: 0.5 }, false);
    expect(second).toEqual({ ok: false, reason: 'There is no room there: parts would overlap.' });
  });
});

describe('dropping a part off the axis under a wide tank', () => {
  const bare = assemble({ ...twinEngines(), parts: twinEngines().parts.filter((part) => part.partId !== 'engine-a') }, catalog);
  const tank = bare.allParts.find((part) => part.instanceId === 'tank')!;

  it('snaps its offset to the grid (exactly with a step of 0), and on the axis it is left to the column', () => {
    const probe = { x: -0.73, bottomY: tank.bottomM - 1.5, topY: tank.bottomM - 0.05, halfWidthM: 0.625 };
    expect(nodeTargetAt(bare, probe, 0.05)).toMatchObject({ kind: 'node', parentId: 'tank', node: 'bottom', acrossM: 0.75 });
    expect(nodeTargetAt(bare, probe, 0)).toMatchObject({ acrossM: 0.73 });
    expect(nodeTargetAt(bare, { ...probe, x: 0.01 }, 0.05)).toBeNull();
    expect(nodeTargetAt(bare, { ...probe, bottomY: -9, topY: -7.5 }, 0.05)).toBeNull();
  });
});
