import { Graphics } from 'pixi.js';
import type { ThrustPathPoint } from '../../sim/world/thrustPath';
import { planStepColor } from './planColors';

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
  /** A plan step's own color (2026-12-18); none for the path's color. */
  readonly color?: number;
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

/**
 * The part [t0, t1] of the line from (x0, y0) to (x1, y1) inside the view grown by `marginPx` (Liang–Barsky), or null when none is
 * (2026-12-18: a path seen from close in can run millions of pixels off the screen, and only the part on it is drawn).
 */
export function clipToView(x0: number, y0: number, x1: number, y1: number, view: MapViewport, marginPx: number): { t0: number; t1: number } | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, x0 + marginPx],
    [dx, view.width + marginPx - x0],
    [-dy, y0 + marginPx],
    [dy, view.height + marginPx - y0],
  ];
  for (const [p, q] of edges) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return null;
      if (t < t1) t1 = t;
    }
  }
  return t1 > t0 ? { t0, t1 } : null;
}

/**
 * Splits a thrust path into dashed screen segments, carrying phase across vertices and breaking on bodyId change. Only the parts in
 * the view are walked dash by dash; the rest moves the dash phase on in one step (2026-12-18, the user: "extremely low fps when zoomed
 * in on tempest with the burn planned"). A point's plan step picks its segment's color.
 */
export function buildDashedSegments(
  points: readonly ThrustPathPoint[],
  toScreen: MapScreenProjector,
  options: ThrustPathDrawOptions = {},
): ScreenSegment[] {
  if (points.length < 2) return [];
  const dashPx = Math.max(1, options.dashPx ?? DEFAULT_DASH_PX);
  const gapPx = Math.max(1, options.gapPx ?? DEFAULT_GAP_PX);
  const periodPx = dashPx + gapPx;
  const view = options.view;
  const marginPx = options.marginPx ?? DEFAULT_MARGIN_PX;

  const segments: ScreenSegment[] = [];
  let prevPoint = points[0]!;
  let prevScreen = toScreen(prevPoint.bodyId, prevPoint.x, prevPoint.y);
  // Where along a dash and its gap the line is (0 to periodPx; a dash below dashPx).
  let phase = 0;

  for (let i = 1; i < points.length; i += 1) {
    const point = points[i]!;
    const screen = toScreen(point.bodyId, point.x, point.y);

    if (point.bodyId !== prevPoint.bodyId) {
      prevPoint = point;
      prevScreen = screen;
      phase = 0;
      continue;
    }

    const dx = screen.x - prevScreen.x;
    const dy = screen.y - prevScreen.y;
    const len = Math.hypot(dx, dy);

    if (len > 1e-6 && Number.isFinite(len)) {
      const ux = dx / len;
      const uy = dy / len;
      const clip = view ? clipToView(prevScreen.x, prevScreen.y, screen.x, screen.y, view, marginPx) : { t0: 0, t1: 1 };
      const color = point.step !== undefined ? planStepColor(point.step) : undefined;
      if (clip) {
        let offset = clip.t0 * len;
        const stop = clip.t1 * len;
        phase = (phase + offset) % periodPx;
        while (offset < stop - 1e-6) {
          const drawing = phase < dashPx;
          const take = Math.min((drawing ? dashPx : periodPx) - phase, stop - offset);
          if (drawing) {
            const x0 = prevScreen.x + ux * offset;
            const y0 = prevScreen.y + uy * offset;
            const x1 = prevScreen.x + ux * (offset + take);
            const y1 = prevScreen.y + uy * (offset + take);
            segments.push(color === undefined ? { x0, y0, x1, y1 } : { x0, y0, x1, y1, color });
          }
          offset += take;
          phase += take;
          if (phase >= periodPx - 1e-6) phase = 0;
        }
        phase = (phase + (len - stop)) % periodPx;
      } else {
        phase = (phase + len) % periodPx;
      }
    }

    prevPoint = point;
    prevScreen = screen;
  }

  return segments;
}

