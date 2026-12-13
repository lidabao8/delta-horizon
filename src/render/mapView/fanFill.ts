import { ExtensionType, extensions, type Graphics, type Polygon } from 'pixi.js';

/**
 * 2026-12-13: a faster way to fill the map's worlds. Their layers, slices of night and bands of air are star-shaped seen from
 * the world's centre (every edge turns the same way round it), so a fan of triangles from the centre fills exactly the same
 * pixels as Pixi's general cutting (earcut), at a small part of its cost: cutting those shapes of a thousand corners, every
 * frame, is what made the map slow when zoomed in. Other shapes are cut as before.
 */
const FAN_TYPE = 'fanPolygon';

interface FanShape {
  type: string;
  points: number[];
  fanCentre?: { x: number; y: number };
}

/** Whether every edge of the outline (x, y pairs) turns the same way round the point, at most once round: then a fan from it fills it exactly. */
export function starShapedFrom(points: readonly number[], cx: number, cy: number): boolean {
  const n = points.length / 2;
  if (n < 3) return false;
  let sign = 0;
  let swept = 0;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const ax = points[2 * i]! - cx;
    const ay = points[2 * i + 1]! - cy;
    const bx = points[2 * j]! - cx;
    const by = points[2 * j + 1]! - cy;
    const cross = ax * by - ay * bx;
    const scale = Math.hypot(ax, ay) * Math.hypot(bx, by);
    if (Math.abs(cross) > 1e-12 * scale) {
      const s = Math.sign(cross);
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
    swept += Math.atan2(cross, ax * bx + ay * by);
  }
  return sign !== 0 && Math.abs(swept) <= 2 * Math.PI + 1e-6;
}

/** The triangles of a fan from the centre (the last point) to each edge of the outline, skipping the edges in line with it. */
export function fanTriangles(points: readonly number[]): number[] {
  const n = points.length / 2 - 1;
  const cx = points[2 * n]!;
  const cy = points[2 * n + 1]!;
  const triangles: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const cross = (points[2 * i]! - cx) * (points[2 * j + 1]! - cy) - (points[2 * i + 1]! - cy) * (points[2 * j]! - cx);
    if (cross !== 0) triangles.push(n, i, j);
  }
  return triangles;
}

let registered = false;

function register(): void {
  if (registered) return;
  registered = true;
  extensions.add({
    extension: { type: ExtensionType.ShapeBuilder, name: FAN_TYPE },
    build(shape: FanShape, points: number[]): boolean {
      const centre = shape.fanCentre!;
      for (let i = 0; i < shape.points.length; i += 1) points[i] = shape.points[i]!;
      points.push(centre.x, centre.y);
      return true;
    },
    triangulate(points: number[], vertices: number[], stride: number, offset: number, indices: number[], indicesOffset: number): void {
      for (const t of fanTriangles(points)) indices[indicesOffset++] = t + offset;
      let index = offset * stride;
      for (let i = 0; i < points.length; i += 2) {
        vertices[index] = points[i]!;
        vertices[index + 1] = points[i + 1]!;
        index += stride;
      }
    },
  } as never);
}

/**
 * The same Graphics, but each `poly(points).fill(style)` whose outline is star-shaped from (cx, cy) (a world's centre on
 * screen) is filled as a fan from it. Everything else passes straight through.
 */
export function fanFills(g: Graphics, cx: number, cy: number): Graphics {
  register();
  let star = false;
  const proxy: Graphics = new Proxy(g, {
    get(target, key) {
      if (key === 'poly') {
        return (points: unknown, close?: boolean) => {
          star = Array.isArray(points) && typeof points[0] === 'number' && starShapedFrom(points as number[], cx, cy);
          target.poly(points as number[], close);
          return proxy;
        };
      }
      if (key === 'fill') {
        return (...args: Parameters<Graphics['fill']>) => {
          target.fill(...args);
          if (star) markLastFan(target, cx, cy);
          star = false;
          return proxy;
        };
      }
      const value = Reflect.get(target, key, target) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        star = false;
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return proxy;
}

/** Turns the shape the last fill drew into a fan from (cx, cy), if it is one plain outline. */
function markLastFan(g: Graphics, cx: number, cy: number): void {
  const last = g.context.instructions.at(-1);
  if (!last || last.action !== 'fill') return;
  const primitives = (last.data as { path: { shapePath: { shapePrimitives: { shape: unknown; holes?: unknown[] }[] } } }).path.shapePath.shapePrimitives;
  if (primitives.length !== 1) return;
  const [primitive] = primitives;
  const shape = primitive!.shape as Polygon;
  // A transform (the context's, usually none) moves the centre with the outline, so the fan still fits.
  if (shape.type !== 'polygon' || (primitive!.holes?.length ?? 0) > 0) return;
  (shape as unknown as FanShape).type = FAN_TYPE;
  (shape as unknown as FanShape).fanCentre = { x: cx, y: cy };
}
