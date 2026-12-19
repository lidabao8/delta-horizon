import { describe, expect, it } from 'vitest';
import { radialJointLoads } from '../flight/structure';
import { testCatalog } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { assemble } from './assemble';
import { beamReach, dragProfile } from './drag';
import { placeStrut, rectsOf, reorient, respan, SPAN_TURN_RAD, strutJoins, turned } from './freeBuilder';
import { withStoredPlaces } from './placement';
import { isSurfaceMounted } from './surfaceMount';

const catalog = testCatalog();

/** Beams and panels (2026-12-19): placed by their two ends like a strut, any length and angle, as wide as asked. */
describe('beams and panels', () => {
  const rocket = withStoredPlaces(boosterRocket({}), catalog);
  const assembly = assemble(rocket, catalog);
  const decoupler = assembly.sideParts.find((part) => part.def.radialDecoupler)!;
  const booster = assembly.allParts.find((part) => part.parentId === decoupler.instanceId)!;
  const rects = rectsOf(rocket, catalog);
  const core = rects.get(decoupler.parentId!)!;
  const side = rects.get(booster.instanceId)!;
  const y = (Math.max(core.y0, side.y0) + Math.min(core.y1, side.y1)) / 2;
  const a = { x: (core.x0 + core.x1) / 2, y };
  const b = { x: (side.x0 + side.x1) / 2, y: y + 0.5 };

  it('are in the catalog, each with a look, a width range and a longest length', () => {
    for (const id of ['truss', 'girder', 'box-frame', 'pipe', 'hull-panel', 'foil-panel']) {
      const def = catalog.parts[id]!;
      expect(def.beam).toBeDefined();
      expect(def.beam!.minWidthM).toBeLessThanOrEqual(def.diameterM);
      expect(def.beam!.maxWidthM).toBeGreaterThanOrEqual(def.diameterM);
    }
    expect(catalog.parts['truss']!.beam!.strengthN).toBeGreaterThan(0);
    expect(catalog.parts['hull-panel']!.beam!.strengthN).toBeUndefined();
  });

  it('sit on the rocket surface-mounted, with mass scaled by length and width, and no shape of their own', () => {
    const result = placeStrut(rocket, catalog, a, b, 'truss', 1);
    if (!result.ok) throw new Error(result.reason);
    const instance = result.rocket.parts.find((part) => part.id === result.ids[0])!;
    expect(instance.partId).toBe('truss');
    expect(instance.attachedTo?.node).toBe('overlay');
    expect(isSurfaceMounted(catalog.parts['truss'], instance)).toBe(true);
    const part = assemble(result.rocket, catalog).overlays!.find((candidate) => candidate.instanceId === instance.id)!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const def = catalog.parts['truss']!;
    expect(part.diameterM).toBe(1);
    expect(part.heightM).toBeCloseTo(length, 9);
    expect(part.dryMassKg).toBeCloseTo(def.dryMassKg * (length / def.heightM) * (1 / def.diameterM), 9);
    // The core column and side parts are unchanged: it adds no shape.
    expect(assemble(result.rocket, catalog).allParts.length).toBe(assembly.allParts.length);
  });

  it('keep the catalog mass at the catalog size, and clamp their width to the range', () => {
    const def = catalog.parts['hull-panel']!;
    const at = placeStrut(rocket, catalog, { x: a.x, y: a.y }, { x: a.x, y: a.y + def.heightM }, 'hull-panel');
    if (!at.ok) throw new Error(at.reason);
    const part = assemble(at.rocket, catalog).overlays!.find((candidate) => candidate.instanceId === at.ids[0])!;
    expect(part.dryMassKg).toBe(def.dryMassKg);
    const wide = placeStrut(rocket, catalog, a, b, 'hull-panel', 99);
    if (!wide.ok) throw new Error(wide.reason);
    expect(assemble(wide.rocket, catalog).overlays!.find((candidate) => candidate.instanceId === wide.ids[0])!.diameterM).toBe(def.beam!.maxWidthM);
  });

  it('refuse a span longer than the part allows', () => {
    const result = placeStrut(rocket, catalog, a, { x: a.x + 30, y: a.y }, 'truss');
    expect(result.ok).toBe(false);
  });

  it('join what they touch when structural, and nothing when cosmetic', () => {
    const truss = placeStrut(rocket, catalog, a, b, 'truss');
    const panel = placeStrut(rocket, catalog, a, b, 'hull-panel');
    if (!truss.ok || !panel.ok) throw new Error('not placed');
    expect(strutJoins(truss.rocket, catalog).length).toBeGreaterThan(0);
    expect(strutJoins(panel.rocket, catalog)).toEqual([]);
  });

  it('brace a booster when structural, and add nothing when cosmetic', () => {
    const thrusts = assembly.allParts.filter((part) => part.def.engine).map((part) => ({ partId: part.instanceId, thrustN: 400_000 }));
    const tuning = catalog.tuning.structure!;
    const without = radialJointLoads(assembly, {}, thrusts, 5, tuning);
    const truss = placeStrut(rocket, catalog, a, b, 'truss');
    const panel = placeStrut(rocket, catalog, a, b, 'foil-panel');
    if (!truss.ok || !panel.ok) throw new Error('not placed');
    const braced = radialJointLoads(assemble(truss.rocket, catalog), {}, thrusts, 5, tuning);
    expect(braced.some((load, i) => load.limitN === without[i]!.limitN + catalog.parts['truss']!.beam!.strengthN!)).toBe(true);
    expect(radialJointLoads(assemble(panel.rocket, catalog), {}, thrusts, 5, tuning).map((load) => load.limitN)).toEqual(without.map((load) => load.limitN));
  });

  it('turn by 15° about their middle with Q and E, staying on their host', () => {
    const placed = placeStrut(rocket, catalog, { x: a.x - 0.5, y: a.y }, { x: a.x + 0.5, y: a.y }, 'girder');
    if (!placed.ok) throw new Error(placed.reason);
    const id = placed.ids[0]!;
    const before = placed.rocket.parts.find((part) => part.id === id)!;
    const result = reorient(placed.rocket, catalog, id, 'turn');
    if (!result.ok) throw new Error(result.reason);
    const after = result.rocket.parts.find((part) => part.id === id)!;
    expect(after.place).toEqual(before.place);
    expect(after.attachedTo).toEqual(before.attachedTo);
    expect(Math.atan2(after.params!.strutDy!, after.params!.strutDx!)).toBeCloseTo(SPAN_TURN_RAD, 5);
    expect(Math.hypot(after.params!.strutDx!, after.params!.strutDy!)).toBeCloseTo(1, 5);
  });

  it('take new ends and a new width, keeping their id', () => {
    const placed = placeStrut(rocket, catalog, a, b, 'box-frame');
    if (!placed.ok) throw new Error(placed.reason);
    const id = placed.ids[0]!;
    const moved = respan(placed.rocket, catalog, id, a, { x: a.x, y: a.y + 3 }, 2);
    if (!moved.ok) throw new Error(moved.reason);
    const part = moved.rocket.parts.find((candidate) => candidate.id === id)!;
    expect(part.params).toEqual({ strutDx: 0, strutDy: 3, diameterM: 2 });
    // Back to the catalog width: the width param goes.
    const back = respan(moved.rocket, catalog, id, a, b, catalog.parts['box-frame']!.diameterM);
    if (!back.ok) throw new Error(back.reason);
    expect(back.rocket.parts.find((candidate) => candidate.id === id)!.params).toEqual({ strutDx: b.x - a.x, strutDy: b.y - a.y });
  });

  it('turn their span when a whole piece turns a quarter, keeping no quarter turn of their own', () => {
    const placed = placeStrut(rocket, catalog, a, b, 'pipe');
    if (!placed.ok) throw new Error(placed.reason);
    const before = placed.rocket.parts.find((part) => part.id === placed.ids[0])!;
    const after = turned(placed.rocket).parts.find((part) => part.id === placed.ids[0])!;
    expect(after.place!.rot).toBe(0);
    expect(after.params!.strutDx).toBeCloseTo(-(before.params!.strutDy ?? 0), 9);
    expect(after.params!.strutDy).toBeCloseTo(before.params!.strutDx!, 9);
  });

  it('add drag (2026-12-19): their width times how far they reach across, end on, and along, from the side', () => {
    const before = dragProfile(assembly);
    const result = placeStrut(rocket, catalog, a, b, 'hull-panel', 0.5);
    if (!result.ok) throw new Error(result.reason);
    const after = assemble(result.rocket, catalog);
    const panel = after.overlays!.find((part) => part.instanceId === result.ids[0])!;
    const reach = beamReach(panel)!;
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    const length = Math.hypot(dx, dy);
    expect(reach.acrossM).toBeCloseTo(dx + (0.5 * dy) / length, 9);
    expect(reach.alongM).toBeCloseTo(dy + (0.5 * dx) / length, 9);
    const drag = dragProfile(after);
    const def = catalog.parts['hull-panel']!;
    expect(drag.noseFirstM2 - before.noseFirstM2).toBeCloseTo(def.drag.topCd * 0.5 * reach.acrossM, 9);
    expect(drag.tailFirstM2 - before.tailFirstM2).toBeCloseTo(def.drag.bottomCd * 0.5 * reach.acrossM, 9);
    expect(drag.sideAreaM2 - before.sideAreaM2).toBeCloseTo(0.5 * reach.alongM, 9);
  });
});
