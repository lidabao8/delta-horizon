import { describe, expect, it } from 'vitest';
import { emptyWorkbench } from '../sim/save/workbench';
import { starterRocket, testCatalog } from '../sim/testing/catalog';
import { boosterRocket } from '../sim/testing/designs';
import { designIssues } from '../sim/vessel/blueprint';
import { columnParts } from '../sim/vessel/builder';
import { amend, record, redo, startHistory, undo } from '../sim/vessel/history';
import { detachSection } from '../sim/vessel/sections';
import { decideDrop, type DropInput } from './builderDrop';

const catalog = testCatalog();

function lifted(design = starterRocket(), id = 'decoupler-2', symmetric = true): Pick<DropInput, 'section' | 'rest' | 'workbench'> {
  const result = detachSection(design, catalog, id, symmetric);
  if (!result.ok || !result.rest) throw new Error('detach failed');
  return { section: result.section, rest: result.rest, workbench: emptyWorkbench(design) };
}

const base = (extra: Partial<DropInput> & Pick<DropInput, 'section' | 'rest' | 'workbench'>): DropInput => ({
  catalog, origin: 'placed', looseIndex: null, symmetric: true, moved: true, where: 'rocketArea', centre: { x: 5, y: 2 }, place: null, axisX: 1, rootName: 'Decoupler', ...extra,
});

describe('letting go of a carried section', () => {
  it('a press without movement only explains (a new part) or does nothing', () => {
    const l = lifted();
    expect(decideDrop(base({ ...l, origin: 'new', moved: false }))).toEqual({ kind: 'note', text: 'Drag the decoupler onto the rocket.' });
    expect(decideDrop(base({ ...l, moved: false }))).toEqual({ kind: 'nothing' });
  });

  it('near a place it joins the rocket and selects what it put there', () => {
    const l = lifted();
    const index = columnParts(l.rest, null).length;
    const result = decideDrop(base({ ...l, place: { kind: 'column', column: null, index } }));
    expect(result.kind).toBe('commit');
    if (result.kind !== 'commit') return;
    expect(result.workbench.design.parts).toHaveLength(starterRocket().parts.length);
    expect(result.select).toBe('decoupler-2');
    expect(result.workbench.loose).toEqual([]);
  });

  it('a refused place says why and changes nothing', () => {
    const l = lifted();
    const result = decideDrop(base({ ...l, place: { kind: 'side', parentId: 'lander-engine', node: 'left', alongM: 0.2 } }));
    // (Format 3, Milestone 5b: a main part may hang from the side of a tank, but an engine has no side to hang from.)
    expect(result.kind).toBe('note');
  });

  it('away from the rocket it stays loose where let go, and the rocket loses it', () => {
    const l = lifted();
    const result = decideDrop(base(l));
    expect(result.kind).toBe('commit');
    if (result.kind !== 'commit') return;
    expect(result.workbench.loose).toHaveLength(1);
    expect(result.workbench.loose[0]).toMatchObject({ xM: 5, yM: 2 });
    expect(result.workbench.design.parts.map((part) => part.id)).not.toContain('stage-2-tank');
    expect(designIssues(result.workbench.design, catalog)).toEqual([]);
  });

  it('a mirrored pair left loose goes either side of the rocket axis, not of the table', () => {
    const l = lifted(boosterRocket({}), 'rd-l');
    const result = decideDrop(base({ ...l, axisX: 3, centre: { x: 7, y: 1 } }));
    if (result.kind !== 'commit') throw new Error('expected a commit');
    expect(result.workbench.loose.map((piece) => piece.xM)).toEqual([7, -1]);
  });

  it('a part lifted from above the capsule leaves a rocket rooted at its top again', () => {
    const l = lifted(starterRocket(), 'parachute');
    const result = decideDrop(base(l));
    if (result.kind !== 'commit') throw new Error('expected a commit');
    expect(result.workbench.design.parts.find((part) => part.attachedTo === null)!.id).toBe('capsule');
    const higher = lifted(starterRocket(), 'lander-tank');
    const settledDesign = decideDrop(base({ ...higher, where: 'palette' }));
    expect(settledDesign.kind).toBe('commit');
  });

  it('dropped on the parts list a lifted section or loose piece is deleted, a new part is simply discarded', () => {
    const l = lifted();
    const deleted = decideDrop(base({ ...l, where: 'palette' }));
    expect(deleted.kind === 'commit' && deleted.workbench.design.parts.map((part) => part.id)).not.toContain('stage-1-tank');
    expect(decideDrop(base({ ...l, origin: 'new', where: 'palette' }))).toEqual({ kind: 'nothing' });
    const dropped = decideDrop(base(l));
    if (dropped.kind !== 'commit') throw new Error('expected a commit');
    const piece = decideDrop(base({ ...l, workbench: dropped.workbench, origin: 'loose', looseIndex: 0, where: 'palette', rest: dropped.workbench.design }));
    expect(piece.kind === 'commit' && piece.workbench.loose).toEqual([]);
  });

  it('let go over another panel it goes back as it was', () => {
    expect(decideDrop(base({ ...lifted(), where: 'elsewhere' }))).toEqual({ kind: 'nothing' });
  });

  it('every kind of drop is one undo step that undoes and redoes', () => {
    const l = lifted();
    const dropped = decideDrop(base(l));
    if (dropped.kind !== 'commit') throw new Error('expected a commit');
    const history = record(startHistory(l.workbench), dropped.workbench);
    expect(undo(history).present).toBe(l.workbench);
    expect(redo(undo(history)).present).toBe(dropped.workbench);
    // A tagged edit afterwards folds into one step on top of it.
    expect(amend(history, l.workbench).past).toHaveLength(1);
  });
});
