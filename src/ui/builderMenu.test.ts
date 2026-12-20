import { describe, expect, it } from 'vitest';
import { builderMenuModel, type BuilderMenuFacts } from './builderMenu';

const base: BuilderMenuFacts = { name: 'Part', isEngine: false, thrustLimit: 1, isRadialDecoupler: false, crossfeed: false, isTank: false, stageNumber: null, stageCount: 3, canDelete: true, mirrored: false, minThrustLimit: 0 };
const labels = (facts: Partial<BuilderMenuFacts>) => builderMenuModel({ ...base, ...facts }).items.map((item) => item.label);

describe('the builder part menu', () => {
  it('offers only saving as a subassembly (Milestone UX) and delete for a plain part', () => {
    expect(labels({})).toEqual(['Save as subassembly', 'Delete']);
    expect(builderMenuModel({ ...base, canDelete: false }).items.at(-1)!.disabled).toBe(true);
  });
  it('offers thrust limits for engines, marking the current one and the ones research forbids', () => {
    const model = builderMenuModel({ ...base, isEngine: true, thrustLimit: 0.5, minThrustLimit: 0.6 });
    expect(model.items.slice(0, 4).map((item) => [item.label, item.active ?? false, item.disabled ?? false])).toEqual([
      ['Thrust limit 100%', false, false], ['Thrust limit 75%', false, false], ['Thrust limit 50%', true, true], ['Thrust limit 25%', false, true],
    ]);
  });
  it('offers crossfeed for radial decouplers, sizes for tanks and staging for stageable parts', () => {
    expect(labels({ isRadialDecoupler: true, crossfeed: true })[0]).toBe('Crossfeed: on (turn off)');
    expect(labels({ isTank: true })).toContain('Wider (+0.25 m)');
    const staged = builderMenuModel({ ...base, stageNumber: 1 }).items;
    expect(staged[0]).toMatchObject({ action: { kind: 'stage', stage: -1 }, disabled: true });
    expect(staged[1]!.action).toEqual({ kind: 'stage', stage: 1 });
  });
  it('says when a twin goes too', () => {
    expect(labels({ mirrored: true })).toEqual(['Save as subassembly', 'Remove symmetry', 'Delete (and its twin)']);
  });
  it('offers a front or behind choice for beams and panels (2026-12-20)', () => {
    expect(labels({ layer: { front: false } })[0]).toBe('Layer: behind other parts (click for in front)');
    expect(builderMenuModel({ ...base, layer: { front: true } }).items[0]).toMatchObject({ label: 'Layer: in front of other parts (click for behind)', action: { kind: 'layer', front: false } });
  });
});
