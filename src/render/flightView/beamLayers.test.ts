import { describe, expect, it } from 'vitest';
import { testCatalog } from '../../sim/testing/catalog';
import { boosterRocket } from '../../sim/testing/designs';
import { assemble, type Assembly, type StackPart } from '../../sim/vessel/assemble';
import { placeStrut, rectsOf } from '../../sim/vessel/freeBuilder';
import { withStoredPlaces } from '../../sim/vessel/placement';
import { pickPart } from '../builderView/builderView';
import { beamCorners, silhouetteQuads } from './reentry';
import { drawnBehind, drawnX, drawVessel } from './vesselGraphic';
import { parseBlueprint, type Blueprint } from '../../sim/data/blueprintSchema';
import { setBeamLayer } from '../../sim/vessel/builder';
import { dragProfile } from '../../sim/vessel/drag';

const catalog = testCatalog();

/** A stand-in for a PixiJS Graphics that records every call it gets, in order. */
function recorder(): { g: never; calls: string[] } {
  const calls: string[] = [];
  const handler: ProxyHandler<object> = {
    get: (_target, name) => (...args: unknown[]) => (calls.push(`${String(name)}(${JSON.stringify(args)})`), proxy),
  };
  const proxy: object = new Proxy({}, handler);
  return { g: proxy as never, calls };
}

/** The booster rocket with a hull panel from the middle of the core's tank across to the side booster. */
function withPanel(): { plain: Assembly; panelled: Assembly; panel: StackPart; design: Blueprint } {
  const rocket = withStoredPlaces(boosterRocket({}), catalog);
  const plain = assemble(rocket, catalog);
  const decoupler = plain.sideParts.find((part) => part.def.radialDecoupler)!;
  const booster = plain.allParts.find((part) => part.parentId === decoupler.instanceId)!;
  const rects = rectsOf(rocket, catalog);
  const core = rects.get(decoupler.parentId!)!;
  const side = rects.get(booster.instanceId)!;
  const y = (Math.max(core.y0, side.y0) + Math.min(core.y1, side.y1)) / 2;
  const placed = placeStrut(rocket, catalog, { x: (core.x0 + core.x1) / 2, y }, { x: (side.x0 + side.x1) / 2, y: y + 0.5 }, 'hull-panel', 0.5);
  if (!placed.ok) throw new Error(placed.reason);
  const panelled = assemble(placed.rocket, catalog);
  return { plain, panelled, panel: panelled.overlays!.find((part) => part.instanceId === placed.ids[0])!, design: placed.rocket };
}

/** 2026-12-19, the user: panels and other structural parts "layered and overlap behind other parts". */
describe('beams and panels behind the other parts', () => {
  const { plain, panelled, panel } = withPanel();

  it('are drawn first, so every other part covers them', () => {
    const before = recorder();
    drawVessel(before.g, plain);
    const after = recorder();
    drawVessel(after.g, panelled);
    const plainCalls = before.calls.filter((call) => !call.startsWith('clear'));
    const panelledCalls = after.calls.filter((call) => !call.startsWith('clear'));
    // The plain rocket's drawing comes after the panel's, unchanged.
    const start = panelledCalls.length - plainCalls.length;
    expect(start).toBeGreaterThan(0);
    expect(panelledCalls.slice(start)).toEqual(plainCalls);
    expect(panelledCalls.slice(0, start).some((call) => call.startsWith('poly'))).toBe(true);
  });

  it('are picked in the builder only where no other part covers them', () => {
    // At the panel's end over the core tank, the tank is picked; at its middle, out in the gap, the panel.
    const a = { x: drawnX(panel) - panel.strutSpan!.x / 2, y: panel.centreM - panel.strutSpan!.y / 2 };
    expect(pickPart(panelled, a, 0)?.instanceId).not.toBe(panel.instanceId);
    const gap = plain.allParts.filter((part) => part.column >= 0).concat(plain.sideParts);
    const middle = { x: drawnX(panel), y: panel.centreM };
    const covered = gap.some((part) => Math.abs(middle.x - drawnX(part)) <= part.diameterM / 2 && middle.y >= part.bottomM && middle.y <= part.bottomM + part.heightM);
    if (!covered) expect(pickPart(panelled, middle, 0)?.instanceId).toBe(panel.instanceId);
  });

  it('add their drawn strip to the outline the aero and re-entry effects wrap round', () => {
    const corners = beamCorners(panel)!;
    expect(corners).toHaveLength(8);
    const quads = Array.from(silhouetteQuads(panelled));
    expect(quads.length).toBe(silhouetteQuads(plain).length + 8);
    expect(quads.slice(-8)).toEqual(corners);
    // The strip is as wide as the panel and as long as its span.
    const [ax, ay, bx, by, cx, cy] = corners;
    expect(Math.hypot(bx! - ax!, by! - ay!)).toBeCloseTo(panel.diameterM, 9);
    expect(Math.hypot(cx! - bx!, cy! - by!)).toBeCloseTo(Math.hypot(panel.strutSpan!.x, panel.strutSpan!.y), 9);
  });
});

