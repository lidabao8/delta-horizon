/** Minimal PixiJS Graphics surface used by the gas giant map renderer, kept narrow for unit tests. */
export interface MapGraphics {
  circle(x: number, y: number, radius: number): MapGraphics;
  poly(points: number[]): MapGraphics;
  fill(style: number | { color: number; alpha?: number }): MapGraphics;
  stroke(style: { width: number; color: number; alpha?: number }): MapGraphics;
}

/** One concentric band of a planetary ring system, measured in multiples of the planet's radius. */
export interface MapRingBand {
  readonly innerRatio: number;
  readonly outerRatio: number;
  readonly color: number;
  readonly alpha: number;
}

/** Concentric rings drawn in the 2D orbital plane around a body (Titanus). */
export interface MapRings {
  readonly innerRatio: number;
  readonly outerRatio: number;
  readonly bands: readonly MapRingBand[];
}

/** Titanus's ring system: faint inner C-ring, bright B-ring, Cassini-style gap, outer A-ring and F-ringlet, all clear of the 600 km atmosphere (1.143 R). */
export const TITANUS_RINGS: MapRings = {
  innerRatio: 1.28,
  outerRatio: 2.32,
  bands: [
    { innerRatio: 1.28, outerRatio: 1.48, color: 0x9c8964, alpha: 0.18 },
    { innerRatio: 1.48, outerRatio: 1.72, color: 0xe6d6a6, alpha: 0.46 },
    { innerRatio: 1.72, outerRatio: 1.88, color: 0xf6ecd0, alpha: 0.54 },
    { innerRatio: 1.97, outerRatio: 2.24, color: 0xd9c58f, alpha: 0.36 },
    { innerRatio: 2.28, outerRatio: 2.32, color: 0xe6d6a6, alpha: 0.22 },
  ],
};

export interface GasGiantPalette {
  readonly baseColor: number;
  readonly beltColor: number;
  readonly zoneColor: number;
  readonly hazeColor: number;
}

export interface GasGiantBand {
  readonly v0: number;
  readonly v1: number;
  readonly color: number;
  readonly alpha: number;
  readonly waveAmp: number;
  readonly waveFreq: number;
  readonly wavePhase: number;
}

export interface GasGiantStorm {
  readonly u: number;
  readonly v: number;
  readonly rx: number;
  readonly ry: number;
  readonly color: number;
}

export interface GasGiantStyle {
  readonly tiltRad: number;
  readonly bands: readonly GasGiantBand[];
  readonly storm: GasGiantStorm | null;
}

const TWO_PI = 2 * Math.PI;
const SMALL_RING_PX = 8;

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Linearly blends two 24-bit RGB colors. */
export function mixColor(a: number, b: number, t: number): number {
  const f = clamp(t, 0, 1);
  const r = Math.round(((a >> 16) & 0xff) * (1 - f) + ((b >> 16) & 0xff) * f);
  const g = Math.round(((a >> 8) & 0xff) * (1 - f) + ((b >> 8) & 0xff) * f);
  const bl = Math.round((a & 0xff) * (1 - f) + (b & 0xff) * f);
  return (r << 16) | (g << 8) | bl;
}

/** Scales a 24-bit RGB color's brightness by `factor`. */
export function darkenColor(color: number, factor: number): number {
  return mixColor(0x000000, color, factor);
}

/** Deterministic cloud-band layout for a gas giant, keyed off its id and appearance colors. */
export function buildGasGiantStyle(id: string, palette: GasGiantPalette): GasGiantStyle {
  const seed = hashId(id);
  const unit = (shift: number): number => ((seed >>> shift) & 0xff) / 255;
  const tiltSign = (seed & 1) === 0 ? 1 : -1;
  const tiltRad = tiltSign * (0.12 + unit(1) * 0.16);
  const phase = unit(9) * TWO_PI;

  // Normalized latitudes from south (-1) to north (+1), nudged slightly per body so each giant has its own rhythm.
  const nudge = (unit(17) - 0.5) * 0.06;
  const edges = [-1, -0.76, -0.52 + nudge, -0.26 + nudge * 0.5, -0.06, 0.16 + nudge * 0.5, 0.44 + nudge, 0.76, 1];
  const polar = mixColor(palette.beltColor, palette.hazeColor, 0.35);
  const deepBelt = darkenColor(palette.beltColor, 0.88);
  const midBand = mixColor(palette.baseColor, palette.beltColor, 0.45);
  const brightZone = mixColor(palette.zoneColor, palette.baseColor, 0.25);
  const bandColors = [
    polar,
    brightZone,
    deepBelt,
    palette.zoneColor,
    palette.baseColor,
    midBand,
    brightZone,
    polar,
  ];
  const bands: GasGiantBand[] = [];
  for (let i = 0; i < edges.length - 1; i += 1) {
    const v0 = edges[i]!;
    const v1 = edges[i + 1]!;
    const height = v1 - v0;
    const isPolar = i === 0 || i === edges.length - 2;
    bands.push({
      v0,
      v1,
      color: bandColors[i] ?? palette.baseColor,
      alpha: isPolar ? 0.85 : 0.92,
      waveAmp: isPolar ? 0.008 : Math.min(0.016, height * 0.14),
      waveFreq: 2 + ((seed + i) % 3),
      wavePhase: phase + i * 1.1,
    });
  }

  // Subtle oval storm nestled in the southern belt on giants selected by their hash.
  const stormV = (edges[2]! + edges[3]!) / 2;
  const storm: GasGiantStorm | null =
    (seed & 3) !== 0
      ? {
          u: (unit(24) - 0.5) * 0.55,
          v: stormV,
          rx: 0.14,
          ry: 0.075,
          color: mixColor(palette.beltColor, palette.zoneColor, 0.35),
        }
      : null;

  return { tiltRad, bands, storm };
}

