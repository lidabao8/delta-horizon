import { describe, expect, it } from 'vitest';
import { testCatalog } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { assemble } from './assemble';
import { massProps } from './massProps';
import { withStoredPlaces } from './placement';
import { designCost } from '../career/costs';
import { stackIssues } from './blueprint';
import { splitAtDecouplers } from './staging';
import type { Blueprint } from '../data/blueprintSchema';
import { deletePart, joinsOf, lift, mergePiece, newPiece, overlapsOf, retree, rootOf } from './freeBuilder';

/** Milestone 8b: overlay parts count for mass and cost and for nothing of the shape. */
const catalog = testCatalog();
const base = withStoredPlaces(boosterRocket({}), catalog);
const host = base.parts.find((part) => catalog.parts[part.partId]?.tank)!;

const withInstrument = (partId = 'thermometer'): Blueprint => {
  const place = host.place!;
  return { ...base, parts: [...base.parts, { id: 'inst-1', partId, attachedTo: { instanceId: host.id, node: 'overlay' }, place: { x: place.x, y: place.y, rot: 0, flip: false } }] };
};

describe('overlay parts', () => {
  it('a design without them has no overlay list at all', () => {
    expect(assemble(base, catalog).overlays).toBeUndefined();
  });

  it('adds mass and cost, and changes nothing of the shape', () => {
    const plain = assemble(base, catalog);
    const fitted = assemble(withInstrument(), catalog);
    expect(fitted.overlays).toHaveLength(1);
    expect(fitted.allParts.map((part) => part.instanceId)).toEqual(plain.allParts.map((part) => part.instanceId));
    expect(fitted.columns.length).toBe(plain.columns.length);
    expect(fitted.heightM).toBe(plain.heightM);
    expect(fitted.maxDiameterM).toBe(plain.maxDiameterM);
    const [a, b] = [massProps(plain, {}), massProps(fitted, {})];
    expect(b.massKg).toBeCloseTo(a.massKg + catalog.parts['thermometer']!.dryMassKg, 9);
    expect(designCost(withInstrument(), catalog).partsFunds).toBeCloseTo(designCost(base, catalog).partsFunds + catalog.parts['thermometer']!.costFunds, 9);
  });

  it('is a valid design, and lies inside its host', () => {
    expect(stackIssues(withInstrument(), catalog)).toEqual([]);
    const fitted = assemble(withInstrument(), catalog);
    const hostPart = fitted.allParts.find((part) => part.instanceId === host.id)!;
    const overlay = fitted.overlays![0]!;
    expect(overlay.centreM).toBeCloseTo(hostPart.centreM, 9);
    expect(overlay.acrossM).toBeCloseTo(hostPart.acrossM, 9);
  });

  it('goes with its host when a stage is cut away', () => {
    const decoupler = base.parts.find((part) => catalog.parts[part.partId]?.decoupler);
    if (!decoupler) return;
    const split = splitAtDecouplers(withInstrument(), [decoupler.id]);
    const where = [split.kept, ...split.pieces.map((piece) => piece.blueprint)].filter((bp) => bp.parts.some((part) => part.id === 'inst-1'));
    expect(where).toHaveLength(1);
    expect(where[0]!.parts.some((part) => part.id === host.id)).toBe(true);
  });

  it('the builder drops one inside a part, and it joins nothing and overlaps nothing', () => {
    const place = host.place!;
    const merged = mergePiece(base, newPiece(catalog, 'thermometer', undefined), catalog, place.x, place.y);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    const overlay = merged.rocket.parts.find((part) => part.partId === 'thermometer')!;
    expect(overlay.attachedTo).toEqual({ instanceId: host.id, node: 'overlay' });
    expect(overlapsOf(merged.rocket, catalog)).toEqual([]);
    expect(joinsOf(merged.rocket, catalog)).toEqual(joinsOf(base, catalog));
    // Let go where there is no part: refused.
    expect(mergePiece(base, newPiece(catalog, 'thermometer', undefined), catalog, 50, 50).ok).toBe(false);
  });

  it('survives a retree, goes with its host when lifted, and is deleted with it', () => {
    const fitted = withInstrument();
    const again = retree(fitted, catalog, rootOf(fitted).id);
    expect(again.loose).toEqual([]);
    expect(again.rocket.parts.map((part) => part.id).sort()).toEqual(fitted.parts.map((part) => part.id).sort());
    const lifted = lift(fitted, catalog, host.id);
    if (lifted) expect(lifted.piece.parts.some((part) => part.id === 'inst-1')).toBe(true);
    const deleted = deletePart(fitted, catalog, host.id);
    if (deleted) {
      const all = [deleted.rocket, ...deleted.loose.map((entry) => entry.blueprint)].flatMap((bp) => bp.parts.map((part) => part.id));
      expect(all).not.toContain('inst-1');
    }
  });
});
