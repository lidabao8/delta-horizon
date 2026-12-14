import type { Graphics } from 'pixi.js';
import { boxPolygon, clipToConvex, type ClipBox } from '../patternClip';

/**
 * 2026-12-13 speed pass: a world drawn whole on the map while far bigger than the screen (zoomed far in on its centre) has
 * outlines hundreds of thousands of pixels across, of which only the screen's piece can be seen. This Graphics cuts each
 * outline filled with a plain colour to a box a little bigger than the screen first, and skips one wholly outside it, so
 * the same pixels show from far smaller shapes. Gradient and texture fills, strokes and everything else pass straight through.
 */
export function boxClipFills(g: Graphics, box: ClipBox): Graphics {
  const clip = boxPolygon(box);
  let pending: { points: number[]; close: boolean | undefined } | null = null;
  const flush = () => {
    if (pending) g.poly(pending.points, pending.close);
    pending = null;
  };
  const proxy: Graphics = new Proxy(g, {
    get(target, key) {
      if (key === 'poly') {
        return (points: unknown, close?: boolean) => {
          flush();
          if (Array.isArray(points) && typeof points[0] === 'number') pending = { points: points as number[], close };
          else target.poly(points as number[], close);
          return proxy;
        };
      }
      if (key === 'fill') {
        return (...args: Parameters<Graphics['fill']>) => {
          const shape = pending;
          pending = null;
          if (shape && plainColour(args[0])) {
            const cut = cutToBox(shape.points, box, clip);
            if (cut === null) return proxy;
            target.poly(cut, shape.close);
          } else if (shape) {
            target.poly(shape.points, shape.close);
          }
          target.fill(...args);
          return proxy;
        };
      }
      flush();
      const value = Reflect.get(target, key, target) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        flush();
        const out = (value as (...a: unknown[]) => unknown).apply(target, args);
        return out === target ? proxy : out;
      };
    },
  });
  return proxy;
}

/** A fill of one flat colour (a number, or only a colour and an alpha): cutting it to the box changes no pixel. */
function plainColour(style: unknown): boolean {
  if (typeof style === 'number') return true;
  if (!style || typeof style !== 'object' || Object.getPrototypeOf(style) !== Object.prototype) return false;
  return Object.keys(style).every((k) => k === 'color' || k === 'alpha');
}

/** The outline inside the box: itself when wholly inside, null when nothing is left. */
export function cutToBox(points: readonly number[], box: ClipBox, clip: readonly number[] = boxPolygon(box)): number[] | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i]!;
    const y = points[i + 1]!;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x0 >= box.x0 && x1 <= box.x1 && y0 >= box.y0 && y1 <= box.y1) return points as number[];
  if (x1 < box.x0 || x0 > box.x1 || y1 < box.y0 || y0 > box.y1) return null;
  const cut = clipToConvex(points, clip);
  return cut.length >= 6 ? cut : null;
}
