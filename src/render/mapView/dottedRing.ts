import type { MapViewport, ScreenSegment } from './thrustPathLayer';

export interface DottedRingStyle {
  readonly dotPx?: number;
  readonly gapPx?: number;
  readonly marginPx?: number;
}

const DEFAULT_DOT_PX = 3;
const DEFAULT_GAP_PX = 5;
const DEFAULT_MARGIN_PX = 8;

/**
 * A circle on screen as short dots with gaps (the map's sphere-of-influence ring, 2026-12-12). Only the dots near the
 * screen are returned, so a ring several screens across stays cheap to draw.
 */
export function dottedRingSegments(cx: number, cy: number, radiusPx: number, view: MapViewport, style: DottedRingStyle = {}): ScreenSegment[] {
  if (!(radiusPx > 0)) return [];
  const dotPx = Math.max(0.5, style.dotPx ?? DEFAULT_DOT_PX);
  const gapPx = Math.max(0.5, style.gapPx ?? DEFAULT_GAP_PX);
  const marginPx = style.marginPx ?? DEFAULT_MARGIN_PX;
  const circumference = 2 * Math.PI * radiusPx;
  // A whole number of dot-and-gap steps, so the ring closes without a long or short dot.
  const steps = Math.max(4, Math.round(circumference / (dotPx + gapPx)));
  const step = (2 * Math.PI) / steps;
  const dotAngle = step * (dotPx / (dotPx + gapPx));
  const segments: ScreenSegment[] = [];
  for (let i = 0; i < steps; i += 1) {
    const a0 = i * step;
    const a1 = a0 + dotAngle;
    const x0 = cx + radiusPx * Math.cos(a0);
    const y0 = cy + radiusPx * Math.sin(a0);
    if (x0 < -marginPx || x0 > view.width + marginPx || y0 < -marginPx || y0 > view.height + marginPx) continue;
    segments.push({ x0, y0, x1: cx + radiusPx * Math.cos(a1), y1: cy + radiusPx * Math.sin(a1) });
  }
  return segments;
}
