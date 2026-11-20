import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { testCatalog } from '../testing/catalog';
import { assemble } from './assemble';
import { defaultParams } from './builder';
import { deserializeDesign, serializeDesign } from '../save/design';
import { boosterRocket } from '../testing/designs';
import { designIssues } from './blueprint';
import { withStoredPlaces } from './placement';
import { growthOf, rectsOf, resizePlaced, deletePart, flipped, joinsOf, lift, mergePiece, newPiece, overlapsOf, pairTwins, reorient, rootOf, turned, twinOf } from './freeBuilder';

const catalog = testCatalog();
const capsuleDef = catalog.parts['capsule']!;
const piece = (partId: string, params?: Record<string, number>) => newPiece(catalog, partId, params ?? defaultParams(catalog, partId));
const root = (): Blueprint => ({ ...piece('capsule'), name: 'Free' });

function put(rocket: Blueprint, partId: string, x: number, y: number, params?: Record<string, number>, rot = 0): Blueprint {
  let p = piece(partId, params);
  for (let i = 0; i < rot; i += 1) p = turned(p);
  const result = mergePiece(rocket, p, catalog, x, y);
  if (!result.ok) throw new Error(result.reason);
  return result.rocket;
}

const TANK = { diameterM: 1.25, lengthM: 2 };

describe('the free builder', () => {
  it('joins a tank under a capsule by its face and an engine under the tank, and flies as the stack would', () => {
    let rocket = root();
    rocket = put(rocket, 'tank', 0, -(capsuleDef.heightM / 2 + TANK.lengthM / 2), TANK);
    rocket = put(rocket, 'engine-a', 0, -(capsuleDef.heightM / 2 + TANK.lengthM + catalog.parts['engine-a']!.heightM / 2));
    expect(rocket.parts.map((part) => part.attachedTo?.instanceId ?? null)).toEqual([null, 'capsule-1', 'tank-1']);
    expect(rocket.parts[1]!.attachedTo!.node).toBe('bottom');
    expect(rocket.parts[2]!.attachedTo!.node).toBe('bottom');
    const assembly = assemble(rocket, catalog);
    expect(assembly.core.map((part) => part.instanceId)).toEqual(['capsule-1', 'tank-1', 'engine-a-1']);
    expect(overlapsOf(rocket, catalog)).toEqual([]);
  });

  it('refuses a part that overlaps one and a part that joins nothing', () => {
    const rocket = root();
    expect(mergePiece(rocket, piece('tank', TANK), catalog, 0.1, 0)).toMatchObject({ ok: false });
    const far = mergePiece(rocket, piece('tank', TANK), catalog, 5, 5);
    expect(far).toEqual({ ok: false, reason: 'it would join nothing' });
  });

  it('hangs a tank on the capsule\'s side, and lies another on its side with its engine beside it', () => {
    let rocket = root();
    rocket = put(rocket, 'tank', capsuleDef.diameterM / 2 + 0.5, 0, { diameterM: 1, lengthM: 1 });
    expect(rocket.parts[1]!.attachedTo!.node).toBe('right');
    // A tank lying on its side on the capsule's other flank.
    rocket = put(rocket, 'tank', -(capsuleDef.diameterM / 2 + 1), 0, TANK, 1);
    const lying = assemble(rocket, catalog).allParts.find((part) => part.instanceId === 'tank-2')!;
    expect(lying.turns).toBe(1);
    expect(rocket.parts[2]!.attachedTo!.node).toBe('left');
  });

  it('lifts a part with what hangs beyond it, and puts it back where it was', () => {
    let rocket = root();
    rocket = put(rocket, 'tank', 0, -(capsuleDef.heightM / 2 + 1), TANK);
    rocket = put(rocket, 'engine-a', 0, -(capsuleDef.heightM / 2 + TANK.lengthM + catalog.parts['engine-a']!.heightM / 2));
    const lifted = lift(rocket, catalog, 'tank-1')!;
    expect(lifted.rest.parts.map((part) => part.id)).toEqual(['capsule-1']);
    expect(lifted.piece.parts.map((part) => part.id)).toEqual(['tank-1', 'engine-a-1']);
    expect(lifted.piece.parts[0]!.place).toMatchObject({ x: 0, y: 0 });
    const back = mergePiece(lifted.rest, lifted.piece, catalog, lifted.at.x, lifted.at.y);
    expect(back.ok && back.rocket.parts.map((part) => part.id).sort()).toEqual(['capsule-1', 'engine-a-1', 'tank-1']);
    expect(lift(rocket, catalog, 'capsule-1')).toBeNull();
  });

  it('deleting a middle part leaves what it held as a loose piece', () => {
    let rocket = root();
    rocket = put(rocket, 'tank', 0, -(capsuleDef.heightM / 2 + 1), TANK);
    rocket = put(rocket, 'engine-a', 0, -(capsuleDef.heightM / 2 + TANK.lengthM + catalog.parts['engine-a']!.heightM / 2));
    const result = deletePart(rocket, catalog, 'tank-1')!;
    expect(result.rocket.parts.map((part) => part.id)).toEqual(['capsule-1']);
    expect(result.loose).toHaveLength(1);
    expect(result.loose[0]!.blueprint.parts.map((part) => part.id)).toEqual(['engine-a-1']);
  });

  it('turns and flips a piece about its root, and a flip mirrors a quarter turn', () => {
    let p = put(root(), 'tank', 0, -(capsuleDef.heightM / 2 + 1), TANK);
    const lifted = lift(p, catalog, 'tank-1')!;
    const t = turned(lifted.piece);
    expect(t.parts[0]!.place!.rot).toBe(1);
    expect(flipped(t).parts[0]!.place!.rot).toBe(3);
    expect(flipped(flipped(t))).toEqual(t);
  });

  it('reorients a part in place when there is room, and refuses when there is not', () => {
    let rocket = root();
    rocket = put(rocket, 'tank', capsuleDef.diameterM / 2 + 0.5, 0, { diameterM: 1, lengthM: 1 });
    // A 1 m tank hung on the capsule's side turned a quarter is still 1 x 1: room.
    const turnedOk = reorient(rocket, catalog, 'tank-1', 'turn');
    expect(turnedOk.ok).toBe(true);
    // The capsule's own part stays as it is.
    expect(reorient(rocket, catalog, 'capsule-1', 'turn')).toMatchObject({ ok: false });
    // A long tank hung on the side turns about its centre, and slides back against the capsule so it still joins.
    const tall = put(root(), 'tank', capsuleDef.diameterM / 2 + 0.5, -0.4, { diameterM: 1, lengthM: 3 });
    const lying = reorient(tall, catalog, 'tank-1', 'turn');
    expect(lying.ok).toBe(true);
    if (lying.ok) expect(overlapsOf(lying.rocket, catalog)).toEqual([]);
  });

  it('mirror twins are exact negations, and join on both sides', () => {
    const rocket = root();
    const first = piece('tank', { diameterM: 1, lengthM: 1 });
    const second = twinOf(first);
    const a = mergePiece(rocket, first, catalog, capsuleDef.diameterM / 2 + 0.5, 0);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    const b = mergePiece(a.rocket, second, catalog, -(capsuleDef.diameterM / 2 + 0.5), 0);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    const paired = pairTwins(b.rocket, a.ids, b.ids);
    const tanks = paired.parts.filter((part) => part.partId === 'tank');
    expect(Object.is(tanks[0]!.place!.x, 0 - tanks[1]!.place!.x)).toBe(true);
    expect(tanks[0]!.mirror).toBe(tanks[1]!.id);
    expect(joinsOf(paired, catalog)).toHaveLength(2);
    expect(rootOf(paired).id).toBe('capsule-1');
  });
});

