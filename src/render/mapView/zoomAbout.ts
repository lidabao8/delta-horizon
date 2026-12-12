import type { Vec2 } from '../../sim/math/vec2';

/**
 * How far (m, y up) to move the map's view centre so the world point under a screen offset from the centre
 * (px, y down) stays under it when the zoom (px per m) changes. Within `deadZonePx` of the centre it does not move.
 */
export function panForZoomAbout(offsetXPx: number, offsetYPx: number, zoomBefore: number, zoomAfter: number, deadZonePx = 0): Vec2 {
  if (Math.hypot(offsetXPx, offsetYPx) <= deadZonePx || zoomBefore === zoomAfter) return { x: 0, y: 0 };
  const k = 1 / zoomBefore - 1 / zoomAfter;
  return { x: offsetXPx * k, y: -offsetYPx * k };
}
