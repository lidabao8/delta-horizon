import { describe, expect, it } from 'vitest';
import { testSim } from '../../sim/testing/sim';
import type { Assembly, StackPart } from '../../sim/vessel/assemble';
import { drawVessel } from './vesselGraphic';

const { catalog } = testSim();

/** A stand-in Graphics that keeps the box round every filled or stroked shape (strokes widened by half their width). */
function boundsPen() {
  const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  let pending: [number, number][] = [];
  const keep = (pad: number): void => {
    for (const [x, y] of pending) {
      box.x0 = Math.min(box.x0, x - pad);
      box.x1 = Math.max(box.x1, x + pad);
      box.y0 = Math.min(box.y0, y - pad);
      box.y1 = Math.max(box.y1, y + pad);
    }
    pending = [];
  };
  const alphaOf = (style: unknown): number => (typeof style === 'object' && style !== null && 'alpha' in style ? (style as { alpha: number }).alpha : 1);
  const pen = {
    rect: (x: number, y: number, w: number, h: number) => (pending.push([x, y], [x + w, y + h]), pen),
    roundRect: (x: number, y: number, w: number, h: number) => (pending.push([x, y], [x + w, y + h]), pen),
    circle: (x: number, y: number, r: number) => (pending.push([x - r, y - r], [x + r, y + r]), pen),
    ellipse: (x: number, y: number, rx: number, ry: number) => (pending.push([x - rx, y - ry], [x + rx, y + ry]), pen),
    poly: (points: number[]) => {
      for (let i = 0; i < points.length; i += 2) pending.push([points[i]!, points[i + 1]!]);
      return pen;
    },
    moveTo: (x: number, y: number) => (pending.push([x, y]), pen),
    lineTo: (x: number, y: number) => (pending.push([x, y]), pen),
    fill: (style: unknown) => (alphaOf(style) > 0.05 ? keep(0) : (pending = []), pen),
    stroke: (style: { width?: number; alpha?: number }) => (alphaOf(style) > 0.05 ? keep((style.width ?? 0) / 2) : (pending = []), pen),
    clear: () => pen,
  };
  return { g: pen as never, box };
}

/** One part alone, as the builder draws it: a stack part, a side part or an overlay, at its catalog size. */
function alone(partId: string): { assembly: Assembly; d: number; h: number } {
  const def = catalog.parts[partId]!;
  const d = def.diameterM;
  const h = def.heightM;
  const part: StackPart = { instanceId: 'p', def, diameterM: d, heightM: h, dryMassKg: def.dryMassKg, propellantCapacityKg: 0, thrustLimit: 1, parentId: null, stage: null, crossfeed: false, bottomM: 0, centreM: h / 2, acrossM: 0, column: def.sideMount ? -1 : 0 };
  const base = { heightM: h, maxDiameterM: d, lowestM: 0 };
  const assembly: Assembly = def.overlay
    ? { ...base, core: [], allParts: [], columns: [[]], sideParts: [], overlays: [part] }
    : def.sideMount
      ? { ...base, core: [], allParts: [part], columns: [[]], sideParts: [part] }
      : { ...base, core: [part], allParts: [part], columns: [[part]], sideParts: [] };
  return { assembly, d, h };
}

describe('part art stays inside the part (2026-12-12: nothing pokes past the builder grid)', () => {
  const ids = Object.values(catalog.parts)
    .filter((def) => !def.retired)
    .map((def) => def.id);
  it.each(ids)('%s', (id) => {
    const { assembly, d, h } = alone(id);
    const { g, box } = boundsPen();
    drawVessel(g, assembly, 0, false);
    const slack = 1e-3;
    expect(box.x0).toBeGreaterThanOrEqual(-d / 2 - slack);
    expect(box.x1).toBeLessThanOrEqual(d / 2 + slack);
    expect(box.y0).toBeGreaterThanOrEqual(-slack);
    expect(box.y1).toBeLessThanOrEqual(h + slack);
  });
});
