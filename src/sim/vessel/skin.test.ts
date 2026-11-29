import { describe, expect, it } from 'vitest';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { deserializeDesign, serializeDesign } from '../save/design';
import { assemble } from './assemble';
import { massProps } from './massProps';
import { setSkin } from './builder';

describe('tank colour schemes (Milestone LF)', () => {
  const catalog = testCatalog();

  it('paints a tank and its mirror twin, back to plain with null, and ignores parts that are not tanks', () => {
    const design = boosterRocket({});
    const twinned = design.parts.find((part) => part.mirror && catalog.parts[part.partId]?.tank)!;
    const painted = setSkin(design, catalog, twinned.id, 'orange');
    for (const id of [twinned.id, twinned.mirror!]) expect(painted.parts.find((p) => p.id === id)!.params?.skin).toBe('orange');
    const plain = setSkin(painted, catalog, twinned.id, null);
    expect(plain.parts.find((p) => p.id === twinned.id)!.params?.skin).toBeUndefined();
    const engine = design.parts.find((part) => catalog.parts[part.partId]?.engine)!;
    expect(setSkin(design, catalog, engine.id, 'orange')).toBe(design);
  });

  it('survives saving and loading a design, and changes nothing the sim reads', () => {
    const design = starterRocket();
    const tank = design.parts.find((part) => catalog.parts[part.partId]?.tank)!;
    const painted = setSkin(design, catalog, tank.id, 'roll-pattern');
    const loaded = deserializeDesign(JSON.parse(JSON.stringify(serializeDesign(painted))), catalog, 'test');
    expect(loaded.parts.find((p) => p.id === tank.id)!.params?.skin).toBe('roll-pattern');
    const before = assemble(design, catalog);
    const after = assemble(painted, catalog);
    expect(after.allParts.find((p) => p.instanceId === tank.id)!.skin).toBe('roll-pattern');
    expect(massProps(after, {})).toEqual(massProps(before, {}));
  });

  it('refuses a colour scheme on a part that is not a tank', () => {
    const design = starterRocket();
    const engine = design.parts.find((part) => catalog.parts[part.partId]?.engine)!;
    const raw = JSON.parse(JSON.stringify(serializeDesign(design)));
    const bad = raw.blueprint.parts.find((p: { id: string }) => p.id === engine.id);
    bad.params = { ...(bad.params ?? {}), skin: 'orange' };
    expect(() => deserializeDesign(raw, catalog, 'test')).toThrow(/only tanks have a color scheme/);
  });
});