/**
 * Builds a closed polygon for one latitude band, clipped strictly inside the planet circle of radius `radiusPx`.
 * Returns flat `[x0, y0, x1, y1, ...]` screen coordinates.
 */
export function bandPolygon(
  cx: number,
  cy: number,
  radiusPx: number,
  tiltRad: number,
  band: GasGiantBand,
  arcSteps = 10,
  waveSteps = 14,
): number[] {
  const v0 = clamp(band.v0, -1, 1);
  const v1 = clamp(band.v1, -1, 1);
  if (v1 <= v0 || radiusPx <= 0) return [];
  const a0 = Math.asin(v0);
  const a1 = Math.asin(v1);
  const amp = Math.min(Math.abs(band.waveAmp), (v1 - v0) * 0.25);
  const cosT = Math.cos(tiltRad);
  const sinT = Math.sin(tiltRad);
  const points: number[] = [];
  const pushLocal = (x: number, y: number): void => {
    points.push(cx + (x * cosT - y * sinT) * radiusPx, cy + (x * sinT + y * cosT) * radiusPx);
  };

  // Right circular arc from v0 up to v1.
  for (let i = 0; i <= arcSteps; i += 1) {
    const a = a0 + (a1 - a0) * (i / arcSteps);
    pushLocal(Math.cos(a), Math.sin(a));
  }
  // Top wavy chord from right to left (omitted at the north pole).
  if (1 - v1 > 1e-6 && waveSteps > 1) {
    const halfW = Math.cos(a1);
    for (let i = 1; i < waveSteps; i += 1) {
      const u = 1 - (2 * i) / waveSteps;
      const x = u * halfW;
      const yMax = Math.sqrt(Math.max(0, 1 - x * x));
      const wave = amp * Math.sin(band.waveFreq * Math.PI * u + band.wavePhase + 1.3) * (1 - u * u);
      pushLocal(x, clamp(v1 + wave, -yMax, yMax));
    }
  }
  // Left circular arc from v1 down to v0.
  const b1 = Math.PI - a1;
  const b0 = Math.PI - a0;
  for (let i = 0; i <= arcSteps; i += 1) {
    const b = b1 + (b0 - b1) * (i / arcSteps);
    pushLocal(Math.cos(b), Math.sin(b));
  }
  // Bottom wavy chord from left to right (omitted at the south pole).
  if (v0 + 1 > 1e-6 && waveSteps > 1) {
    const halfW = Math.cos(a0);
    for (let i = 1; i < waveSteps; i += 1) {
      const u = -1 + (2 * i) / waveSteps;
      const x = u * halfW;
      const yMax = Math.sqrt(Math.max(0, 1 - x * x));
      const wave = amp * Math.sin(band.waveFreq * Math.PI * u + band.wavePhase) * (1 - u * u);
      pushLocal(x, clamp(v0 + wave, -yMax, yMax));
    }
  }
  return points;
}

