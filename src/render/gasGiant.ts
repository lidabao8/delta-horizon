import { shade } from './palette';
import type { PlanetFrame, PlanetLook } from './planetShape';
import type { ArcView } from './flightView/arc';

/** Minimal drawing surface shared by PixiJS Graphics and unit-test recorders. */
export interface PolyGraphics {
  poly(points: number[]): { fill(style: number | { color: number; alpha: number }): unknown };
}

export type BandTone = 'cloud' | 'ground' | 'soil' | 'haze' | 'warm' | 'deep';

export interface CloudBandSpec {
  /** Band center across the disc in [-1, 1] (0 is the equator). */
  readonly center: number;
  /** Half-width of the band, in fractions of planet radius. */
  readonly halfWidth: number;
  /** Which palette role to draw from. */
  readonly tone: BandTone;
  /** Opacity over the base disc (0–1). */
  readonly alpha: number;
}

export interface RingBandSpec {
  /** Inner edge, in multiples of the body's cloud-top radius. */
  readonly innerRadii: number;
  /** Outer edge, in multiples of the body's cloud-top radius. */
  readonly outerRadii: number;
  /** Mix from soilColor (0) through groundColor (0.5) to cloudColor (1). */
  readonly brightness: number;
  /** Opacity (0–1). */
  readonly alpha: number;
}

export interface RingLook {
  /** Tilt of the ring plane's major axis (rad). */
  readonly tiltRad: number;
  /** Apparent foreshortening of the ring ellipse (minor / major axis). */
  readonly aspect: number;
  /** Concentric ring bands, inner to outer. */
  readonly bands: readonly RingBandSpec[];
}

export interface StormSpec {
  /** Latitude fraction in [-1, 1]. */
  readonly latitude: number;
  /** Semi-major axis along the band, in radii. */
  readonly rx: number;
  /** Semi-minor axis across the band, in radii. */
  readonly ry: number;
  /** Longitude phase offset (rad). */
  readonly phaseRad: number;
}

export interface GasGiantProfile {
  /** Tilt of the parallel cloud bands across the disc (rad). */
  readonly bandTiltRad: number;
  /** Default crush-floor depth below cloud tops (m) if not passed by caller. */
  readonly defaultFloorDepthM: number;
  /** Parallel cloud bands across the whole disc. */
  readonly bands: readonly CloudBandSpec[];
  /** Optional oval storm drifting along its belt. */
  readonly storm?: StormSpec;
  /** Optional ring system (Titanus). */
  readonly rings?: RingLook;
}

export interface CloudStratum {
  /** Outer depth below cloud tops (m; 0 is cloud tops). */
  readonly outerDepthM: number;
  /** Inner depth below cloud tops (m; Infinity reaches the center). */
  readonly innerDepthM: number;
  /** Fill color. */
  readonly color: number;
}

export type RingHalf = 'back' | 'front';

const TWO_PI = 2 * Math.PI;

export const TITANUS_RINGS: RingLook = {
  tiltRad: 0.24,
  aspect: 0.28,
  bands: [
    // Faint inner C-ring.
    { innerRadii: 1.24, outerRadii: 1.44, brightness: 0.35, alpha: 0.24 },
    // Bright dense B-ring.
    { innerRadii: 1.46, outerRadii: 1.85, brightness: 0.85, alpha: 0.72 },
    // Brighter core inside the B-ring.
    { innerRadii: 1.56, outerRadii: 1.72, brightness: 1.0, alpha: 0.32 },
    // Gap from 1.85 to 1.94, then outer A-ring.
    { innerRadii: 1.94, outerRadii: 2.28, brightness: 0.65, alpha: 0.5 },
  ],
};

