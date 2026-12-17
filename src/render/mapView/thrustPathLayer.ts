import { Graphics } from 'pixi.js';
import type { ThrustPathPoint } from '../../sim/world/thrustPath';

export type MapScreenProjector = (bodyId: string, x: number, y: number) => { readonly x: number; readonly y: number };

export interface MapViewport {
  readonly width: number;
  readonly height: number;
}

export interface ThrustPathStyle {
  readonly color?: number;
  readonly alpha?: number;
  readonly widthPx?: number;
  readonly dashPx?: number;
  readonly gapPx?: number;
}

export interface ThrustPathDrawOptions extends ThrustPathStyle {
  readonly view?: MapViewport;
  readonly marginPx?: number;
}

export interface ScreenSegment {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface ThrustPathLayer {
  readonly graphics: Graphics;
  update(points: readonly ThrustPathPoint[], toScreen: MapScreenProjector, view?: MapViewport): void;
  clear(): void;
  destroy(): void;
}

const DEFAULT_COLOR = 0xff8c32;
const DEFAULT_ALPHA = 0.9;
const DEFAULT_WIDTH_PX = 2;
const DEFAULT_DASH_PX = 8;
const DEFAULT_GAP_PX = 6;
const DEFAULT_MARGIN_PX = 40;

const inView = (x0: number, y0: number, x1: number, y1: number, view: MapViewport, marginPx: number): boolean =>
  Math.max(x0, x1) + marginPx >= 0 &&
  Math.min(x0, x1) - marginPx <= view.width &&
  Math.max(y0, y1) + marginPx >= 0 &&
  Math.min(y0, y1) - marginPx <= view.height;

/** Splits a thrust path into dashed screen segments, carrying phase across vertices and breaking on bodyId change. */
export function buildDashedSegments(
  points: readonly ThrustPathPoint[],
  toScreen: MapScreenProjector,
  options: ThrustPathDrawOptions = {},
): ScreenSegment[] {
  if (points.length < 2) return [];
  const dashPx = Math.max(1, options.dashPx ?? DEFAULT_DASH_PX);
  const gapPx = Math.max(1, options.gapPx ?? DEFAULT_GAP_PX);
  const view = options.view;
  const marginPx = options.marginPx ?? DEFAULT_MARGIN_PX;

  const segments: ScreenSegment[] = [];
  let prevPoint = points[0]!;
  let prevScreen = toScreen(prevPoint.bodyId, prevPoint.x, prevPoint.y);
  let drawing = true;
  let remainingPx = dashPx;

  for (let i = 1; i < points.length; i += 1) {
    const point = points[i]!;
    const screen = toScreen(point.bodyId, point.x, point.y);

    if (point.bodyId !== prevPoint.bodyId) {
      prevPoint = point;
      prevScreen = screen;
      drawing = true;
      remainingPx = dashPx;
      continue;
    }

    const dx = screen.x - prevScreen.x;
    const dy = screen.y - prevScreen.y;
    const len = Math.hypot(dx, dy);

    if (len > 1e-6) {
      const ux = dx / len;
      const uy = dy / len;
      let offset = 0;

      while (offset < len - 1e-6) {
        const take = Math.min(remainingPx, len - offset);
        if (drawing) {
          const x0 = prevScreen.x + ux * offset;
          const y0 = prevScreen.y + uy * offset;
          const x1 = prevScreen.x + ux * (offset + take);
          const y1 = prevScreen.y + uy * (offset + take);
          if (!view || inView(x0, y0, x1, y1, view, marginPx)) {
            segments.push({ x0, y0, x1, y1 });
          }
        }
        offset += take;
        remainingPx -= take;
        if (remainingPx <= 1e-6) {
          drawing = !drawing;
          remainingPx = drawing ? dashPx : gapPx;
        }
      }
    }

    prevPoint = point;
    prevScreen = screen;
  }

  return segments;
}

/** Draws the thrust path as a dashed orange line on `graphics`. */
export function drawThrustPath(
  graphics: Graphics,
  points: readonly ThrustPathPoint[],
  toScreen: MapScreenProjector,
  options: ThrustPathDrawOptions = {},
): void {
  graphics.clear();
  const segments = buildDashedSegments(points, toScreen, options);
  if (segments.length === 0) return;

  let lastX = Number.NaN;
  let lastY = Number.NaN;
  for (const seg of segments) {
    if (seg.x0 !== lastX || seg.y0 !== lastY) graphics.moveTo(seg.x0, seg.y0);
    graphics.lineTo(seg.x1, seg.y1);
    lastX = seg.x1;
    lastY = seg.y1;
  }

  graphics.stroke({
    width: options.widthPx ?? DEFAULT_WIDTH_PX,
    color: options.color ?? DEFAULT_COLOR,
    alpha: options.alpha ?? DEFAULT_ALPHA,
  });
}

/** Stateful PixiJS 8 layer wrapper for the map view's thrust path. */
export function createThrustPathLayer(style: ThrustPathStyle = {}): ThrustPathLayer {
  const graphics = new Graphics();
  return {
    graphics,
    update(points, toScreen, view) {
      drawThrustPath(graphics, points, toScreen, view ? { ...style, view } : style);
    },
    clear() {
      graphics.clear();
    },
    destroy() {
      graphics.destroy();
    },
  };
}

/**
 * The parts of a burn program's path where the engine runs (points marked `lit`), as solid screen polylines (2026-12-17, the user:
 * "highlight ... each step with flip and burn"): a line from a point to the next is lit when the next point is.
 */
export function buildLitRuns(points: readonly ThrustPathPoint[], toScreen: MapScreenProjector, view?: MapViewport, marginPx = DEFAULT_MARGIN_PX): { x: number; y: number }[][] {
  const runs: { x: number; y: number }[][] = [];
  let run: { x: number; y: number }[] | null = null;
  for (let i = 1; i < points.length; i += 1) {
    const point = points[i]!;
    const prev = points[i - 1]!;
    if (!point.lit || prev.bodyId !== point.bodyId) {
      run = null;
      continue;
    }
    const to = toScreen(point.bodyId, point.x, point.y);
    if (!run) {
      const from = toScreen(prev.bodyId, prev.x, prev.y);
      if (view && !inView(from.x, from.y, to.x, to.y, view, marginPx)) continue;
      run = [from];
      runs.push(run);
    } else if (view && !inView(run[run.length - 1]!.x, run[run.length - 1]!.y, to.x, to.y, view, marginPx)) {
      run = null;
      continue;
    }
    run.push(to);
  }
  return runs;
}

/** A solid bright line over the dashed path where the engine runs. */
export function createLitPathLayer(style: { color?: number; alpha?: number; widthPx?: number } = {}): ThrustPathLayer {
  const graphics = new Graphics();
  return {
    graphics,
    update(points, toScreen, view) {
      graphics.clear();
      const runs = buildLitRuns(points, toScreen, view);
      if (runs.length === 0) return;
      for (const run of runs) {
        graphics.moveTo(run[0]!.x, run[0]!.y);
        for (let i = 1; i < run.length; i += 1) graphics.lineTo(run[i]!.x, run[i]!.y);
      }
      graphics.stroke({ width: style.widthPx ?? 3.5, color: style.color ?? 0xffc04a, alpha: style.alpha ?? 0.95, cap: 'round', join: 'round' });
    },
    clear() {
      graphics.clear();
    },
    destroy() {
      graphics.destroy();
    },
  };
}
