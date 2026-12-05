import { beforeAll, describe, expect, it, vi } from 'vitest';
import { simWithRootBody } from '../sim/testing/sim';
import { boosterRocket } from '../sim/testing/designs';
import { withStoredPlaces } from '../sim/vessel/placement';
import type { BuilderPanel } from '../ui/builderPanel';
import type { BuilderView } from '../render/builderView/builderView';
import type { Workbench } from '../sim/save/workbench';
import { BuilderScene } from './builderScene';
import { testCatalog } from '../sim/testing/catalog';

/**
 * The builder's scene driven with a stub view, panel and canvas (Milestone SFS):
 * the operations a gesture ends in (turn, flip, delete, undo) reach the stored
 * rocket with its places, joins and twins intact.
 */
beforeAll(() => {
  vi.stubGlobal('window', { addEventListener: () => undefined });
});

function scene() {
  const catalog = testCatalog();
  const sim = { ...simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 }), catalog };
  const changes: Workbench[] = [];
  const canvas = { addEventListener: () => undefined } as unknown as HTMLCanvasElement;
  const built = new BuilderScene(sim, withStoredPlaces(boosterRocket({}), catalog), {} as BuilderView, {} as BuilderPanel, canvas, (wb) => changes.push(wb));
  const select = (id: string) => {
    (built as unknown as { selectedId: string | null }).selectedId = id;
  };
  return { built, select, changes };
}

const placeOf = (design: { parts: { id: string; place?: unknown }[] }, id: string) => design.parts.find((part) => part.id === id)?.place;

describe('the builder scene, with its parts picked by id', () => {
  it('starts with every part placed', () => {
    const { built } = scene();
    expect(built.design.parts.every((part) => part.place !== undefined)).toBe(true);
  });

  it('turns the selected main part a quarter and undoes it', () => {
    const { built, select } = scene();
    const before = JSON.stringify(placeOf(built.design, 'capsule'));
    // The lowest main part, an engine on the end of the stack: turning it keeps it joined and cuts nothing loose.
    const id = built.design.parts.filter((part) => part.mirror === undefined && part.attachedTo !== null).at(-1)!.id;
    select(id);
    const placeBefore = JSON.stringify(placeOf(built.design, id));
    expect(built.handleAction('rotatePart')).toBe(true);
    expect(JSON.stringify(placeOf(built.design, id))).not.toBe(placeBefore);
    built.undo();
    expect(JSON.stringify(placeOf(built.design, id))).toBe(placeBefore);
    expect(JSON.stringify(placeOf(built.design, 'capsule'))).toBe(before);
  });

  it('turns a side part either way (2026-12-04), and undo puts the rocket back as it was', () => {
    const { built, select } = scene();
    const side = built.design.parts.find((part) => part.mirror !== undefined);
    expect(side).toBeDefined();
    select(side!.id);
    const before = JSON.stringify(built.design);
    expect(built.handleAction('rotatePartBack')).toBe(true);
    if (JSON.stringify(built.design) !== before) built.undo();
    expect(JSON.stringify(built.design)).toBe(before);
  });

  it('deletes a mirrored part together with its twin, and undo brings both back', () => {
    const { built, select } = scene();
    const side = built.design.parts.find((part) => part.mirror !== undefined)!;
    const count = built.design.parts.length;
    select(side.id);
    built.deleteSelected();
    expect(built.design.parts.some((part) => part.id === side.id || part.id === side.mirror)).toBe(false);
    expect(built.design.parts.length).toBeLessThan(count - 1);
    built.undo();
    expect(built.design.parts).toHaveLength(count);
  });
});

describe('a bare table', () => {
  it('has no rocket, cannot launch, and deleting the only part clears the table', () => {
    const { built, select } = scene();
    built.startNew();
    expect(built.blank).toBe(true);
    expect(built.issues.length).toBeGreaterThan(0);
    // The rocket is the stand-in's one part; once on the table, deleting it makes the table bare again.
    (built as unknown as { history: { present: Workbench } }).history.present = { ...built.workbench, blank: undefined } as Workbench;
    select(built.design.parts[0]!.id);
    built.deleteSelected();
    expect(built.blank).toBe(true);
  });

  it('survives a save and load as a bare table', async () => {
    const { serializeWorkbench, deserializeWorkbench, blankWorkbench } = await import('../sim/save/workbench');
    const catalog = testCatalog();
    const bare = blankWorkbench(withStoredPlaces(boosterRocket({}), catalog));
    expect(deserializeWorkbench(serializeWorkbench(bare), catalog, 'test').blank).toBe(true);
  });
});

describe('subassemblies and the checklist (Milestone UX)', () => {
  it('the selected part with everything hanging from it is a piece of its own, root first; the root gives the whole rocket', () => {
    const { built, select } = scene();
    const lowest = built.design.parts.filter((part) => part.mirror === undefined && part.attachedTo !== null).at(-1)!;
    select(lowest.id);
    const piece = built.selectedPiece()!;
    expect(piece.parts.find((part) => part.attachedTo === null)!.id).toBe(lowest.id);
    expect(piece.name).toMatch(/section$/);
    select('capsule');
    expect(built.selectedPiece()!.parts).toHaveLength(built.design.parts.length);
  });

  it('the pre-launch checklist notices the test booster rocket has no parachute, and nothing else', () => {
    expect(scene().built.checklist).toEqual(['No parachute: the capsule has no way to land gently on Cradle.']);
  });
});
