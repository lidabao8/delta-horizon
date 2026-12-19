import { describe, expect, it } from 'vitest';
import { testCatalog } from '../../sim/testing/catalog';
import { boosterRocket } from '../../sim/testing/designs';
import { assemble, type Assembly, type StackPart } from '../../sim/vessel/assemble';
import { placeStrut, rectsOf } from '../../sim/vessel/freeBuilder';
import { withStoredPlaces } from '../../sim/vessel/placement';
import { pickPart } from '../builderView/builderView';
import { beamCorners, silhouetteQuads } from './reentry';
import { drawnX, drawVessel } from './vesselGraphic';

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
function withPanel(): { plain: Assembly; panelled: Assembly; panel: StackPart } {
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
  return { plain, panelled, panel: panelled.overlays!.find((part) => part.instanceId === placed.ids[0])! };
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
