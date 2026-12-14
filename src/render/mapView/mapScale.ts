/**
 * Milestone N: the map's three scales, chosen by zoom (px per metre). The star system scale is the map as it always was, down to
 * its old zoom floor; past it the Neighborhood (the nearby stars, light-years apart); past that the galactic disk.
 */
export type MapScale = 'system' | 'neighborhood' | 'galactic';

/** The old zoom floor: the whole of Halcyon's system (Aster's orbit) across a screen. */
export const SYSTEM_FLOOR_ZOOM = 2e-9;
/** Below this the galactic disk takes over: a screen is then about 70 light-years across. */
export const GALACTIC_BELOW_ZOOM = 2e-15;
/** The new zoom floor: the whole disk (about 10,000 light-years at the game's tenth scale) across the screen. */
export const MIN_MAP_ZOOM = 1e-17;
/** Where a click on "You are here" in the galactic disk brings the view back to: a few light-years across. */
export const NEIGHBORHOOD_ZOOM = 2e-14;

export function mapScaleAt(zoom: number): MapScale {
  if (zoom >= SYSTEM_FLOOR_ZOOM) return 'system';
  return zoom >= GALACTIC_BELOW_ZOOM ? 'neighborhood' : 'galactic';
}

/** The short label in the map's corner: "Halcyon system", "Neighborhood" or "Galactic disk". */
export function scaleLabel(scale: MapScale, starName: string | null): string {
  if (scale === 'system') return starName ? `${starName} system` : 'Interstellar space';
  return scale === 'neighborhood' ? 'Neighborhood' : 'Galactic disk';
}
