import { describe, expect, it } from 'vitest';
import { testCatalog } from '../sim/testing/catalog';
import { boosterRocket } from '../sim/testing/designs';
import { withStoredPlaces } from '../sim/vessel/placement';
import { regroup, tablePartsOf, type TablePart } from './builderRegroup';

/** No root in the builder (2026-12-11): the rocket is worked out from where the parts lie. */
describe('regrouping the table', () => {
  const catalog = testCatalog();
  const rocket = withStoredPlaces(boosterRocket({}), catalog);
  const parts = tablePartsOf([{ blueprint: rocket, at: { x: 0, y: 5 } }]);
  const moved = (list: readonly TablePart[], id: string, dx: number): TablePart[] =>
    list.map((part) => (part.id === id ? { ...part, place: { ...part.place, x: part.place.x + dx } } : part));

  it('keeps a rocket whose parts all touch as one rocket, based where it was, in its order, with its twins', () => {
    const result = regroup(parts, catalog, rocket.name, 'capsule', rocket.parts.map((part) => part.id));
    expect(result.loose).toHaveLength(0);
    expect(result.rocket!.parts.map((part) => part.id)).toEqual(rocket.parts.map((part) => part.id));
    expect(result.rocket!.parts.find((part) => part.attachedTo === null)!.id).toBe('capsule');
    expect(result.rocket!.parts.find((part) => part.id === 'bt-l')!.mirror).toBe('bt-r');
    expect(result.rootAt.y).toBeCloseTo(5 + rocket.parts.find((part) => part.id === 'capsule')!.place!.y, 9);
  });

  it('a part moved away lies loose by itself; the parts it held lie loose too, each on its own', () => {
    const result = regroup(moved(parts, 'rd-l', -10), catalog, rocket.name, 'capsule');
    const looseIds = result.loose.map((piece) => piece.blueprint.parts[0]!.id).sort();
    expect(looseIds).toEqual(['be-l', 'bt-l', 'nc-l', 'rd-l']);
    expect(result.loose.every((piece) => piece.blueprint.parts.length === 1)).toBe(true);
  });

  it('a part put back where it touches joins the rocket again, whichever part it is', () => {
    const away = moved(parts, 'rd-l', -10);
    const back = moved(away, 'rd-l', 10);
    expect(regroup(back, catalog, rocket.name, 'capsule').loose).toHaveLength(0);
  });

  it('when the part the rocket was based on is gone, the biggest group is the rocket, based on its command part if it has one', () => {
    const withoutCore = parts.filter((part) => part.id !== 'core');
    const result = regroup(withoutCore, catalog, rocket.name, 'core');
    // Without the core the rocket falls into three groups: each booster (with its decoupler) is bigger than capsule or engine alone.
    expect(result.rocket!.parts.length).toBe(4);
    expect(result.loose.length).toBe(withoutCore.length - 4);
  });

  it('nothing with a body on the table: no rocket', () => {
    expect(regroup([], catalog, 'Empty', null).rocket).toBeNull();
  });
});
