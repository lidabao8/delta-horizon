import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { assemble } from './assemble';
import { designIssues } from './blueprint';
import { addPart, addSidePart, columnParts, setStage } from './builder';
import { attachSection, detachSection } from './sections';

const catalog = testCatalog();

/** Positions come from places relative to the root, so a different root gives the same spot to the last digit or two. */
const rounded = (value: number): number => Math.round(value * 1e9) / 1e9 + 0;

/** A blueprint with its parts in id order, so two versions of one design compare equal. */
const canon = (blueprint: Blueprint) => ({
  parts: [...blueprint.parts]
    .map(({ attachedTo: _link, place: _place, ...part }) => part)
    .sort((a, b) => a.id.localeCompare(b.id)),
  // Where everything is: the root may be a different part (the top of the core) without anything having moved.
  placed: assemble(blueprint, catalog)
    .allParts.map((part) => [part.instanceId, rounded(part.bottomM), rounded(part.acrossM), part.diameterM, part.heightM])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
});

function detached(blueprint: Blueprint, id: string, symmetric = true) {
  const result = detachSection(blueprint, catalog, id, symmetric);
  if (!result.ok || result.rest === null) throw new Error(`detach failed for ${id}`);
  return { rest: result.rest, section: result.section };
}

describe('detaching and attaching sections', () => {
  it('a part in the core column goes with everything below it, and goes back where it was', () => {
    const design = starterRocket();
    const { rest, section } = detached(design, 'decoupler-2');
    expect(section.parts.map((part) => part.id).sort()).toEqual(['decoupler-1', 'decoupler-2', 'stage-1-engine', 'stage-1-tank', 'stage-2-engine', 'stage-2-tank'].sort());
    expect(rest.parts.map((part) => part.id)).not.toContain('stage-2-tank');
    expect(designIssues(rest, catalog)).toEqual([]);
    const index = columnParts(design, null).findIndex((part) => part.id === 'decoupler-2');
    const back = attachSection(rest, catalog, section, { kind: 'column', column: null, index });
    expect(back.ok && canon(back.blueprint)).toEqual(canon(design));
  });

  it('a part in the middle of a column can be put into another gap, with what is below it', () => {
    const design = starterRocket();
    const { rest, section } = detached(design, 'stage-2-tank');
    const column = columnParts(rest, null).map((part) => part.id);
    const placed = attachSection(rest, catalog, section, { kind: 'column', column: null, index: 1 });
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const order = columnParts(placed.blueprint, null).map((part) => part.id);
    expect(order.slice(0, 2)).toEqual([column[0], 'stage-2-tank']);
    expect(order).toHaveLength(column.length + 5);
    expect(designIssues(placed.blueprint, catalog)).toEqual([]);
  });

  it('keeps params, stage numbers and the rocket the same size', () => {
    const staged = setStage(starterRocket(), catalog, 'stage-1-engine', 0);
    const { rest, section } = detached(staged, 'decoupler-1');
    expect(section.parts.find((part) => part.id === 'stage-1-tank')!.params).toEqual(staged.parts.find((part) => part.id === 'stage-1-tank')!.params);
    const back = attachSection(rest, catalog, section, { kind: 'column', column: null, index: columnParts(rest, null).length });
    expect(back.ok && canon(back.blueprint)).toEqual(canon(staged));
  });

  it('picking up the root takes the whole rocket and leaves no rest', () => {
    const result = detachSection(starterRocket(), catalog, 'capsule');
    expect(result.ok && result.rest).toBeNull();
    expect(result.ok && result.section.parts).toHaveLength(starterRocket().parts.length);
  });

  it('"beyond" is away from the capsule: a parachute is a section of its own even when it is the top of the column', () => {
    const edited = addPart(starterRocket(), catalog, 'tank', 9).blueprint;
    expect(edited.parts.find((part) => part.attachedTo === null)!.id).toBe('parachute');
    const { rest, section } = detached(edited, 'parachute');
    expect(section.parts.map((part) => part.id)).toEqual(['parachute']);
    expect(rest.parts.find((part) => part.attachedTo === null)!.id).toBe('capsule');
    expect(designIssues(rest, catalog)).toEqual([]);
    const back = attachSection(rest, catalog, section, { kind: 'column', column: null, index: 0 });
    expect(back.ok && canon(back.blueprint)).toEqual(canon(edited));
    // Picking up the capsule takes the whole rocket, wherever the root is stored.
    const whole = detachSection(edited, catalog, 'capsule');
    expect(whole.ok && whole.rest).toBeNull();
    expect(whole.ok && whole.section.parts).toHaveLength(edited.parts.length);
  });

  it('a booster with its decoupler leaves with its twin and goes back on the same two places', () => {
    const design = boosterRocket({});
    const { rest, section } = detached(design, 'rd-l');
    expect(section.roots).toEqual(['rd-l', 'rd-r']);
    expect(rest.parts.map((part) => part.id)).toEqual(['capsule', 'core', 'engine']);
    const back = attachSection(rest, catalog, section, { kind: 'side', parentId: 'core', node: 'left', alongM: 2 });
    expect(back.ok && canon(back.blueprint)).toEqual(canon(design));
  });

  it('with mirror off only the one booster comes, and one goes back on', () => {
    const design = boosterRocket({});
    const { rest, section } = detached(design, 'rd-l', false);
    expect(section.roots).toEqual(['rd-l']);
    expect(rest.parts.find((part) => part.id === 'rd-r')!.mirror).toBeUndefined();
    const back = attachSection(rest, catalog, section, { kind: 'side', parentId: 'core', node: 'left', alongM: 2 }, false);
    expect(back.ok).toBe(true);
    expect(back.ok && back.blueprint.parts).toHaveLength(design.parts.length);
  });

  it('a single booster put on with mirror on gets a twin', () => {
    const one = boosterRocket({ sides: ['left'] });
    const { rest, section } = detached(one, 'rd-l');
    const placed = attachSection(rest, catalog, section, { kind: 'side', parentId: 'core', node: 'left', alongM: 2 }, true);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(placed.blueprint.parts).toHaveLength(boosterRocket({}).parts.length);
    expect(placed.blueprint.parts.filter((part) => part.partId === 'radial-decoupler').map((part) => part.attachedTo?.node).sort()).toEqual(['left', 'right']);
    expect(designIssues(placed.blueprint, catalog)).toEqual([]);
  });

  it('a section can go into an empty side column on a decoupler', () => {
    const design = boosterRocket({});
    const { rest, section } = detached(design, 'bt-l');
    // The booster's tank (with its engine and nose cone) is lifted off its decoupler; its twin comes too.
    expect(section.roots).toEqual(['bt-l', 'bt-r']);
    const back = attachSection(rest, catalog, section, { kind: 'column', column: 'rd-l', index: 0 });
    expect(back.ok && canon(back.blueprint)).toEqual(canon(design));
  });

  it('a leg lifted from a tank goes on the other side of the same tank', () => {
    const withLegs = addSidePart(starterRocket(), catalog, 'landing-leg', 'lander-tank', 'left', 0.6, false).blueprint;
    const { rest, section } = detached(withLegs, 'landing-leg-1', false);
    const moved = attachSection(rest, catalog, section, { kind: 'side', parentId: 'stage-2-tank', node: 'right', alongM: 1 }, false);
    expect(moved.ok).toBe(true);
    expect(moved.ok && moved.blueprint.parts.find((part) => part.partId === 'landing-leg')!.attachedTo).toEqual({ instanceId: 'stage-2-tank', node: 'right', alongM: 1 });
  });

  it('refuses a place of the wrong kind, with a reason', () => {
    const withLegs = addSidePart(starterRocket(), catalog, 'landing-leg', 'lander-tank', 'left', 0.6, false).blueprint;
    const leg = detached(withLegs, 'landing-leg-1', false);
    const column = attachSection(leg.rest, catalog, leg.section, { kind: 'column', column: null, index: 1 });
    expect(column).toEqual({ ok: false, reason: 'The landing leg goes on the side of a tank or the capsule.' });
    const tank = detached(starterRocket(), 'stage-2-tank');
    // Format 3 (Milestone 5b): a main part may hang from the side of a tank, so it is placed (its engine and what hangs below fit beside the rocket).
    const side = attachSection(tank.rest, catalog, tank.section, { kind: 'side', parentId: 'lander-tank', node: 'left', alongM: 0.5 });
    expect(side.ok).toBe(true);
    // (Milestone 5: any main part has sides, so an engine's is no longer refused for that; a leg's would be.)
    const nowhere = attachSection(tank.rest, catalog, tank.section, { kind: 'side', parentId: 'no-such-part', node: 'left', alongM: 0.2 });
    expect(nowhere.ok).toBe(false);
  });

  it('refuses a side part where it would overlap another', () => {
    const withLegs = addSidePart(starterRocket(), catalog, 'landing-leg', 'lander-tank', 'left', 0.6, false).blueprint;
    const two = addSidePart(withLegs, catalog, 'landing-leg', 'lander-tank', 'left', 1.2, false).blueprint;
    const lifted = detached(two, 'landing-leg-2', false);
    const there = attachSection(lifted.rest, catalog, lifted.section, { kind: 'side', parentId: 'lander-tank', node: 'left', alongM: 0.6 }, false);
    expect(there).toEqual({ ok: false, reason: 'There is no room there: parts would overlap.' });
  });

  it('refuses a mirrored pair on a place with no twin', () => {
    const { rest, section } = detached(boosterRocket({}), 'rd-l');
    const alone = attachSection(rest, catalog, section, { kind: 'side', parentId: 'core', node: 'left', alongM: 2 }, false);
    expect(alone.ok).toBe(false);
    const inColumn = attachSection(rest, catalog, section, { kind: 'column', column: null, index: 1 });
    expect(inColumn.ok).toBe(false);
  });

  it('does not change what it is given', () => {
    const design = boosterRocket({});
    const snapshot = JSON.stringify(design);
    const { rest, section } = detached(design, 'rd-l');
    attachSection(rest, catalog, section, { kind: 'side', parentId: 'core', node: 'right', alongM: 1 });
    expect(JSON.stringify(design)).toBe(snapshot);
  });
});
