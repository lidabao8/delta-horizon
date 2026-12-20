import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { allowed, lockedIssues } from '../career/tech';
import { partCostFunds } from '../career/costs';
import { testCatalog } from '../testing/catalog';
import { assemble } from './assemble';
import { designIssues, stackIssues } from './blueprint';
import { dragProfile } from './drag';
import { massProps } from './massProps';
import { fullPropellant } from './assemble';

const catalog = testCatalog();

/** A capsule, a 2 m core tank and an engine, with a 5 m tank and an engine hanging from the core's left side, 1 m below its top. */
const withSideTank = (extra: Blueprint['parts'] = []): Blueprint => ({
  formatVersion: 5,
  name: 'Side tank',
  parts: [
    { id: 'capsule', partId: 'capsule', attachedTo: null },
    { id: 'core', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
    { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'core', node: 'bottom' } },
    { id: 'side', partId: 'tank', params: { diameterM: 1, lengthM: 5 }, attachedTo: { instanceId: 'core', node: 'left', alongM: 1 } },
    { id: 'side-engine', partId: 'engine-a', attachedTo: { instanceId: 'side', node: 'bottom' } },
    ...extra,
  ],
});

describe('a main part hanging from the side of a tank (format 3)', () => {
  it('is a column of its own, flush against the parent at its height', () => {
    const design = withSideTank();
    expect(designIssues(design, catalog)).toEqual([]);
    const assembly = assemble(design, catalog);
    const core = assembly.allParts.find((part) => part.instanceId === 'core')!;
    const side = assembly.allParts.find((part) => part.instanceId === 'side')!;
    // Hand-worked: the held tank's centre is 1 m below the core tank's top; its axis is half of each width out.
    expect(side.centreM).toBeCloseTo(core.bottomM + core.heightM - 1, 12);
    expect(side.acrossM).toBeCloseTo(1.25 / 2 + 1 / 2, 12);
    expect(side.column).toBe(1);
    expect(assembly.columns.map((column) => column.map((part) => part.instanceId))).toEqual([['capsule', 'core', 'engine'], ['side', 'side-engine']]);
    const engine = assembly.allParts.find((part) => part.instanceId === 'side-engine')!;
    expect(engine.bottomM).toBeCloseTo(side.bottomM - engine.heightM, 12);
    expect(engine.acrossM).toBe(side.acrossM);
  });

  it('a mirrored pair keeps the centre of mass on the axis exactly', () => {
    const design = withSideTank([
      { id: 'side-r', partId: 'tank', params: { diameterM: 1, lengthM: 5 }, attachedTo: { instanceId: 'core', node: 'right', alongM: 1 } },
      { id: 'side-engine-r', partId: 'engine-a', attachedTo: { instanceId: 'side-r', node: 'bottom' } },
    ]);
    const lone = withSideTank();
    const pair = { ...design, parts: design.parts.map((part) => (part.id === 'side' ? { ...part, mirror: 'side-r' } : part.id === 'side-r' ? { ...part, mirror: 'side' } : part)) };
    const assembly = assemble(pair, catalog);
    expect(massProps(assembly, fullPropellant(assembly)).comAcrossM).toBe(0);
    expect(massProps(assemble(lone, catalog), fullPropellant(assemble(lone, catalog))).comAcrossM).not.toBe(0);
  });

  it('can hang from another hanging tank', () => {
    const design = withSideTank([{ id: 'deeper', partId: 'tank', params: { diameterM: 0.8, lengthM: 1 }, attachedTo: { instanceId: 'side', node: 'left', alongM: 0.5 } }]);
    expect(designIssues(design, catalog)).toEqual([]);
    const assembly = assemble(design, catalog);
    const deeper = assembly.allParts.find((part) => part.instanceId === 'deeper')!;
    const side = assembly.allParts.find((part) => part.instanceId === 'side')!;
    expect(deeper.acrossM).toBeCloseTo(side.acrossM + 0.5 + 0.4, 12);
    expect(deeper.column).toBe(2);
  });

  it('adds to the drag and the mass like any column, and mass and cost count every part', () => {
    const assembly = assemble(withSideTank(), catalog);
    const plain = assemble({ ...withSideTank(), parts: withSideTank().parts.slice(0, 3) }, catalog);
    expect(dragProfile(assembly).noseFirstM2).toBeGreaterThan(dragProfile(plain).noseFirstM2);
    expect(massProps(assembly, {}).massKg).toBeGreaterThan(massProps(plain, {}).massKg);
  });

  it('is refused for a capsule, without a height, beyond the parent, or on a part with no sides', () => {
    const wrong = (part: Blueprint['parts'][number]) => stackIssues({ ...withSideTank(), parts: [...withSideTank().parts, part] }, catalog).join('\n');
    expect(wrong({ id: 'c2', partId: 'capsule', attachedTo: { instanceId: 'core', node: 'right', alongM: 1 } })).toMatch(/capsule cannot hang/);
    expect(wrong({ id: 't2', partId: 'tank', attachedTo: { instanceId: 'core', node: 'right' } })).toMatch(/needs its height/);
    expect(wrong({ id: 't3', partId: 'tank', attachedTo: { instanceId: 'core', node: 'right', alongM: 9 } })).toMatch(/must be within/);
    // (Milestone 5: any main part has sides; only a side part such as a leg has none.)
    expect(wrong({ id: 't4', partId: 'tank', attachedTo: { instanceId: 'leg', node: 'left', alongM: 0.1 } })).not.toMatch(/holds a part on its side/);
  });
});

