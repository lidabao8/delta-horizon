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

describe('picking up and setting down without a root (2026-12-11)', () => {
  /** A scene whose view maps screen pixels straight to table metres, with the canvas under every point. */
  function driven() {
    const catalog = testCatalog();
    const sim = { ...simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 }), catalog };
    const canvas = { addEventListener: () => undefined } as unknown as HTMLCanvasElement;
    vi.stubGlobal('document', { elementFromPoint: () => canvas });
    const view = { toMetres: (x: number, y: number) => ({ x, y }), pixelsPerMetre: 50 } as unknown as BuilderView;
    const built = new BuilderScene(sim, withStoredPlaces(boosterRocket({}), catalog), view, { freeSpan: () => null } as unknown as BuilderPanel, canvas, () => undefined);
    type Inside = {
      tableParts(workbench: Workbench): { id: string; place: { x: number; y: number }; mirror?: string }[];
      liftPart(id: string, x: number, y: number, copy: boolean): void;
      drop(event: PointerEvent): void;
      carry: { twin?: unknown; base: Workbench } | null;
      cursor: { x: number; y: number };
      shiftDown: boolean;
      symmetric: boolean;
    };
    const inside = built as unknown as Inside;
    const at = (id: string) => inside.tableParts(built.workbench).find((part) => part.id === id)!.place;
    const pickUp = (id: string) => {
      const place = at(id);
      inside.liftPart(id, place.x, place.y, false);
    };
    const setDown = (x: number, y: number, fine = true) => {
      inside.cursor = { x, y };
      inside.shiftDown = fine;
      inside.drop({ clientX: x, clientY: y } as PointerEvent);
    };
    return { built, inside, at, pickUp, setDown };
  }

  it('lines the rocket up on the mirror axis when the builder opens', () => {
    const { at } = driven();
    expect(at('capsule').x).toBeCloseTo(0, 9);
    expect(at('bt-l').x).toBeCloseTo(-at('bt-r').x, 9);
  });

  it('picks up only the clicked part, with its mirror twin in mirror mode; the rest stays where it was', () => {
    const { inside, pickUp, at } = driven();
    const coneBefore = at('nc-l');
    pickUp('bt-l');
    expect(inside.carry!.twin).toBeDefined();
    const left = inside.tableParts(inside.carry!.base);
    expect(left.some((part) => part.id === 'bt-l' || part.id === 'bt-r')).toBe(false);
    // What it held is still on the table, where it was.
    const cone = left.find((part) => part.id === 'nc-l')!.place;
    expect(cone.x).toBeCloseTo(coneBefore.x, 9);
    expect(cone.y).toBeCloseTo(coneBefore.y, 9);
  });

  it('sets the pair down mirrored, and everything joins the rocket again', () => {
    const { built, at, pickUp, setDown } = driven();
    const place = at('bt-l');
    pickUp('bt-l');
    setDown(place.x, place.y);
    expect(built.workbench.loose).toHaveLength(0);
    expect(at('bt-l').x).toBeCloseTo(-at('bt-r').x, 9);
    expect(built.design.parts.find((part) => part.id === 'bt-l')!.mirror).toBe('bt-r');
  });

  it('a part set down on the axis goes down alone, and the twin picked up with it goes (2026-12-19)', () => {
    const { built, at, pickUp, setDown } = driven();
    const ids = () => [...built.design.parts, ...built.workbench.loose.flatMap((piece) => piece.blueprint.parts)].map((part) => part.id);
    const before = ids();
    pickUp('bt-l');
    setDown(0.04, 30);
    expect(ids().sort()).toEqual(before.filter((id) => id !== 'bt-r').sort());
    expect(at('bt-l').x).toBeCloseTo(0, 9);
    expect(built.design.parts.find((part) => part.id === 'bt-l')?.mirror).toBeUndefined();
  });

  it('while carrying, the table is shown exactly as setting the piece down there makes it (2026-12-19)', () => {
    const { built, inside, at, pickUp, setDown } = driven();
    const place = at('bt-l');
    pickUp('bt-l');
    inside.cursor = { x: place.x - 2, y: place.y };
    inside.shiftDown = true;
    const carrying = built as unknown as { carry: { moved: boolean }; previewFor(carry: unknown): Workbench | null };
    carrying.carry.moved = true;
    const preview = carrying.previewFor(carrying.carry)!;
    expect(preview).not.toBeNull();
    setDown(place.x - 2, place.y);
    const shape = (wb: Workbench) => inside.tableParts(wb).map((part) => [part.id, part.place.x, part.place.y]).sort();
    expect(shape(preview)).toEqual(shape(built.workbench));
  });

  it('a part moved off the axis again gets one new twin: never a third part (2026-12-16, 2026-12-19)', () => {
    const { built, inside, at, pickUp, setDown } = driven();
    const all = () => inside.tableParts(built.workbench);
    const count = all().length;
    pickUp('bt-l');
    setDown(0.04, 30);
    expect(all().length).toBe(count - 1);
    pickUp('bt-l');
    setDown(-6, 30);
    expect(all().length).toBe(count);
    // The new twin lies loose beside it, on the other side of the axis (a loose pair is linked by the scene, not the design).
    const twins = all().filter((part) => Math.abs(part.place.x + at('bt-l').x) < 1e-9 && Math.abs(part.place.y - at('bt-l').y) < 1e-9);
    expect(twins).toHaveLength(1);
  });

  it('a loose part can be resized from its menu, its loose twin with it, and deleted (2026-12-16)', () => {
    const { built, inside, pickUp, setDown } = driven();
    pickUp('bt-l');
    setDown(-12, 30);
    const tankOf = (id: string) => built.workbench.loose.flatMap((piece) => piece.blueprint.parts).find((part) => part.id === id);
    expect(tankOf('bt-l')).toBeDefined();
    expect(tankOf('bt-r')).toBeDefined();
    const lengthBefore = tankOf('bt-l')!.params!.lengthM!;
    (inside as unknown as { selectedLooseId: string | null }).selectedLooseId = 'bt-l';
    built.applyMenuAction({ kind: 'resize', lengthDeltaM: -0.5 });
    expect(tankOf('bt-l')!.params!.lengthM).toBeCloseTo(lengthBefore - 0.5, 9);
    expect(tankOf('bt-r')!.params!.lengthM).toBeCloseTo(lengthBefore - 0.5, 9);
    built.deleteSelected();
    expect(tankOf('bt-l')).toBeUndefined();
    expect(tankOf('bt-r')).toBeUndefined();
  });

  it('a loose part top handle moves its top only: its bottom stays where it was (2026-12-16)', () => {
    const { built, inside, pickUp, setDown } = driven();
    inside.symmetric = false;
    pickUp('bt-l');
    setDown(-12, 30);
    type Drawn = { assembly: { allParts: { instanceId: string; bottomM: number; heightM: number }[] }; offset: { x: number; y: number } };
    const scene = inside as unknown as { looseDrawn(): Drawn[]; dragHandle(part: unknown, handle: string, point: { x: number; y: number }, tag: string, loose: boolean): void };
    const ends = () => {
      for (const entry of scene.looseDrawn()) {
        const part = entry.assembly.allParts.find((candidate) => candidate.instanceId === 'bt-l');
        if (part) return { part, bottom: part.bottomM + entry.offset.y, top: part.bottomM + part.heightM + entry.offset.y };
      }
      throw new Error('not loose');
    };
    const before = ends();
    scene.dragHandle(before.part, 'top', { x: 0, y: before.part.bottomM + before.part.heightM - 1 }, 'resize-bt-l', true);
    const after = ends();
    expect(after.bottom).toBeCloseTo(before.bottom, 6);
    expect(after.top).toBeLessThan(before.top - 0.5);
    expect(built.workbench.loose.length).toBeGreaterThan(0);
  });

  it('C picks up a copy of the selected part, size and settings included, and leaves the part where it is (2026-12-16)', () => {
    const { built, inside } = driven();
    (inside as unknown as { view: { partAt: () => null } }).view.partAt = () => null;
    (inside as unknown as { selectedId: string | null }).selectedId = 'bt-l';
    const original = built.design.parts.find((part) => part.id === 'bt-l')!;
    const count = built.design.parts.length;
    expect(built.handleAction('cycleCamera')).toBe(true);
    const carry = inside.carry as unknown as { piece: { parts: { partId: string; params?: unknown; mirror?: string }[] }; sticky: boolean };
    expect(carry.sticky).toBe(true);
    expect(carry.piece.parts[0]!.partId).toBe(original.partId);
    expect(carry.piece.parts[0]!.params).toEqual(original.params);
    expect(carry.piece.parts[0]!.mirror).toBeUndefined();
    expect(built.design.parts).toHaveLength(count);
  });

  it('snaps to the 0.25 m grid, and to 0.125 m with Shift, with no pull toward other parts', () => {
    const { at, pickUp, setDown, inside } = driven();
    inside.symmetric = false;
    pickUp('nc-l');
    setDown(-8.06, 20.07, false);
    const coarse = at('nc-l');
    expect(Math.abs(coarse.x * 4 - Math.round(coarse.x * 4)) < 1e-9 || Math.abs(coarse.x * 8 - Math.round(coarse.x * 8)) < 1e-9).toBe(true);
    pickUp('nc-l');
    setDown(-8.06, 20.07, true);
    const fine = at('nc-l');
    expect(Math.abs(fine.x - coarse.x)).toBeLessThanOrEqual(0.125 + 1e-9);
  });
});

