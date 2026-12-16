/**
 * When a vessel zoomed far out gives way to its arrow marker (2026-12-16, the user: "make the ship disappear when zooming out
 * depending on its size … much later … so I can zoom more for all sizes"). The vessel's drawn size counts, an open parachute
 * included, so a big ship or one under its canopy stays drawn longer; the two cross-fade over a short band, with no pop.
 * Was: the hull alone, switched at 14 px.
 */

/** Below this many pixels across, only the marker shows. */
export const MARKER_ONLY_PX = 3;
/** Above this many pixels, only the vessel shows. */
export const VESSEL_ONLY_PX = 6;

/** The vessel's drawn extent in metres: its height, or its parachute's reach when that is longer. */
export function drawnExtentM(heightM: number, parachute: { readonly dragAreaM2: number; readonly open: number } | null): number {
  if (!parachute || parachute.open <= 0) return heightM;
  // The canopy's radius as drawn (Cd·A = 1.5 π r²), its lines about 1.6 r, the dome above them.
  const radiusM = Math.sqrt(parachute.dragAreaM2 / (1.5 * Math.PI));
  const open = Math.min(1, parachute.open);
  return Math.max(heightM + radiusM * 2.2 * open, 2 * radiusM * open);
}

/** How much of the vessel shows (0 to 1) for a drawn extent of `extentPx` pixels; the marker gets the rest. */
export function vesselShown(extentPx: number): number {
  const t = (extentPx - MARKER_ONLY_PX) / (VESSEL_ONLY_PX - MARKER_ONLY_PX);
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}
