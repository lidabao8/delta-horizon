import { describe, expect, it } from 'vitest';
import { flowShape } from './flowFx';
import { EMPTY_FRONT, FLOW_ROWS, flowRows, makeFlowRows } from './flowRows';
import { placeOutline } from './reentry';

/** A box piece in the drawing frame: x across from x0 to x1, y along from y0 to y1, corners in order. */
const box = (x0: number, x1: number, y0: number, y1: number): number[] => [x0, y0, x1, y0, x1, y1, x0, y1];

describe('flowRows', () => {
  it('keeps a side booster as its own front and leaves the gap beside it empty', () => {
    // A core 2 m wide and 10 m tall, a booster 1 m wide and 6 m tall a metre to its side. Turned so the vessel's top faces the
    // air (drawing +y to flow −x): turn by +90°, so the flow frame's y is the drawing's x.
    const quads = Float64Array.from([...box(-1, 1, 0, 10), ...box(2, 3, 0, 6)]);
    const rows = flowRows(quads, Math.PI / 2, 0, 0, makeFlowRows())!;
    expect(rows.yMin).toBeCloseTo(-1);
    expect(rows.yMax).toBeCloseTo(3);
    const rowAt = (y: number): number => Math.round(((y - rows.yMin) / (rows.yMax - rows.yMin)) * (FLOW_ROWS - 1));
    // The core's face is 10 m upstream, the booster's only 6 m: x = −10 and −6.
    expect(rows.front[rowAt(0)]).toBeCloseTo(-10);
    expect(rows.front[rowAt(2.5)]).toBeCloseTo(-6);
    expect(rows.back[rowAt(2.5)]).toBeCloseTo(0);
    // Between them (y = 1.5) nothing faces the air.
    expect(rows.front[rowAt(1.5)]).toBe(EMPTY_FRONT);
    expect(rows.frontMin).toBeCloseTo(-10);
    expect(rows.backMax).toBeCloseTo(0);
  });

  it('follows a waist: the wide lower tank shoulders face the air', () => {
    // Narrow upper part (1 m wide) on a wide lower tank (3 m wide), top facing the air.
    const quads = Float64Array.from([...box(-1.5, 1.5, 0, 4), ...box(-0.5, 0.5, 4, 9)]);
    const rows = flowRows(quads, Math.PI / 2, 0, 0, makeFlowRows())!;
    const rowAt = (y: number): number => Math.round(((y - rows.yMin) / (rows.yMax - rows.yMin)) * (FLOW_ROWS - 1));
    expect(rows.front[rowAt(0)]).toBeCloseTo(-9);
    expect(rows.front[rowAt(1.2)]).toBeCloseTo(-4);
  });

  it('marks a front in the wake of a face upstream as shielded, and an open face as exposed', () => {
    // Core 10 m tall, booster 6 m tall a metre to its side, top facing the air: the booster's top sits 4 m behind the core's face
    // and 1 to 2 m to its side: its inner half lies in the wake and gets almost no air, its outer edge only part.
    const quads = Float64Array.from([...box(-1, 1, 0, 10), ...box(2, 3, 0, 6)]);
    const rows = flowRows(quads, Math.PI / 2, 0, 0, makeFlowRows())!;
    const rowAt = (y: number): number => Math.round(((y - rows.yMin) / (rows.yMax - rows.yMin)) * (FLOW_ROWS - 1));
    expect(rows.expose[rowAt(0)]).toBeCloseTo(1);
    expect(rows.expose[rowAt(2.2)]!).toBeLessThan(0.05);
    expect(rows.expose[rowAt(2.8)]!).toBeLessThan(0.9);
    expect(rows.expose[rowAt(1.5)]).toBe(0);
    // Side on (turned by 0): one long flat face, every row in the open.
    const side = flowRows(Float64Array.from(box(-1, 1, 0, 10)), 0, 0, 0, makeFlowRows())!;
    for (let i = 0; i < FLOW_ROWS; i += 1) expect(side.expose[i]).toBeCloseTo(1);
  });

  it('turns continuously: a small turn moves every row a little', () => {
    const quads = Float64Array.from([...box(-1, 1, 0, 10), ...box(2, 3, 0, 6)]);
    const a = flowRows(quads, 1.0, 0.3, -5, makeFlowRows())!;
    const fa = Float32Array.from(a.front);
    const b = flowRows(quads, 1.0 + 0.005, 0.3, -5, makeFlowRows())!;
    for (let i = 0; i < FLOW_ROWS; i += 1) {
      if (fa[i]! === EMPTY_FRONT || b.front[i]! === EMPTY_FRONT) continue;
      expect(Math.abs(fa[i]! - b.front[i]!)).toBeLessThan(0.3);
    }
  });

  it('lies in the same flow frame as the outline the shapes use (turn = angle − flow angle + 90°)', () => {
    const quads = Float64Array.from([...box(-1, 1, 0, 10), ...box(2, 3, 0, 6), ...box(-0.4, 0.4, 10, 12)]);
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < quads.length; i += 2) points.push({ x: quads[i]!, y: quads[i + 1]! });
    const centre = { x: 40, y: -7 };
    const cases: [number, number, number, number][] = [
      [0.3, 2.1, 0.2, 4],
      [-1.2, -0.4, -0.5, 6],
      [2.9, 1.0, 0, 3.5],
    ];
    for (const [angle, flowAngle, across, com] of cases) {
      const flow = { x: Math.cos(flowAngle), y: Math.sin(flowAngle) };
      const shape = flowShape(placeOutline(points, centre, angle, across, com), centre, flow, 12);
      const rows = flowRows(quads, angle - flowAngle + Math.PI / 2, across, -com, makeFlowRows())!;
      expect(rows.frontMin).toBeCloseTo(shape.front, 4);
      expect(rows.backMax).toBeCloseTo(shape.back, 4);
      expect((rows.yMin + rows.yMax) / 2).toBeCloseTo(shape.midY, 4);
    }
  });
});