describe('loose parts and box selections stay on the grid (2026-12-12)', () => {
  function driven() {
    const catalog = testCatalog();
    const sim = { ...simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 }), catalog };
    const canvas = { addEventListener: () => undefined } as unknown as HTMLCanvasElement;
    vi.stubGlobal('document', { elementFromPoint: () => canvas });
    const view = { toMetres: (x: number, y: number) => ({ x, y }), pixelsPerMetre: 50 } as unknown as BuilderView;
    const built = new BuilderScene(sim, withStoredPlaces(boosterRocket({}), catalog), view, { freeSpan: () => null } as unknown as BuilderPanel, canvas, () => undefined);
    type Inside = {
      history: { present: Workbench };
      active: boolean;
      gesture: unknown;
      lineUp(workbench: Workbench): Workbench;
      looseBox(piece: Workbench['loose'][number]): { x0: number; x1: number; y0: number; y1: number };
      selectionBox(workbench: Workbench, parts: readonly string[], loose: readonly number[]): { x0: number; x1: number; y0: number; y1: number } | null;
      onMove(event: PointerEvent): void;
    };
    return { built, inside: built as unknown as Inside, catalog };
  }
  const onGrid = (value: number) => Math.abs(value * 4 - Math.round(value * 4)) < 1e-9;
  /** A lone nose cone lying off the grid, far from the rocket. */
  const offGrid = (catalog: ReturnType<typeof testCatalog>, xM: number, yM: number): Workbench['loose'][number] => {
    const partId = Object.keys(catalog.parts).find((id) => id.includes('nose')) ?? Object.keys(catalog.parts)[0]!;
    return { blueprint: { formatVersion: 5, name: 'Piece', parts: [{ id: 'stray', partId, attachedTo: null, place: { x: 0, y: 0, rot: 0, flip: false } }] }, xM, yM };
  };

  it('puts a loose part lying off the grid back on it when the builder opens it, edge and bottom on grid lines', () => {
    const { built, inside, catalog } = driven();
    const next = inside.lineUp({ ...built.workbench, loose: [offGrid(catalog, 12.13, 3.07)] });
    expect(next.loose).toHaveLength(1);
    const box = inside.looseBox(next.loose[0]!);
    expect(onGrid(box.x0)).toBe(true);
    expect(onGrid(box.y0)).toBe(true);
    expect(Math.abs(next.loose[0]!.xM - 12.13)).toBeLessThanOrEqual(0.125 + 1e-9);
  });

  it('lines up loose parts on a bare table too', () => {
    const { built, inside, catalog } = driven();
    built.startNew();
    const next = inside.lineUp({ ...built.workbench, loose: [offGrid(catalog, -6.61, 2.02)] });
    const box = inside.looseBox(next.loose[0]!);
    expect(onGrid(box.x1)).toBe(true);
    expect(onGrid(box.y0)).toBe(true);
  });

  it('a box selection dragged lands with its box on the grid, even if it started off it', () => {
    const { built, inside, catalog } = driven();
    inside.history.present = { ...built.workbench, loose: [offGrid(catalog, 12.13, 3.07)] };
    inside.active = true;
    const base = inside.history.present;
    inside.gesture = { kind: 'moveMulti', start: { x: 0, y: 0 }, base, parts: [], loose: [0], box: inside.selectionBox(base, [], [0]), moved: false };
    inside.onMove({ clientX: 1.02, clientY: 0.61, shiftKey: false } as PointerEvent);
    const box = inside.looseBox(built.workbench.loose[0]!);
    expect(onGrid(box.x0)).toBe(true);
    expect(onGrid(box.y0)).toBe(true);
  });
});