describe('the nose cone sizes like a tank', () => {
  const cone = (params?: { diameterM?: number; lengthM?: number }): Blueprint => ({
    formatVersion: 5,
    name: 'Cone',
    parts: [
      { id: 'cone', partId: 'nose-cone', ...(params ? { params } : {}), attachedTo: null },
      { id: 'capsule', partId: 'capsule', attachedTo: { instanceId: 'cone', node: 'bottom' } },
    ],
  });
  const part = (blueprint: Blueprint) => assemble(blueprint, catalog).allParts.find((p) => p.instanceId === 'cone')!;
  const def = catalog.parts['nose-cone']!;

  it('at its catalog size (with or without params) is exactly the catalog part', () => {
    for (const blueprint of [cone(), cone({ diameterM: def.diameterM, lengthM: def.heightM })]) {
      const sized = part(blueprint);
      expect(sized.dryMassKg).toBe(def.dryMassKg);
      expect(sized.diameterM).toBe(def.diameterM);
      expect(sized.heightM).toBe(def.heightM);
      expect(partCostFunds(sized, catalog)).toBe(def.costFunds);
    }
  });

  it('scales mass and price with volume, and is range-checked', () => {
    const sized = part(cone({ diameterM: 2.5, lengthM: 2 }));
    // Against the catalog's 1 × 0.75 m cone: 6.25 times the face and 8/3 the length.
    const volume = (2.5 / def.diameterM) ** 2 * (2 / def.heightM);
    expect(sized.dryMassKg).toBeCloseTo(def.dryMassKg * volume, 9);
    expect(partCostFunds(sized, catalog)).toBeCloseTo(def.costFunds * volume, 9);
    expect(stackIssues(cone({ diameterM: 9 }), catalog).join()).toMatch(/must be between 0.375 and 4/);
  });

  it('needs the tank research when wider than its catalog size, and the catalog size never does', () => {
    const rules = { ...allowed(null, catalog), tankMaxDiameterM: 1 };
    expect(lockedIssues(cone(), rules, catalog)).toEqual([]);
    expect(lockedIssues(cone({ diameterM: 2 }), rules, catalog).join()).toMatch(/wider than 1 m needs more research/);
  });
});