/** Draws a gas giant's banded cloud disc onto `g`, before the map's day/night shadow is overlaid. */
export function drawGasGiantDisc(
  g: MapGraphics,
  id: string,
  cx: number,
  cy: number,
  radiusPx: number,
  palette: GasGiantPalette,
): void {
  g.circle(cx, cy, radiusPx).fill(palette.baseColor);
  if (radiusPx < 4) return;
  const style = buildGasGiantStyle(id, palette);
  const arcSteps = radiusPx < 14 ? 5 : Math.min(20, Math.max(8, Math.round(radiusPx * 0.15)));
  const waveSteps = radiusPx < 14 ? 1 : 14;
  for (const band of style.bands) {
    const poly = bandPolygon(cx, cy, radiusPx, style.tiltRad, band, arcSteps, waveSteps);
    if (poly.length >= 6) g.poly(poly).fill({ color: band.color, alpha: band.alpha });
  }
  if (style.storm && radiusPx >= 18) {
    const { u, v, rx, ry, color } = style.storm;
    const cosT = Math.cos(style.tiltRad);
    const sinT = Math.sin(style.tiltRad);
    const oval: number[] = [];
    const steps = 16;
    for (let i = 0; i < steps; i += 1) {
      const a = (i / steps) * TWO_PI;
      let lx = u + rx * Math.cos(a);
      let ly = v + ry * Math.sin(a);
      const r = Math.hypot(lx, ly);
      if (r > 0.96) {
        lx *= 0.96 / r;
        ly *= 0.96 / r;
      }
      oval.push(cx + (lx * cosT - ly * sinT) * radiusPx, cy + (lx * sinT + ly * cosT) * radiusPx);
    }
    g.poly(oval).fill({ color, alpha: 0.7 });
  }
  // Soft atmospheric rim so the cloud tops feel curved rather than hard-cut.
  if (radiusPx >= 10) {
    g.circle(cx, cy, radiusPx - 0.5).stroke({ width: Math.min(2.5, radiusPx * 0.08), color: palette.hazeColor, alpha: 0.22 });
  }
}

/** Half-angle (radians) of a planet's cylindrical shadow cast onto a concentric ring at `radiusRatio` × R. */
export function ringShadowHalfAngle(radiusRatio: number): number {
  return radiusRatio <= 1 ? Math.PI / 2 : Math.asin(1 / radiusRatio);
}

/**
 * Builds a closed annular sector polygon in screen coordinates (y-down) from world angles (y-up).
 * The outer edge runs `outerStartRad -> outerEndRad` and the inner edge returns `innerEndRad -> innerStartRad`.
 */
export function ringArcPolygon(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  outerStartRad: number,
  outerEndRad: number,
  innerStartRad: number,
  innerEndRad: number,
  steps: number,
): number[] {
  const n = Math.max(2, steps);
  const points: number[] = [];
  for (let i = 0; i <= n; i += 1) {
    const a = outerStartRad + (outerEndRad - outerStartRad) * (i / n);
    points.push(cx + rOut * Math.cos(a), cy - rOut * Math.sin(a));
  }
  for (let i = 0; i <= n; i += 1) {
    const a = innerEndRad + (innerStartRad - innerEndRad) * (i / n);
    points.push(cx + rIn * Math.cos(a), cy - rIn * Math.sin(a));
  }
  return points;
}

/** Draws concentric planetary rings in the 2D orbital plane, with the planet's shadow cast away from the star. */
export function drawPlanetRings(
  g: MapGraphics,
  cx: number,
  cy: number,
  radiusPx: number,
  rings: MapRings,
  sunRad: number | null,
): void {
  if (radiusPx <= 0 || rings.bands.length === 0) return;
  if (radiusPx < SMALL_RING_PX) {
    const rIn = rings.innerRatio * radiusPx;
    const rOut = rings.outerRatio * radiusPx;
    const representative = rings.bands[Math.floor(rings.bands.length / 2)]!;
    g.circle(cx, cy, (rIn + rOut) / 2).stroke({
      width: Math.max(1.2, rOut - rIn),
      color: representative.color,
      alpha: 0.42,
    });
    return;
  }

  for (const band of rings.bands) {
    const rIn = band.innerRatio * radiusPx;
    const rOut = band.outerRatio * radiusPx;
    if (rOut <= rIn) continue;
    if (sunRad === null) {
      g.circle(cx, cy, (rIn + rOut) / 2).stroke({ width: Math.max(0.8, rOut - rIn), color: band.color, alpha: band.alpha });
      continue;
    }
    const shadowRad = sunRad + Math.PI;
    const dIn = ringShadowHalfAngle(band.innerRatio);
    const dOut = ringShadowHalfAngle(band.outerRatio);
    const fullSteps = Math.max(36, Math.min(240, Math.round(rOut * 0.35)));
    const litSpan = TWO_PI - 2 * dOut;
    const litSteps = Math.max(16, Math.round((litSpan / TWO_PI) * fullSteps));
    const shadowSteps = Math.max(6, Math.round(((2 * dOut) / TWO_PI) * fullSteps));

    const litPoly = ringArcPolygon(
      cx,
      cy,
      rIn,
      rOut,
      shadowRad + dOut,
      shadowRad + TWO_PI - dOut,
      shadowRad + dIn,
      shadowRad + TWO_PI - dIn,
      litSteps,
    );
    g.poly(litPoly).fill({ color: band.color, alpha: band.alpha });

    const shadowPoly = ringArcPolygon(
      cx,
      cy,
      rIn,
      rOut,
      shadowRad - dOut,
      shadowRad + dOut,
      shadowRad - dIn,
      shadowRad + dIn,
      shadowSteps,
    );
    g.poly(shadowPoly).fill({ color: darkenColor(band.color, 0.22), alpha: band.alpha * 0.72 });
  }
}
