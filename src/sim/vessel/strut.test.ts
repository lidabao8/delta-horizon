import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { radialJointLoads, strutEnds } from '../flight/structure';
import { testCatalog } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { assemble, massParts } from './assemble';
import { placeStrut, rectsOf, resizePlaced } from './freeBuilder';
import { withStoredPlaces } from './placement';

const catalog = testCatalog();

/** Struts placed end to end (2026-11-30): surface-mounted, with the span from one end to the other in their params. */
describe('struts placed by their two ends', () => {
  const rocket = withStoredPlaces(boosterRocket({}), catalog);
  const assembly = assemble(rocket, catalog);
  const decoupler = assembly.sideParts.find((part) => part.def.radialDecoupler)!;
  const booster = assembly.allParts.find((part) => part.parentId === decoupler.instanceId)!;
  const rects = rectsOf(rocket, catalog);
  const core = rects.get(decoupler.parentId!)!;
  const side = rects.get(booster.instanceId)!;
  // From the middle of the core to the middle of the booster, at the height both share.
  const y = (Math.max(core.y0, side.y0) + Math.min(core.y1, side.y1)) / 2;
  const a = { x: (core.x0 + core.x1) / 2, y };
  const b = { x: (side.x0 + side.x1) / 2, y: y + 0.5 };

  it('sits on the rocket as a surface-mounted part with its span, and its ends are where they were clicked', () => {
    const result = placeStrut(rocket, catalog, a, b);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const strut = result.rocket.parts.find((part) => part.id === result.ids[0])!;
    expect(strut.attachedTo?.node).toBe('overlay');
    expect(strut.params).toEqual({ strutDx: b.x - a.x, strutDy: b.y - a.y });
    const placed = assemble(result.rocket, catalog);
    const part = placed.overlays!.find((candidate) => candidate.instanceId === strut.id)!;
    expect(part.strutSpan).toEqual({ x: b.x - a.x, y: b.y - a.y });
    expect(part.heightM).toBeCloseTo(Math.hypot(b.x - a.x, 0.5), 9);
    // Its ends in vessel axes are the clicked points (place x is −across, measured from the root).
    const [end0, end1] = strutEnds(part);
    expect(end0.along - end1.along).toBeCloseTo(-0.5, 9);
    expect(end0.across - end1.across).toBeCloseTo(b.x - a.x, 9);
    // It has mass, like any part.
    expect(massParts(placed).some((candidate) => candidate.instanceId === strut.id)).toBe(true);
  });

  it('strengthens the booster joint when it runs from the core to the booster, and not when both ends are on the core', () => {
    const thrusts = assembly.allParts.filter((part) => part.def.engine).map((part) => ({ partId: part.instanceId, thrustN: 400_000 }));
    const tuning = catalog.tuning.structure!;
    const without = radialJointLoads(assembly, {}, thrusts, 5, tuning);
    const across = placeStrut(rocket, catalog, a, b);
    const inside = placeStrut(rocket, catalog, a, { x: a.x + 0.25, y: a.y + 0.5 });
    if (!across.ok || !inside.ok) throw new Error('not placed');
    const held = radialJointLoads(assemble(across.rocket, catalog), {}, thrusts, 5, tuning);
    const stronger = held.filter((load, i) => load.limitN > without[i]!.limitN);
    expect(stronger).toHaveLength(1);
    expect(stronger[0]!.limitN).toBe(tuning.radialJointN! + catalog.parts['strut']!.strut!.strengthN);
    expect(radialJointLoads(assemble(inside.rocket, catalog), {}, thrusts, 5, tuning).map((load) => load.limitN)).toEqual(without.map((load) => load.limitN));
  });

  it('may hang in empty space: it then hangs from the nearest part', () => {
    const far = { x: core.x1 + 6, y: core.y1 + 3 };
    const result = placeStrut(rocket, catalog, far, { x: far.x + 1, y: far.y + 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const strut = result.rocket.parts.find((part) => part.id === result.ids[0])!;
    expect(strut.attachedTo?.instanceId).toBeDefined();
    expect(() => assemble(result.rocket, catalog)).not.toThrow();
  });

  it('an older strut hung from a side node stays a part of its column, through an unrelated resize', () => {
    const old: Blueprint = withStoredPlaces(
      {
        formatVersion: 5,
        name: 'Old strut',
        parts: [
          { id: 'capsule', partId: 'capsule', attachedTo: null },
          { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 3 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
          { id: 'strut', partId: 'strut', attachedTo: { instanceId: 'tank', node: 'right', alongM: 1.5 } },
        ],
      },
      catalog,
    );
    const before = assemble(old, catalog);
    expect(before.allParts.some((part) => part.instanceId === 'strut')).toBe(true);
    expect(before.overlays ?? []).toEqual([]);
    const resized = resizePlaced(old, catalog, 'tank', { lengthM: 3.5 });
    expect(resized.ok).toBe(true);
    if (!resized.ok) return;
    const strut = resized.rocket.parts.find((part) => part.id === 'strut')!;
    expect(strut.attachedTo).toEqual(expect.objectContaining({ instanceId: 'tank', node: 'right' }));
  });
});