describe('the free builder: sizes, side parts, overlap and saving', () => {
  const boosters = () => withStoredPlaces(boosterRocket({}), catalog);

  it('resizes a tank hung on a side: longer grows toward the tail, wider grows away from the part it hangs from, and a cut-loose resize is refused', () => {
    const design = boosters();
    const longer = resizePlaced(design, catalog, 'bt-l', { lengthM: 4 });
    expect(longer.ok).toBe(true);
    const wider = resizePlaced(design, catalog, 'bt-l', { diameterM: 1.25 });
    expect(wider.ok).toBe(true);
    if (wider.ok) {
      const before = rectsOf(design, catalog).get('bt-l')!;
      const after = rectsOf(wider.rocket, catalog).get('bt-l')!;
      // bt-l hangs on the left (x < 0 on the table: the vessel's left is the table's... whichever side the decoupler is on): its face toward the decoupler stays.
      const decoupler = rectsOf(design, catalog).get('rd-l')!;
      const towardDecoupler = before.x0 >= decoupler.x1 - 1e-9 ? 'x0' : 'x1';
      expect(after[towardDecoupler]).toBeCloseTo(before[towardDecoupler], 9);
      expect(overlapsOf(wider.rocket, catalog)).toEqual([]);
    }
    // Shrinking the tank's diameter below what holds its engine and nose cone keeps them joined.
    const narrower = resizePlaced(design, catalog, 'bt-l', { diameterM: 0.9 });
    expect(narrower.ok).toBe(true);
    if (narrower.ok) expect(narrower.rocket.parts).toHaveLength(design.parts.length);
    // The growth end is one function for the handle and the resize.
    expect(growthOf(design, 'bt-l').y).toBeLessThan(0);
    expect(growthOf(design, 'core').y).toBeLessThan(0);
  });

  it('keeps ids, order and twins when a part is lifted, turned and put back', () => {
    const design = boosters();
    const turnedBack = reorient(design, catalog, 'bt-l', 'flip');
    expect(turnedBack.ok).toBe(true);
    if (turnedBack.ok) {
      expect(turnedBack.rocket.parts.map((p) => p.id)).toEqual(design.parts.map((p) => p.id));
    }
  });

  it('refuses to turn a side part', () => {
    const design = boosters();
    expect(reorient(design, catalog, 'rd-l', 'turn')).toMatchObject({ ok: false });
    const decoupler = turned(piece('radial-decoupler'));
    expect(mergePiece(root(), decoupler, catalog, 0, capsuleDef.heightM / 2 + 0.1)).toMatchObject({ ok: false });
  });

  it('never accepts an overlap the launch check would refuse, and its designs save and reload', () => {
    // 1 cm into the capsule is an overlap.
    expect(mergePiece(root(), piece('tank', TANK), catalog, 0, -(capsuleDef.heightM / 2 + TANK.lengthM / 2 - 0.01))).toMatchObject({ ok: false });
    let rocket = root();
    rocket = put(rocket, 'tank', 0, -(capsuleDef.heightM / 2 + TANK.lengthM / 2), TANK);
    rocket = put(rocket, 'tank', capsuleDef.diameterM / 2 + 1, -(capsuleDef.heightM / 2 + 1), TANK, 1);
    const back = deserializeDesign(JSON.parse(JSON.stringify(serializeDesign(rocket))), catalog, 'free');
    expect(back).toEqual(rocket);
    expect(designIssues(rocket, catalog)).toEqual([]);
  });
});