/** 2026-12-20, the user asked for a front or behind choice per part (a pipe laid along a tank was hidden behind it). */
describe('a beam or panel set to draw in front', () => {
  const { plain, panelled, panel, design } = withPanel();
  const front = assemble(setBeamLayer(design, catalog, panel.instanceId, 'front'), catalog);
  const frontPanel = front.overlays!.find((part) => part.instanceId === panel.instanceId)!;

  it('is drawn after every other part', () => {
    expect(frontPanel.inFront).toBe(true);
    expect(drawnBehind(frontPanel)).toBe(false);
    expect(drawnBehind(panel)).toBe(true);
    const before = recorder();
    drawVessel(before.g, plain);
    const after = recorder();
    drawVessel(after.g, front);
    const plainCalls = before.calls.filter((call) => !call.startsWith('clear'));
    const frontCalls = after.calls.filter((call) => !call.startsWith('clear'));
    // The plain rocket's drawing comes first, unchanged; the panel follows it.
    expect(frontCalls.slice(0, plainCalls.length)).toEqual(plainCalls);
    expect(frontCalls.length).toBeGreaterThan(plainCalls.length);
  });

  it('is picked in the builder even where it covers a tank', () => {
    const end = { x: drawnX(frontPanel) - frontPanel.strutSpan!.x / 2, y: frontPanel.centreM - frontPanel.strutSpan!.y / 2 };
    expect(pickPart(front, end, 0)?.instanceId).toBe(panel.instanceId);
  });

  it('keeps the same drag and flow-effect outline as behind', () => {
    expect(dragProfile(front)).toEqual(dragProfile(panelled));
    expect(Array.from(silhouetteQuads(front))).toEqual(Array.from(silhouetteQuads(panelled)));
  });
});

describe('the layer setting', () => {
  it('starts in front for the Pipe and behind for the other beams and panels', () => {
    expect(catalog.parts['pipe']!.beam!.layer).toBe('front');
    for (const id of ['truss', 'girder', 'box-frame', 'hull-panel', 'foil-panel']) expect(catalog.parts[id]!.beam!.layer ?? 'behind').toBe('behind');
  });

  it('is stored only where the player changed it, and survives a save and load', () => {
    const { panel, design } = withPanel();
    const front = setBeamLayer(design, catalog, panel.instanceId, 'front');
    expect(front.parts.find((part) => part.id === panel.instanceId)!.params!.layer).toBe('front');
    const back = setBeamLayer(front, catalog, panel.instanceId, 'behind');
    expect(back.parts.find((part) => part.id === panel.instanceId)!.params!.layer).toBeUndefined();
    const loaded = parseBlueprint(JSON.parse(JSON.stringify(front)), 'test');
    expect(assemble(loaded, catalog).overlays!.find((part) => part.instanceId === panel.instanceId)!.inFront).toBe(true);
    // Other parts are left alone.
    const tank = design.parts.find((part) => catalog.parts[part.partId]?.tank)!;
    expect(setBeamLayer(design, catalog, tank.id, 'front')).toBe(design);
  });
});
