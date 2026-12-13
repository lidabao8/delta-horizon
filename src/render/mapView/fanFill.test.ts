import { describe, expect, it } from 'vitest';
import { Graphics, GraphicsContext, GpuGraphicsContext, buildContextBatches } from 'pixi.js';
import { fanFills, fanTriangles, starShapedFrom } from './fanFill';

const ring = (cx: number, cy: number, n: number, bump = 0): number[] => {
  const pts: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * 2 * Math.PI;
    const r = 100 + (i % 2 ? bump : 0);
    pts.push(cx + r * Math.cos(a), cy - r * Math.sin(a));
  }
  return pts;
};

/** The area covered by a list of triangles (indices into x, y pairs). */
const area = (vertices: ArrayLike<number>, indices: ArrayLike<number>, start = 0, end = indices.length): number => {
  let sum = 0;
  for (let t = start; t < end; t += 3) {
    const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
    sum += Math.abs((vertices[2 * b]! - vertices[2 * a]!) * (vertices[2 * c + 1]! - vertices[2 * a + 1]!) - (vertices[2 * c]! - vertices[2 * a]!) * (vertices[2 * b + 1]! - vertices[2 * a + 1]!)) / 2;
  }
  return sum;
};

describe('fanFills (2026-12-13)', () => {
  it('tells star-shaped outlines from others', () => {
    expect(starShapedFrom(ring(0, 0, 64, 7), 0, 0)).toBe(true);
    // A wedge closed at the centre.
    expect(starShapedFrom([100, 0, 70, 70, 0, 100, 0, 0], 0, 0)).toBe(true);
    // Seen from a point outside a closed loop, the edges turn both ways.
    expect(starShapedFrom(ring(0, 0, 64), 500, 0)).toBe(false);
    // A wedge closed at an inner arc: the inner edge turns back.
    expect(starShapedFrom([100, 0, 0, 100, 0, 50, 50, 0], 0, 0)).toBe(false);
  });

  it('fans cover the same area as the outline', () => {
    const pts = [...ring(10, 20, 256, 9), 10, 20];
    const tris = fanTriangles(pts);
    const outline = ring(10, 20, 256, 9);
    let shoelace = 0;
    for (let i = 0; i < outline.length / 2; i += 1) {
      const j = (i + 1) % (outline.length / 2);
      shoelace += outline[2 * i]! * outline[2 * j + 1]! - outline[2 * j]! * outline[2 * i + 1]!;
    }
    expect(area(pts, tris)).toBeCloseTo(Math.abs(shoelace) / 2, 6);
  });

  it('fills star-shaped outlines as fans and the rest as before, with the same area', () => {
    const g = new Graphics();
    const fg = fanFills(g, 300, 200);
    fg.poly(ring(300, 200, 512, 5)).fill(0xff0000);
    fg.poly([0, 0, 10, 0, 10, 10, 0, 10]).fill(0x00ff00);
    const types = g.context.instructions.map((ins) => (ins.data as { path: { shapePath: { shapePrimitives: { shape: { type: string } }[] } } }).path.shapePath.shapePrimitives[0]!.shape.type);
    expect(types).toEqual(['fanPolygon', 'polygon']);
    const gpu = new GpuGraphicsContext();
    buildContextBatches(g.context as GraphicsContext, gpu);
    const plain = new Graphics();
    plain.poly(ring(300, 200, 512, 5)).fill(0xff0000);
    plain.poly([0, 0, 10, 0, 10, 10, 0, 10]).fill(0x00ff00);
    const plainGpu = new GpuGraphicsContext();
    buildContextBatches(plain.context as GraphicsContext, plainGpu);
    const { vertices, indices } = gpu.geometryData;
    const reference = plainGpu.geometryData;
    expect(area(vertices, indices)).toBeCloseTo(area(reference.vertices, reference.indices), 4);
  });
});