const PROFILES: Readonly<Record<string, GasGiantProfile>> = {
  tempest: {
    bandTiltRad: 0.12,
    defaultFloorDepthM: 86_000,
    bands: [
      { center: 0.86, halfWidth: 0.15, tone: 'deep', alpha: 0.68 },
      { center: 0.62, halfWidth: 0.1, tone: 'cloud', alpha: 0.45 },
      { center: 0.44, halfWidth: 0.08, tone: 'soil', alpha: 0.62 },
      { center: 0.26, halfWidth: 0.1, tone: 'warm', alpha: 0.72 },
      { center: 0.03, halfWidth: 0.13, tone: 'cloud', alpha: 0.78 },
      { center: -0.22, halfWidth: 0.12, tone: 'soil', alpha: 0.76 },
      { center: -0.44, halfWidth: 0.09, tone: 'cloud', alpha: 0.52 },
      { center: -0.62, halfWidth: 0.09, tone: 'warm', alpha: 0.56 },
      { center: -0.86, halfWidth: 0.15, tone: 'deep', alpha: 0.7 },
    ],
    storm: { latitude: -0.25, rx: 0.15, ry: 0.065, phaseRad: 0.6 },
  },
  titanus: {
    bandTiltRad: TITANUS_RINGS.tiltRad,
    defaultFloorDepthM: 156_000,
    bands: [
      { center: 0.87, halfWidth: 0.14, tone: 'soil', alpha: 0.55 },
      { center: 0.62, halfWidth: 0.11, tone: 'haze', alpha: 0.42 },
      { center: 0.36, halfWidth: 0.12, tone: 'warm', alpha: 0.38 },
      { center: 0.06, halfWidth: 0.16, tone: 'cloud', alpha: 0.64 },
      { center: -0.2, halfWidth: 0.1, tone: 'warm', alpha: 0.44 },
      { center: -0.45, halfWidth: 0.12, tone: 'cloud', alpha: 0.36 },
      { center: -0.68, halfWidth: 0.1, tone: 'soil', alpha: 0.46 },
      { center: -0.88, halfWidth: 0.13, tone: 'deep', alpha: 0.56 },
    ],
    rings: TITANUS_RINGS,
  },
  aster: {
    bandTiltRad: -0.34,
    defaultFloorDepthM: 117_000,
    bands: [
      { center: 0.85, halfWidth: 0.16, tone: 'deep', alpha: 0.55 },
      { center: 0.54, halfWidth: 0.12, tone: 'cloud', alpha: 0.36 },
      { center: 0.24, halfWidth: 0.13, tone: 'soil', alpha: 0.32 },
      { center: -0.02, halfWidth: 0.14, tone: 'haze', alpha: 0.52 },
      { center: -0.32, halfWidth: 0.11, tone: 'cloud', alpha: 0.42 },
      { center: -0.58, halfWidth: 0.11, tone: 'soil', alpha: 0.44 },
      { center: -0.86, halfWidth: 0.15, tone: 'deep', alpha: 0.58 },
    ],
  },
};

const DEFAULT_PROFILE: GasGiantProfile = PROFILES.tempest!;

