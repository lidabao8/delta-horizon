import { describe, expect, it } from 'vitest';
import { starterRocket, testCatalog } from '../testing/catalog';
import { deserializeDesign, serializeDesign } from '../save/design';
import { assemble } from './assemble';
import { resizeTank, setTaper } from './builder';

describe('resizable, tapering stack decouplers', () => {
  const catalog = testCatalog();
  const design = starterRocket();
  const decoupler = design.parts.find((part) => catalog.parts[part.partId]?.decoupler)!;
  const sizeOf = (blueprint: typeof design) => assemble(blueprint, catalog).allParts.find((p) => p.instanceId === decoupler.id)!;

  it('keeps the catalog figures at its catalog size and scales its mass with its volume away from it', () => {
    const def = catalog.parts[decoupler.partId]!;
    expect(sizeOf(design).dryMassKg).toBe(def.dryMassKg);
    const wide = sizeOf(resizeTank(design, catalog, decoupler.id, { diameterM: 2.5 }));
    expect(wide.diameterM).toBe(2.5);
    // 2.5 m against the catalog's 1 m at the same height: 6.25 times the volume.
    expect(wide.dryMassKg).toBeCloseTo(def.dryMassKg * (2.5 / def.diameterM) ** 2, 6);
  });

  it('tapers (clamped to 40–100%), back to a cylinder at 100%, and ignores parts that cannot taper', () => {
    const tapered = setTaper(design, catalog, decoupler.id, 0.5);
    expect(sizeOf(tapered).topFraction).toBe(0.5);
    expect(sizeOf(setTaper(design, catalog, decoupler.id, 0.1)).topFraction).toBe(0.4);
    expect(sizeOf(setTaper(tapered, catalog, decoupler.id, 1)).topFraction).toBeUndefined();
    const engine = design.parts.find((part) => catalog.parts[part.partId]?.engine)!;
    expect(setTaper(design, catalog, engine.id, 0.5)).toBe(design);
    expect(sizeOf(tapered).dryMassKg).toBe(sizeOf(design).dryMassKg);
  });

  it('survives saving and loading, and refuses a taper on a part that is not a stack decoupler', () => {
    const tapered = setTaper(resizeTank(design, catalog, decoupler.id, { diameterM: 2 }), catalog, decoupler.id, 0.75);
    const loaded = deserializeDesign(JSON.parse(JSON.stringify(serializeDesign(tapered))), catalog, 'test');
    expect(loaded.parts.find((p) => p.id === decoupler.id)!.params).toEqual({ diameterM: 2, lengthM: 0.25, topFraction: 0.75 });
    const engine = design.parts.find((part) => catalog.parts[part.partId]?.engine)!;
    const raw = JSON.parse(JSON.stringify(serializeDesign(design)));
    const bad = raw.blueprint.parts.find((p: { id: string }) => p.id === engine.id);
    bad.params = { ...(bad.params ?? {}), topFraction: 0.5 };
    expect(() => deserializeDesign(raw, catalog, 'test')).toThrow(/only stack decouplers can taper/);
  });
});