/** Draws the thrust path as a dashed line on `graphics`: orange, or each plan step in its own color. */
export function drawThrustPath(
  graphics: Graphics,
  points: readonly ThrustPathPoint[],
  toScreen: MapScreenProjector,
  options: ThrustPathDrawOptions = {},
): void {
  graphics.clear();
  const segments = buildDashedSegments(points, toScreen, options);
  if (segments.length === 0) return;
  const base = options.color ?? DEFAULT_COLOR;
  const byColor = new Map<number, ScreenSegment[]>();
  for (const seg of segments) {
    const color = seg.color ?? base;
    const list = byColor.get(color);
    if (list) list.push(seg);
    else byColor.set(color, [seg]);
  }
  for (const [color, list] of byColor) {
    graphics.beginPath();
    let lastX = Number.NaN;
    let lastY = Number.NaN;
    for (const seg of list) {
      if (seg.x0 !== lastX || seg.y0 !== lastY) graphics.moveTo(seg.x0, seg.y0);
      graphics.lineTo(seg.x1, seg.y1);
      lastX = seg.x1;
      lastY = seg.y1;
    }
    graphics.stroke({ width: options.widthPx ?? DEFAULT_WIDTH_PX, color, alpha: options.alpha ?? DEFAULT_ALPHA });
  }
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
 * "highlight ... each step with flip and burn"): a line from a point to the next is lit when the next point is. Each run keeps to one
 * plan step (its color) and to the view (lines clipped to it, 2026-12-18).
 */
export function buildLitRuns(points: readonly ThrustPathPoint[], toScreen: MapScreenProjector, view?: MapViewport, marginPx = DEFAULT_MARGIN_PX): { x: number; y: number }[][] {
  return buildColoredLitRuns(points, toScreen, view, marginPx).map((run) => run.points);
}

/** The lit runs, each with its plan step's color (none when the point has no step). */
export function buildColoredLitRuns(
  points: readonly ThrustPathPoint[],
  toScreen: MapScreenProjector,
  view?: MapViewport,
  marginPx = DEFAULT_MARGIN_PX,
): { points: { x: number; y: number }[]; color: number | undefined }[] {
  const runs: { points: { x: number; y: number }[]; color: number | undefined }[] = [];
  let run: { x: number; y: number }[] | null = null;
  let runStep: number | undefined;
  let prevScreen: { x: number; y: number } | null = null;
  for (let i = 1; i < points.length; i += 1) {
    const point = points[i]!;
    const prev = points[i - 1]!;
    const from = prevScreen ?? toScreen(prev.bodyId, prev.x, prev.y);
    const to = toScreen(point.bodyId, point.x, point.y);
    prevScreen = to;
    if (!point.lit || prev.bodyId !== point.bodyId || !Number.isFinite(to.x + to.y + from.x + from.y)) {
      run = null;
      continue;
    }
    const clip = view ? clipToView(from.x, from.y, to.x, to.y, view, marginPx) : { t0: 0, t1: 1 };
    if (!clip) {
      run = null;
      continue;
    }
    const a = { x: from.x + (to.x - from.x) * clip.t0, y: from.y + (to.y - from.y) * clip.t0 };
    const b = { x: from.x + (to.x - from.x) * clip.t1, y: from.y + (to.y - from.y) * clip.t1 };
    if (!run || clip.t0 > 0 || runStep !== point.step) {
      run = [a];
      runStep = point.step;
      runs.push({ points: run, color: point.step !== undefined ? planStepColor(point.step) : undefined });
    }
    run.push(b);
    if (clip.t1 < 1) run = null;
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
      const runs = buildColoredLitRuns(points, toScreen, view);
      if (runs.length === 0) return;
      const base = style.color ?? 0xffc04a;
      const byColor = new Map<number, { x: number; y: number }[][]>();
      for (const run of runs) {
        const color = run.color ?? base;
        const list = byColor.get(color);
        if (list) list.push(run.points);
        else byColor.set(color, [run.points]);
      }
      for (const [color, list] of byColor) {
        graphics.beginPath();
        for (const run of list) {
          graphics.moveTo(run[0]!.x, run[0]!.y);
          for (let i = 1; i < run.length; i += 1) graphics.lineTo(run[i]!.x, run[i]!.y);
        }
        graphics.stroke({ width: style.widthPx ?? 3.5, color, alpha: style.alpha ?? 0.95, cap: 'round', join: 'round' });
      }
    },
    clear() {
      graphics.clear();
    },
    destroy() {
      graphics.destroy();
    },
  };
}