function mixRgb(a: number, b: number, t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const ch = (shift: number) => Math.round(((a >> shift) & 255) * (1 - c) + ((b >> shift) & 255) * c);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

function hash01(k: number): number {
  let x = Math.imul(k | 0, 0x27d4eb2d) ^ 0x165667b1;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Returns the visual band/ring profile for a known gas giant id, or null for non-giants. */
export function gasGiantProfile(planetId: string | undefined): GasGiantProfile | null {
  if (!planetId) return null;
  return PROFILES[planetId] ?? null;
}

/** Whether a planet look should be drawn as a banded gas giant rather than a rocky world. */
export function isGasGiantLook(look: Pick<PlanetLook, 'gasGiant' | 'planetId'>): boolean {
  if (look.gasGiant === false) return false;
  if (look.gasGiant === true) return true;
  return gasGiantProfile(look.planetId) !== null;
}

/** Resolves the ring system for a body, if any (explicit override or preset such as Titanus). */
export function resolveRings(look: Pick<PlanetLook, 'rings' | 'planetId'>): RingLook | null {
  if (look.rings) return look.rings;
  return gasGiantProfile(look.planetId)?.rings ?? null;
}

/** Default crush-floor depth (m) for close-up cloud stratification when the caller omits floorDepthM. */
export function defaultFloorDepthM(planetId: string | undefined, radiusM: number): number {
  return gasGiantProfile(planetId)?.defaultFloorDepthM ?? radiusM * 0.025;
}

function resolvePalette(look: PlanetLook): Record<BandTone, number> {
  const cloud = look.cloudColor ?? mixRgb(look.groundColor, 0xffffff, 0.35);
  const haze = look.hazeColor ?? mixRgb(look.groundColor, cloud, 0.4);
  const warm = mixRgb(look.groundColor, look.soilColor, 0.45);
  const deep = shade(look.soilColor, 0.72);
  return { cloud, ground: look.groundColor, soil: look.soilColor, haze, warm, deep };
}

function ringColor(look: PlanetLook, brightness: number): number {
  const cloud = look.cloudColor ?? mixRgb(look.groundColor, 0xffffff, 0.35);
  if (brightness <= 0.5) return mixRgb(look.soilColor, look.groundColor, brightness * 2);
  return mixRgb(look.groundColor, cloud, (brightness - 0.5) * 2);
}

/**
 * Polygon for one parallel cloud band spanning normalized latitudes [u0, u1] across the planet's disc,
 * tilted by `tiltRad` and gently waved along interior edges while staying strictly inside the disc.
 */
export function bandPolygon(
  frame: PlanetFrame,
  u0: number,
  u1: number,
  tiltRad: number,
  waveSeed = 0,
  waveAmp = 0.012,
): number[] {
  const lo = Math.max(-1, Math.min(1, Math.min(u0, u1)));
  const hi = Math.max(-1, Math.min(1, Math.max(u0, u1)));
  if (hi - lo < 1e-6) return [];

  const r = frame.radiusM * frame.k;
  const cosT = Math.cos(tiltRad);
  const sinT = Math.sin(tiltRad);
  const out: number[] = [];
  const pushLocal = (lx: number, ly: number): void => {
    const dx = (lx * cosT - ly * sinT) * r;
    const dy = (lx * sinT + ly * cosT) * r;
    out.push(frame.cx + dx, frame.cy + (frame.flip ? -dy : dy));
  };

  const a0 = Math.asin(lo);
  const a1 = Math.asin(hi);
  const arcSteps = Math.max(2, Math.ceil(((a1 - a0) / TWO_PI) * Math.min(frame.n, 256)));
  const safeAmp = Math.min(waveAmp, (hi - lo) * 0.22);
  const chordSteps = 12;

  // Right rim: lo -> hi.
  for (let i = 0; i <= arcSteps; i += 1) {
    const a = a0 + ((a1 - a0) * i) / arcSteps;
    pushLocal(Math.cos(a), Math.sin(a));
  }
  // Top interior chord: right -> left.
  if (hi < 0.999) {
    const xTop = Math.sqrt(Math.max(0, 1 - hi * hi));
    for (let i = 1; i < chordSteps; i += 1) {
      const f = i / chordSteps;
      const lx = xTop * (1 - 2 * f);
      const maxLy = Math.sqrt(Math.max(0, 1 - lx * lx));
      const wave = safeAmp * Math.sin(Math.PI * f) * Math.sin(f * Math.PI * 3 + waveSeed);
      pushLocal(lx, Math.max(-maxLy, Math.min(maxLy, hi + wave)));
    }
  }
  // Left rim: hi -> lo.
  for (let i = 0; i <= arcSteps; i += 1) {
    const a = Math.PI - a1 + ((a1 - a0) * i) / arcSteps;
    pushLocal(Math.cos(a), Math.sin(a));
  }
  // Bottom interior chord: left -> right.
  if (lo > -0.999) {
    const xBot = Math.sqrt(Math.max(0, 1 - lo * lo));
    for (let i = 1; i < chordSteps; i += 1) {
      const f = i / chordSteps;
      const lx = -xBot * (1 - 2 * f);
      const maxLy = Math.sqrt(Math.max(0, 1 - lx * lx));
      const wave = safeAmp * Math.sin(Math.PI * f) * Math.sin((1 - f) * Math.PI * 3 + waveSeed + 1.7);
      pushLocal(lx, Math.max(-maxLy, Math.min(maxLy, lo + wave)));
    }
  }
  return out;
}

/** Polygon for one tilted elliptical ring ribbon spanning angles [tFrom, tTo]. */
export function ringBandPolygon(
  frame: PlanetFrame,
  innerRadii: number,
  outerRadii: number,
  tiltRad: number,
  aspect: number,
  tFrom: number,
  tTo: number,
  segments: number,
): number[] {
  if (tTo <= tFrom || outerRadii <= innerRadii) return [];
  const steps = Math.max(2, segments);
  const cosT = Math.cos(tiltRad);
  const sinT = Math.sin(tiltRad);
  const out: number[] = [];
  const pushEllipse = (radii: number, t: number): void => {
    const r = radii * frame.radiusM * frame.k;
    const ex = r * Math.cos(t);
    const ey = r * aspect * Math.sin(t);
    const dx = ex * cosT - ey * sinT;
    const dy = ex * sinT + ey * cosT;
    out.push(frame.cx + dx, frame.cy + (frame.flip ? -dy : dy));
  };
  for (let i = 0; i <= steps; i += 1) pushEllipse(outerRadii, tFrom + ((tTo - tFrom) * i) / steps);
  for (let i = steps; i >= 0; i -= 1) pushEllipse(innerRadii, tFrom + ((tTo - tFrom) * i) / steps);
  return out;
}

/**
 * Computes the parameter intervals along a ring half ('back': [0, pi], 'front': [pi, 2pi]) that can
 * intersect the flight view, so close-up rings stay smooth without wasting vertices off-screen.
 */
export function visibleRingIntervals(
  view: ArcView,
  bodyRadiusM: number,
  rings: RingLook,
  half: RingHalf,
): [number, number][] {
  const maxOuterRadii = rings.bands.reduce((m, b) => Math.max(m, b.outerRadii), 0);
  const maxOuterM = maxOuterRadii * bodyRadiusM;
  if (maxOuterM <= 0 || view.focusDistanceM - view.viewRadiusM > maxOuterM) return [];

  const hStart = half === 'back' ? 0 : Math.PI;
  const hEnd = half === 'back' ? Math.PI : TWO_PI;
  if (maxOuterM * view.zoom <= 2500) return [[hStart, hEnd]];

  const cosT = Math.cos(rings.tiltRad);
  const sinT = Math.sin(rings.tiltRad);
  const camX = -view.centreX;
  const camY = -view.centreY;
  const rx = camX * cosT + camY * sinT;
  const ry = -camX * sinT + camY * cosT;
  const uy = ry / Math.max(0.05, rings.aspect);
  const dist = Math.hypot(rx, uy);
  const searchR = (view.viewRadiusM / Math.max(0.05, rings.aspect)) * 1.15;
  if (dist <= searchR) return [[hStart, hEnd]];

  const center = Math.atan2(uy, rx);
  const span = Math.asin(Math.min(1, searchR / dist));
  const out: [number, number][] = [];
  for (let k = -1; k <= 1; k += 1) {
    const a = Math.max(hStart, center - span + k * TWO_PI);
    const b = Math.min(hEnd, center + span + k * TWO_PI);
    if (b - a > 1e-6) out.push([a, b]);
  }
  return out;
}

/** Draws either the back half (behind the planet) or front half (in front) of a body's rings. */
export function drawGasGiantRings(
  g: PolyGraphics,
  frame: PlanetFrame,
  look: PlanetLook,
  half: RingHalf,
  intervals?: readonly [number, number][],
): void {
  const rings = resolveRings(look);
  if (!rings) return;
  const spans: readonly [number, number][] = intervals ?? (half === 'back' ? [[0, Math.PI]] : [[Math.PI, TWO_PI]]);
  for (const band of rings.bands) {
    const color = ringColor(look, band.brightness);
    const outerPx = band.outerRadii * frame.radiusM * frame.k;
    for (const [tFrom, tTo] of spans) {
      const segments = Math.max(16, Math.min(160, Math.ceil(((tTo - tFrom) * outerPx) / 10)));
      const pts = ringBandPolygon(frame, band.innerRadii, band.outerRadii, rings.tiltRad, rings.aspect, tFrom, tTo, segments);
      if (pts.length >= 6) g.poly(pts).fill({ color, alpha: band.alpha });
    }
  }
}

/** Draws a whole gas giant disc with its parallel cloud bands and optional storm oval (no rings). */
export function drawGasGiantDisc(g: PolyGraphics, frame: PlanetFrame, look: PlanetLook): void {
  const profile = gasGiantProfile(look.planetId) ?? DEFAULT_PROFILE;
  const palette = resolvePalette(look);
  const r = frame.radiusM * frame.k;
  const steps = Math.min(frame.n, 512);

  // Base planet disc.
  const disc: number[] = [];
  for (let i = 0; i < steps; i += 1) {
    const a = (i * TWO_PI) / steps;
    disc.push(frame.cx + r * Math.cos(a), frame.cy + (frame.flip ? -r : r) * Math.sin(a));
  }
  g.poly(disc).fill(look.groundColor);

  // Parallel cloud bands across the disc.
  for (let i = 0; i < profile.bands.length; i += 1) {
    const band = profile.bands[i]!;
    const pts = bandPolygon(
      frame,
      band.center - band.halfWidth,
      band.center + band.halfWidth,
      profile.bandTiltRad,
      i * 1.9 + 0.4,
    );
    if (pts.length >= 6) g.poly(pts).fill({ color: palette[band.tone], alpha: band.alpha });
  }

  // Optional oval storm drifting along its belt as the giant turns.
  if (profile.storm && r >= 6) {
    const { latitude, rx, ry, phaseRad } = profile.storm;
    const lon = frame.rotationRad + phaseRad;
    const facing = Math.cos(lon);
    if (facing > 0.08) {
      const maxX = Math.sqrt(Math.max(0, 1 - latitude * latitude));
      const sx = maxX * 0.78 * Math.sin(lon);
      const effRx = rx * Math.max(0.25, facing);
      const cosT = Math.cos(profile.bandTiltRad);
      const sinT = Math.sin(profile.bandTiltRad);
      const stormPts: number[] = [];
      for (let i = 0; i < 20; i += 1) {
        const a = (i * TWO_PI) / 20;
        let lx = sx + effRx * Math.cos(a);
        let ly = latitude + ry * Math.sin(a);
        const d = Math.hypot(lx, ly);
        if (d > 0.985) {
          lx = (lx / d) * 0.985;
          ly = (ly / d) * 0.985;
        }
        const dx = (lx * cosT - ly * sinT) * r;
        const dy = (lx * sinT + ly * cosT) * r;
        stormPts.push(frame.cx + dx, frame.cy + (frame.flip ? -dy : dy));
      }
      const stormColor = mixRgb(palette.soil, palette.warm, 0.35);
      const alpha = Math.min(1, (facing - 0.08) * 1.6) * 0.65;
      g.poly(stormPts).fill({ color: stormColor, alpha });
    }
  }
}

/**
 * Ordered atmospheric cloud strata below the cloud tops (depth 0).
 * The deep deck runs continuously past `floorDepthM` so no solid ground is drawn at the crush floor.
 */
export function gasGiantStrata(look: PlanetLook, floorDepthM: number): readonly CloudStratum[] {
  const p = resolvePalette(look);
  const d = Math.max(1000, floorDepthM);
  return [
    { outerDepthM: 0, innerDepthM: 0.14 * d, color: mixRgb(p.haze, p.cloud, 0.52) },
    { outerDepthM: 0.14 * d, innerDepthM: 0.3 * d, color: mixRgb(p.ground, p.cloud, 0.42) },
    { outerDepthM: 0.3 * d, innerDepthM: 0.52 * d, color: p.ground },
    { outerDepthM: 0.52 * d, innerDepthM: 0.78 * d, color: p.warm },
    // Spans smoothly across the crush floor (1.0 * d) with no ground edge.
    { outerDepthM: 0.78 * d, innerDepthM: 1.3 * d, color: p.soil },
    { outerDepthM: 1.3 * d, innerDepthM: Infinity, color: p.deep },
  ];
}

function pushCircleArc(
  out: number[],
  cx: number,
  cy: number,
  flip: boolean,
  radius: number,
  fromRad: number,
  toRad: number,
  segments: number,
): void {
  const steps = Math.max(1, segments);
  for (let i = 0; i <= steps; i += 1) {
    const a = fromRad + ((toRad - fromRad) * i) / steps;
    out.push(cx + radius * Math.cos(a), cy + (flip ? -radius : radius) * Math.sin(a));
  }
}

/** Draws a curved wedge of gas-giant cloud strata for any caller passing an arc to `drawPlanet`. */
export function drawGasGiantArc(
  g: PolyGraphics,
  frame: PlanetFrame,
  look: PlanetLook,
  arc: { fromRad: number; toRad: number; deepRadiusM: number },
): void {
  const floorDepthM = look.floorDepthM ?? defaultFloorDepthM(look.planetId, frame.radiusM);
  const strata = gasGiantStrata(look, floorDepthM);
  const segs = Math.max(16, Math.min(128, Math.ceil((Math.abs(arc.toRad - arc.fromRad) / TWO_PI) * Math.min(frame.n, 512))));
  for (const s of strata) {
    const outerM = frame.radiusM - s.outerDepthM;
    if (outerM <= arc.deepRadiusM) continue;
    const pts: number[] = [];
    pushCircleArc(pts, frame.cx, frame.cy, frame.flip, outerM * frame.k, arc.fromRad, arc.toRad, segs);
    if (arc.deepRadiusM <= 0) {
      pts.push(frame.cx, frame.cy);
    } else {
      pushCircleArc(pts, frame.cx, frame.cy, frame.flip, arc.deepRadiusM * frame.k, arc.toRad, arc.fromRad, segs);
    }
    g.poly(pts).fill(s.color);
  }
}

const WISP_SPACINGS_M = [250, 1000, 4000, 16_000, 64_000, 250_000, 1_000_000];
const WISP_LEVEL_FRACTIONS = [0.04, 0.18, 0.36, 0.58, 0.88];

/**
 * Draws the close-up flight view of a gas giant: smooth curved cloud strata from just above the
 * cloud tops right through the crush floor (no ground), plus body-fixed translucent cloud wisps.
 * Returns the angular arc covered (or null if the cloud body is completely off-screen).
 */
export function drawGasGiantCloseUp(
  soilG: PolyGraphics,
  wispG: PolyGraphics,
  view: ArcView,
  bodyRadiusM: number,
  bodyRotationRad: number,
  look: PlanetLook,
  floorDepthM: number,
): { fromRad: number; toRad: number; deepRadiusM: number } | null {
  const d = Math.max(1000, floorDepthM);
  const cirrusTopR = bodyRadiusM + 0.04 * d;
  const rMin = Math.max(0, view.focusDistanceM - view.viewRadiusM * 1.15);
  const rMax = view.focusDistanceM + view.viewRadiusM * 1.15;
  if (rMin >= cirrusTopR) return null;

  const fill =
    view.focusDistanceM > view.viewRadiusM * 1.05
      ? Math.asin(Math.min(1, (view.viewRadiusM * 1.08) / view.focusDistanceM))
      : Math.PI;
  const fromRad = view.focusAngleRad - fill;
  const toRad = view.focusAngleRad + fill;
  const palette = resolvePalette(look);
  const strata = gasGiantStrata(look, d);

  const fillBand = (g: PolyGraphics, outerR: number, innerR: number, color: number, alpha = 1): void => {
    if (outerR <= innerR) return;
    const segs = Math.min(160, Math.max(16, Math.ceil(((toRad - fromRad) * outerR * view.zoom) / 14)));
    const pts: number[] = [];
    pushCircleArc(pts, view.centreX, view.centreY, false, outerR, fromRad, toRad, segs);
    if (innerR <= 0) {
      pts.push(view.centreX, view.centreY);
    } else {
      pushCircleArc(pts, view.centreX, view.centreY, false, innerR, toRad, fromRad, segs);
    }
    g.poly(pts).fill(alpha < 1 ? { color, alpha } : color);
  };

  // Painter's algorithm from shallowest visible stratum down to rMin: zero cracks and no solid floor.
  for (const s of strata) {
    const outerR = bodyRadiusM - s.outerDepthM;
    const innerR = s.innerDepthM === Infinity ? 0 : Math.max(0, bodyRadiusM - s.innerDepthM);
    if (outerR <= rMin || innerR >= rMax) continue;
    fillBand(soilG, Math.min(outerR, rMax), rMin, s.color);
  }

  // Soft high-altitude cirrus veil right above the cloud tops so the sky melts into the cloud deck.
  if (rMax > bodyRadiusM && rMin < cirrusTopR) {
    fillBand(soilG, Math.min(cirrusTopR, rMax), Math.max(bodyRadiusM, rMin), palette.cloud, 0.22);
  }

  // Translucent curved cloud wisps locked to body-fixed longitude so orbital speed is readable.
  const spacingM = WISP_SPACINGS_M.find((s) => s * view.zoom >= 140) ?? WISP_SPACINGS_M[WISP_SPACINGS_M.length - 1]!;
  for (let level = 0; level < WISP_LEVEL_FRACTIONS.length; level += 1) {
    const frac = WISP_LEVEL_FRACTIONS[level]!;
    const baseR = bodyRadiusM - frac * d;
    const bandThickM = Math.max(0.03 * d, 8 / Math.max(view.zoom, 1e-6));
    if (baseR + bandThickM * 2 < rMin || baseR - bandThickM * 2 > rMax || baseR <= 0) continue;
    const stepRad = spacingM / Math.max(1, baseR);
    const first = Math.floor((fromRad - bodyRotationRad) / stepRad);
    const last = Math.floor((toRad - bodyRotationRad) / stepRad);
    if (last - first > 120) continue;
    for (let k = first; k <= last; k += 1) {
      const seed = k + level * 9973;
      if (hash01(seed) > 0.55) continue;
      const r1 = hash01(seed + 17);
      const r2 = hash01(seed + 53);
      const r3 = hash01(seed + 97);
      const wispCenter = bodyRotationRad + (k + 0.15 + r1 * 0.7) * stepRad;
      const halfSpan = (0.22 + r2 * 0.25) * stepRad;
      const wispR = baseR + (r3 - 0.5) * bandThickM * 1.4;
      const halfH = Math.min(bandThickM * (0.28 + r1 * 0.35), wispR * 0.2);
      const pts: number[] = [];
      pushCircleArc(pts, view.centreX, view.centreY, false, wispR + halfH, wispCenter - halfSpan, wispCenter + halfSpan, 4);
      pushCircleArc(pts, view.centreX, view.centreY, false, Math.max(0, wispR - halfH), wispCenter + halfSpan, wispCenter - halfSpan, 4);
      const light = r2 > 0.45;
      const color = light ? palette.cloud : palette.soil;
      const alpha = (light ? 0.16 : 0.18) + r1 * 0.08;
      wispG.poly(pts).fill({ color, alpha });
    }
  }

  return { fromRad, toRad, deepRadiusM: rMin };
}
