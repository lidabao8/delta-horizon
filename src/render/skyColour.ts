/**
 * The sky's colour and opacity as a continuous function of air density (0 in space, 1 at the surface), used by the flight
 * view's sky strip. The map's atmosphere ring uses the same body colours (`skyLowColor` at the surface), so the two views
 * agree. Pure numbers, no renderer.
 */

/** The colour mix runs on density to this power: below 0.5, so the blue lingers higher up than a square root would hold it (0.3: still 53% of the surface colour at 12 km over Cradle). */
export const SKY_MIX_EXPONENT = 0.3;
/** How fast the sky's opacity (and so the stars coming through) follows density. */
export const SKY_OPACITY_RATE = 5;

/** 1 is the colour at the surface, 0 the colour at the top. Continuous and monotonic in density. */
export function skyMix(density: number): number {
  return Math.min(1, Math.max(0, density)) ** SKY_MIX_EXPONENT;
}

/** How opaque the sky is: 0 in space (the stars show) to nearly 1 in thick air. */
export function skyOpacity(density: number): number {
  return 1 - Math.exp(-SKY_OPACITY_RATE * Math.min(1, Math.max(0, density)) ** 0.4);
}

export type Rgb = readonly [number, number, number];

export const rgbOf = (color: number): Rgb => [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];

/** The colour of the sky at a density, between the body's high and low colours (floating point, 0–255 per channel). */
export function skyRgb(density: number, lowColor: number, highColor: number): Rgb {
  const mix = skyMix(density);
  const low = rgbOf(lowColor);
  const high = rgbOf(highColor);
  return [high[0] + (low[0] - high[0]) * mix, high[1] + (low[1] - high[1]) * mix, high[2] + (low[2] - high[2]) * mix];
}

/** One translucent ring of the map's atmosphere: filled out to `altitudeM` above the surface. */
export interface AtmosphereRing {
  readonly altitudeM: number;
  readonly color: number;
  readonly alpha: number;
}

/**
 * The map's atmosphere as a few stacked discs, outermost first, coloured by the same curve as the flight sky. Drawn on
 * top of each other, the surface-hugging disc ends up the strongest and the thin air at the top the faintest.
 */
export function atmosphereRings(topAltitudeM: number, scaleHeightM: number, lowColor: number, highColor: number, count = 6): AtmosphereRing[] {
  const rings: AtmosphereRing[] = [];
  for (let i = 0; i < count; i += 1) {
    // Rings sit at equal steps in log density, so the visible steps are even.
    const fraction = 1 - i / count;
    const altitudeM = topAltitudeM * fraction * fraction;
    const density = Math.exp(-altitudeM / scaleHeightM);
    const [r, g, b] = skyRgb(density, lowColor, highColor);
    rings.push({ altitudeM, color: (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b), alpha: 0.14 * skyOpacity(density) });
  }
  return rings;
}
