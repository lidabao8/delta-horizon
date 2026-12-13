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

const smooth01 = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/**
 * 2026-12-13: near the flight view's scale the map zooms about the craft it follows, and farther out about the mouse,
 * blended smoothly between: how much the mouse counts (0 to 1) at a zoom, given the zoom where the map meets the flight view.
 * The craft alone counts from a quarter of that zoom inward; the mouse alone from a thirty-second outward.
 */
export const mouseShare = (zoom: number, craftZoom: number): number => smooth01(Math.log(craftZoom / 4 / zoom) / Math.log(8));

/**
 * How much of the craft's offset from the screen's centre is kept at a zoom (1 to 0): all of it out to a quarter of the
 * meeting zoom, then less and less, so the craft is exactly centred when the map reaches the flight view's scale.
 */
export const craftOffsetShare = (zoom: number, craftZoom: number): number => 1 - smooth01(Math.log((zoom * 4) / craftZoom) / Math.log(4));

/**
 * 2026-12-13: the map's view offset from its focus (m, y up) after one frame of zoom, with no jump between anchors. Toward
 * the screen point `anchorPx` (offset from the centre, px, y down; null: the centre), and, when `craftZoom` is given (the
 * focus is the flown craft, followed), blended toward keeping the craft where it is on screen and easing it to the centre
 * as the zoom nears `craftZoom`. Zooming back out retraces the same path.
 */
export function panAfterZoom(panM: Vec2, zoomBefore: number, zoomAfter: number, anchorPx: Vec2 | null, craftZoom: number | null): Vec2 {
  if (zoomBefore === zoomAfter) return panM;
  const shift = anchorPx ? panForZoomAbout(anchorPx.x, anchorPx.y, zoomBefore, zoomAfter) : { x: 0, y: 0 };
  const byMouse = { x: panM.x + shift.x, y: panM.y + shift.y };
  if (craftZoom === null) return byMouse;
  const before = craftOffsetShare(zoomBefore, craftZoom);
  const after = craftOffsetShare(zoomAfter, craftZoom);
  // Screen offset of the craft, scaled by how much of it is kept; at the meeting zoom and beyond it stays as it is (none).
  const scale = before > 1e-9 ? ((after / before) * zoomBefore) / zoomAfter : zoomBefore / zoomAfter;
  const byCraft = { x: panM.x * scale, y: panM.y * scale };
  const m = mouseShare(zoomAfter, craftZoom);
  return { x: m * byMouse.x + (1 - m) * byCraft.x, y: m * byMouse.y + (1 - m) * byCraft.y };
}
