import { shade } from './palette';
import type { PlanetFrame, PlanetLook } from './planetShape';
import type { ArcView } from './flightView/arc';
import { boxPolygon, clipSubject, clipToConvex, fillClipped, type ClipBox } from './patternClip';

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
  /** Half its length along the band, in radii. */
  readonly rx: number;
  /** Half its height across the band, in radii. */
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
  /** Optional storm (an angular streak) drifting along its belt. */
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
    // On its side like Uranus (2026-12-12, the user): its axis lies almost flat, so the bands run nearly straight up and
    // down (98° from the others' level bands) and its clouds roll across the face that way as it turns.
    bandTiltRad: Math.PI / 2 + 0.14,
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


/** The piece of a gas giant drawn close up: two world angles, a deep radius, and the view's box. */
export interface GiantArc {
  readonly fromRad: number;
  readonly toRad: number;
  readonly deepRadiusM: number;
  readonly box?: ClipBox | undefined;
}

/**
 * Layers of cloud below the cloud tops (depth 0), outside in. The deep deck runs on past `floorDepthM` so no solid ground
 * is drawn at the crush floor; under the deepest layer lies the giant's face colour, the disc the bands are painted on, so
 * the drawing seen whole and the drawing close up are one and the same.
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
    { outerDepthM: 1.3 * d, innerDepthM: 1.9 * d, color: p.deep },
    { outerDepthM: 1.9 * d, innerDepthM: Infinity, color: look.groundColor },
  ];
}

/** The piece of a gas giant the flight view can see, or null when its clouds are wholly off screen. */
export function gasGiantPiece(view: ArcView, bodyRadiusM: number, floorDepthM: number): GiantArc | null {
  const d = Math.max(1000, floorDepthM);
  const rMin = Math.max(0, view.focusDistanceM - view.viewRadiusM * 1.15);
  if (rMin >= bodyRadiusM + 0.04 * d) return null;
  const fill =
    view.focusDistanceM > view.viewRadiusM * 1.05 ? Math.asin(Math.min(1, (view.viewRadiusM * 1.08) / view.focusDistanceM)) : Math.PI;
  const half = view.viewRadiusM * 1.1;
  // The flight view's drawing has the camera at its origin.
  return { fromRad: view.focusAngleRad - fill, toRad: view.focusAngleRad + fill, deepRadiusM: rMin, box: { x0: -half, y0: -half, x1: half, y1: half } };
}

function pushArc(out: number[], frame: PlanetFrame, radiusM: number, fromRad: number, toRad: number, segments: number): void {
  const steps = Math.max(1, segments);
  const r = radiusM * frame.k;
  for (let i = 0; i <= steps; i += 1) {
    const a = fromRad + ((toRad - fromRad) * i) / steps;
    out.push(frame.cx + r * Math.cos(a), frame.cy + (frame.flip ? -r : r) * Math.sin(a));
  }
}

/**
 * Points round a circle at `radiusM` from `fromRad` to `toRad` (world angles): the ends, and between them the world's own
 * facet corners (`frame.n` round, turning with the world), so the cloud tops, the night and the atmosphere all share one
 * outline and never slide across each other's edges as the world turns or the view zooms (2026-12-13, the user: no
 * z-fighting on the giants). Far more corners than could be seen: evenly spaced instead.
 */
function pushFacetArc(out: number[], frame: PlanetFrame, radiusM: number, fromRad: number, toRad: number, pxPerM: number): void {
  const step = TWO_PI / frame.n;
  const r = radiusM * frame.k;
  const put = (a: number) => out.push(frame.cx + r * Math.cos(a), frame.cy + (frame.flip ? -r : r) * Math.sin(a));
  if (Math.abs(toRad - fromRad) / step > 40_000) {
    pushArc(out, frame, radiusM, fromRad, toRad, Math.max(16, Math.min(2048, Math.ceil((Math.abs(toRad - fromRad) * radiusM * pxPerM) / 4))));
    return;
  }
  const lonFrom = fromRad - frame.rotationRad;
  const lonTo = toRad - frame.rotationRad;
  put(fromRad);
  if (lonTo >= lonFrom) {
    for (let i = Math.floor(lonFrom / step) + 1; i * step < lonTo - 1e-12; i += 1) put(i * step + frame.rotationRad);
  } else {
    for (let i = Math.ceil(lonFrom / step) - 1; i * step > lonTo + 1e-12; i -= 1) put(i * step + frame.rotationRad);
  }
  put(toRad);
}

/** The slice between two radii and two angles (closed at the centre when `innerM` is 0), on the world's facets. */
function sector(frame: PlanetFrame, outerM: number, innerM: number, fromRad: number, toRad: number, pxPerM: number): number[] {
  const pts: number[] = [];
  if (innerM <= 0 && toRad - fromRad >= TWO_PI - 1e-9) {
    // The whole disc: just its facet corners.
    const r = outerM * frame.k;
    const step = TWO_PI / frame.n;
    for (let i = 0; i < frame.n; i += 1) {
      const a = i * step + frame.rotationRad;
      pts.push(frame.cx + r * Math.cos(a), frame.cy + (frame.flip ? -r : r) * Math.sin(a));
    }
    return pts;
  }
  pushFacetArc(pts, frame, outerM, fromRad, toRad, pxPerM);
  if (innerM <= 0) pts.push(frame.cx, frame.cy);
  else pushFacetArc(pts, frame, innerM, toRad, fromRad, pxPerM);
  return pts;
}

export interface BandShape {
  readonly pts: readonly number[];
  readonly color: number;
  readonly alpha: number;
}

/** One ripple on a band's edge, placed by longitude so it can travel round the giant as it turns. */
interface EdgeRipple {
  /** Longitude of its middle (rad) when the giant has not turned. */
  readonly lonRad: number;
  /** Its width (rad of longitude) and height (radii), seen face on. */
  readonly widthRad: number;
  readonly height: number;
  /** How far its crest leans downwind, as a share of its width (−0.5 to 0.5). */
  readonly lean: number;
  /** The edge it sits on (band-frame y, in radii) and which way it bulges (+1 up, −1 down). */
  readonly edge: number;
  readonly side: 1 | -1;
  readonly color: number;
  readonly alpha: number;
}

interface BandSet {
  readonly strips: readonly BandShape[];
  readonly ripples: readonly EdgeRipple[];
}

/** Ripples round each band edge, all the way round the giant. */
const RIPPLES_PER_TURN = 60;
/** Points along each ripple's outline: enough that it reads as a soft swell, not a spike. */
const RIPPLE_STEPS = 8;

const bandCache = new Map<string, BandSet>();

/**
 * Each band's lower and upper edge (band-frame y, radii), with neighbours that would overlap meeting halfway instead: two
 * see-through strips laid over each other show a darker seam that shimmers as the world turns (2026-12-13, the user: fix
 * the z-fighting on Titanus and Aster). Bands never overlap; where they touch they share one exact edge.
 */
export function bandEdges(bands: readonly CloudBandSpec[]): [number, number][] {
  const edges = bands.map((b): [number, number] => [b.center - b.halfWidth, b.center + b.halfWidth]);
  const order = bands.map((_, i) => i).sort((a, b) => bands[a]!.center - bands[b]!.center);
  for (let k = 0; k + 1 < order.length; k += 1) {
    const lower = edges[order[k]!]!;
    const upper = edges[order[k + 1]!]!;
    if (lower[1] > upper[0]) {
      const mid = (lower[1] + upper[0]) / 2;
      lower[1] = mid;
      upper[0] = mid;
    }
  }
  return edges;
}

/**
 * A giant's bands in the band frame (x along the bands, y across, in radii): one straight strip per band, and a row of low,
 * soft ripples along each edge (2026-12-12, the user: "make the triangle protrusions on gas giant lines a little flatter and
 * also smoother with more lines"), so the edges read as turbulent cloud without any round shape. The ripples are placed by
 * longitude, so they travel across the face as the giant turns.
 */
export function gasGiantBands(look: PlanetLook): BandSet {
  const key = `${look.planetId ?? ''}|${look.groundColor}|${look.soilColor}|${look.cloudColor ?? ''}|${look.hazeColor ?? ''}`;
  return bandSet(key, gasGiantProfile(look.planetId) ?? DEFAULT_PROFILE, () => resolvePalette(look));
}

/** The strips and edge ripples for a band profile in a palette, made once per key. */
function bandSet(key: string, profile: GasGiantProfile, paletteOf: () => Record<BandTone, number>): BandSet {
  const hit = bandCache.get(key);
  if (hit) return hit;
  const palette = paletteOf();
  const strips: BandShape[] = [];
  const ripples: EdgeRipple[] = [];
  const spacing = TWO_PI / RIPPLES_PER_TURN;
  const edges = bandEdges(profile.bands);
  for (let i = 0; i < profile.bands.length; i += 1) {
    const band = profile.bands[i]!;
    const color = palette[band.tone];
    const [u0, u1] = edges[i]!;
    strips.push({ pts: [-1.3, u0, 1.3, u0, 1.3, u1, -1.3, u1], color, alpha: band.alpha });
    for (const [edge, side] of [
      [u1, 1],
      [u0, -1],
    ] as const) {
      if (Math.abs(edge) > 0.97) continue;
      for (let j = 0; j < RIPPLES_PER_TURN; j += 1) {
        const seed = i * 131 + j * 7 + (side > 0 ? 3 : 0);
        if (hash01(seed) < 0.22) continue;
        const widthRad = spacing * (0.62 + 0.28 * hash01(seed + 23));
        ripples.push({
          lonRad: (j + 0.5) * spacing + (hash01(seed + 11) - 0.5) * (spacing - widthRad),
          widthRad,
          // Low and wide: at most about a sixth as high as wide (the old triangles were up to half).
          height: Math.min(band.halfWidth * 0.5, 0.006 + 0.012 * hash01(seed + 37)),
          lean: (hash01(seed + 41) - 0.5) * 0.5,
          edge,
          side,
          color,
          alpha: band.alpha,
        });
      }
    }
  }
  const set = { strips, ripples };
  bandCache.set(key, set);
  return set;
}

/**
 * Where a ripple shows on the face with the giant turned `turnRad`: a soft swell (a sine arch, convex) on its band edge, in
 * the band frame, or null on the far side. Toward the limb, and on the short edges near the poles, it shrinks as a whole
 * (width and height alike), so it never thins into a sliver or stands up into a spike.
 */
export function rippleShape(r: EdgeRipple, turnRad: number): number[] | null {
  const lon = r.lonRad + turnRad;
  const facing = Math.cos(lon);
  if (facing < 0.04) return null;
  const halfChord = Math.sqrt(Math.max(0, 1 - r.edge * r.edge));
  const scale = facing * halfChord;
  const w = r.widthRad * scale;
  const h = r.height * scale;
  const x0 = halfChord * Math.sin(lon) - w / 2;
  const pts: number[] = [];
  for (let s = 0; s <= RIPPLE_STEPS; s += 1) {
    const t = s / RIPPLE_STEPS;
    const lift = Math.sin(Math.PI * t);
    // Leaning the crest is a shear, so the arch stays convex.
    pts.push(x0 + w * t + r.lean * w * lift, r.edge + r.side * h * lift);
  }
  return pts;
}

/** Every band shape on the face with the giant turned `turnRad`: the strips, then the ripples in view. */
export function gasGiantBandShapes(look: PlanetLook, turnRad = 0): readonly BandShape[] {
  const { strips, ripples } = gasGiantBands(look);
  const out: BandShape[] = [...strips];
  for (const r of ripples) {
    const pts = rippleShape(r, turnRad);
    if (pts) out.push({ pts, color: r.color, alpha: r.alpha });
  }
  return out;
}

/**
 * Thick cloud decks on worlds with solid ground (2026-12-13, the user: "Vesper looks much more cloudy, sort of like gas
 * giant designs"): a pale veil over the whole face, then banded clouds with the giants' soft rippled edges, drifting across
 * the face as the world turns. Its own colours, so the map and the flight view (which know different things about a world)
 * draw the same deck. The ground's rim stays clear: the deck lies over the face, under the ground and dirt.
 */
interface CloudDeck {
  readonly profile: GasGiantProfile;
  readonly palette: Record<BandTone, number>;
  readonly veil: { readonly color: number; readonly alpha: number };
}

const CLOUD_DECKS: Readonly<Record<string, CloudDeck>> = {
  vesper: {
    palette: { haze: 0xfaf0d4, cloud: 0xf2deb0, ground: 0xe6cb8a, warm: 0xd6b064, soil: 0xbb8f4c, deep: 0x9a7240 },
    veil: { color: 0xf2deb0, alpha: 0.5 },
    profile: {
      bandTiltRad: 0.08,
      defaultFloorDepthM: 0,
      bands: [
        { center: 0.84, halfWidth: 0.17, tone: 'haze', alpha: 0.8 },
        { center: 0.6, halfWidth: 0.07, tone: 'warm', alpha: 0.5 },
        { center: 0.42, halfWidth: 0.11, tone: 'cloud', alpha: 0.82 },
        { center: 0.23, halfWidth: 0.07, tone: 'soil', alpha: 0.4 },
        { center: 0.03, halfWidth: 0.13, tone: 'haze', alpha: 0.85 },
        { center: -0.18, halfWidth: 0.07, tone: 'warm', alpha: 0.5 },
        { center: -0.38, halfWidth: 0.12, tone: 'cloud', alpha: 0.8 },
        { center: -0.58, halfWidth: 0.07, tone: 'soil', alpha: 0.42 },
        { center: -0.82, halfWidth: 0.18, tone: 'haze', alpha: 0.82 },
      ],
    },
  },
};

/** Whether a world wears a thick cloud deck. */
export function hasCloudDeck(planetId: string | undefined): boolean {
  return !!planetId && CLOUD_DECKS[planetId] !== undefined;
}

/**
 * A world's cloud deck with the face turned `turnRad`, or null without one: the veil colour, the bands' tilt and every
 * shape in the band frame (x along the bands, y across, in radii; the veil first, a square over the whole face).
 */
export function cloudDeckShapes(planetId: string | undefined, turnRad: number): { tiltRad: number; shapes: readonly BandShape[] } | null {
  const deck = planetId ? CLOUD_DECKS[planetId] : undefined;
  if (!deck) return null;
  const { strips, ripples } = bandSet(`deck:${planetId}`, deck.profile, () => deck.palette);
  const shapes: BandShape[] = [{ pts: [-1.3, -1.3, 1.3, -1.3, 1.3, 1.3, -1.3, 1.3], color: deck.veil.color, alpha: deck.veil.alpha }, ...strips];
  for (const r of ripples) {
    const pts = rippleShape(r, turnRad);
    if (pts) shapes.push({ pts, color: r.color, alpha: r.alpha });
  }
  return { tiltRad: deck.profile.bandTiltRad, shapes };
}

const WISP_SPACINGS_M = [250, 1000, 4000, 16_000, 64_000, 250_000, 1_000_000];
const WISP_LEVEL_FRACTIONS = [0.04, 0.18, 0.36, 0.58, 0.88];

/**
 * Draws a gas giant the same way at every zoom (2026-12-12, the user: bands must not "suddenly disappear when zooming in"):
 * cloud layers below the cloud tops on the face colour, the parallel bands with soft rippled edges, the storm (an
 * angular streak, not an oval) drifting along its belt as the giant turns, a thin cirrus veil and body-fixed cloud wisps.
 * With `arc` null the whole giant; otherwise only the piece in view (the flight view close up), each shape cut to that
 * piece and to the view's box. Wisps go on `wispG` (over the vessel's shadow layer in flight). No rings, no night.
 */
export function drawGasGiant(g: PolyGraphics, wispG: PolyGraphics, frame: PlanetFrame, look: PlanetLook, pxPerM: number, arc: GiantArc | null): void {
  const R = frame.radiusM;
  const floorDepthM = look.floorDepthM ?? defaultFloorDepthM(look.planetId, R);
  const d = Math.max(1000, floorDepthM);
  const fromRad = arc ? arc.fromRad : 0;
  const toRad = arc ? arc.toRad : TWO_PI;
  const deepM = arc ? arc.deepRadiusM : 0;
  const box = arc?.box;
  // How far out anything can be seen (the box's farthest corner), so close up no arc is drawn far off screen.
  const farM = box
    ? Math.hypot(Math.max(Math.abs(box.x0 - frame.cx), Math.abs(box.x1 - frame.cx)), Math.max(Math.abs(box.y0 - frame.cy), Math.abs(box.y1 - frame.cy))) / frame.k
    : Infinity;
  const palette = resolvePalette(look);

  // Cloud layers, painted from the cloud tops inward, each over the last.
  for (const s of gasGiantStrata(look, d)) {
    const outerM = Math.min(R - s.outerDepthM, farM);
    // Skip a layer out of reach or wholly hidden under the next ones.
    if (outerM <= deepM || R - s.innerDepthM >= farM) continue;
    g.poly(sector(frame, outerM, deepM, fromRad, toRad, pxPerM)).fill(s.color);
  }

  // Bands and storm, cut to the cloud body in view.
  const bodyOuterM = Math.min(R, farM);
  if (bodyOuterM > deepM) {
    // Close up, the cloud body is cut to the view's box once, so each band, ripple and storm below cuts only the piece in
    // view instead of the whole arc (2026-12-13 speed pass: the same area filled, far fewer points to cut).
    const wholeSubject = sector(frame, bodyOuterM, deepM, fromRad, toRad, pxPerM);
    const subject = clipSubject(box ? clipToConvex(wholeSubject, boxPolygon(box)) : wholeSubject);
    const profile = gasGiantProfile(look.planetId) ?? DEFAULT_PROFILE;
    const cosT = Math.cos(profile.bandTiltRad);
    const sinT = Math.sin(profile.bandTiltRad);
    const toDrawing = (local: readonly number[]): number[] => {
      const out: number[] = [];
      for (let j = 0; j + 1 < local.length; j += 2) {
        const dx = (local[j]! * cosT - local[j + 1]! * sinT) * R * frame.k;
        const dy = (local[j]! * sinT + local[j + 1]! * cosT) * R * frame.k;
        out.push(frame.cx + dx, frame.cy + (frame.flip ? -dy : dy));
      }
      return out;
    };
    // How far the face has turned: the sim's turn plus the slight extra turn for the look (`planetSpin.ts`).
    const turnRad = frame.rotationRad + (frame.faceSpinRad ?? 0);
    for (const band of gasGiantBandShapes(look, turnRad)) {
      const style = { color: band.color, alpha: band.alpha };
      // Seen whole, a shape inside the cloud tops needs no cut.
      if (!arc && band.pts.every((_, j) => j % 2 === 1 || Math.hypot(band.pts[j]!, band.pts[j + 1]!) < 0.995)) g.poly(toDrawing(band.pts)).fill(style);
      else fillClipped(g, subject, toDrawing(band.pts), style, box);
    }

    // The storm: an angular streak (two nested four-sided shapes, pointed along the belt) that drifts as the giant turns.
    if (profile.storm && R * pxPerM >= 6) {
      const { latitude, rx, ry, phaseRad } = profile.storm;
      const lon = turnRad + phaseRad;
      const facing = Math.cos(lon);
      if (facing > 0.08) {
        const maxX = Math.sqrt(Math.max(0, 1 - latitude * latitude));
        const sx = maxX * 0.78 * Math.sin(lon);
        const ex = rx * Math.max(0.25, facing);
        const kite = (f: number) => [sx - ex * f, latitude + ry * 0.1 * f, sx - ex * 0.15 * f, latitude + ry * f, sx + ex * f, latitude - ry * 0.05 * f, sx + ex * 0.2 * f, latitude - ry * f];
        const alpha = Math.min(1, (facing - 0.08) * 1.6);
        const stormColor = mixRgb(palette.soil, palette.warm, 0.35);
        fillClipped(g, subject, toDrawing(kite(1)), { color: stormColor, alpha: alpha * 0.65 }, box);
        fillClipped(g, subject, toDrawing(kite(0.5)), { color: mixRgb(stormColor, palette.cloud, 0.35), alpha: alpha * 0.55 }, box);
      }
    }
  }

  // A soft cirrus veil just above the cloud tops, so the sky melts into the cloud deck.
  const cirrusTopM = R + 0.04 * d;
  if (0.04 * d * pxPerM >= 0.5 && Math.min(cirrusTopM, farM) > Math.max(R, deepM)) {
    wispG.poly(sector(frame, Math.min(cirrusTopM, farM), Math.max(R, deepM), fromRad, toRad, pxPerM)).fill({ color: palette.cloud, alpha: 0.22 });
  }

  // Translucent curved cloud wisps fixed to the body's longitude, so orbital speed reads close up. Seen whole they fade in as
  // the giant grows on screen (they are a few pixels thick), so zooming never makes them pop in or out.
  const fade = Math.min(1, Math.max(0, (R * pxPerM - 150) / 450));
  if (fade <= 0) return;
  // The wisps turn with the face (its slight extra turn included), as the storm and the band ripples do.
  const wispTurn = frame.rotationRad + (frame.faceSpinRad ?? 0);
  const spacingM = WISP_SPACINGS_M.find((s) => s * pxPerM >= 140) ?? WISP_SPACINGS_M[WISP_SPACINGS_M.length - 1]!;
  for (let level = 0; level < WISP_LEVEL_FRACTIONS.length; level += 1) {
    const baseR = R - WISP_LEVEL_FRACTIONS[level]! * d;
    const bandThickM = Math.max(0.03 * d, 8 / Math.max(pxPerM, 1e-12));
    if (baseR <= 0 || baseR + bandThickM * 2 < deepM || baseR - bandThickM * 2 > farM) continue;
    const stepRad = spacingM / baseR;
    const first = Math.floor((fromRad - wispTurn) / stepRad);
    const last = Math.floor((toRad - wispTurn) / stepRad);
    if (last - first > 160) continue;
    for (let k = first; k <= last; k += 1) {
      const seed = k + level * 9973;
      if (hash01(seed) > 0.55) continue;
      const r1 = hash01(seed + 17);
      const r2 = hash01(seed + 53);
      const r3 = hash01(seed + 97);
      const centre = wispTurn + (k + 0.15 + r1 * 0.7) * stepRad;
      const halfSpan = (0.22 + r2 * 0.25) * stepRad;
      const halfH = Math.min(bandThickM * (0.28 + r1 * 0.35), baseR * 0.2);
      // Never above the cirrus veil's top.
      const wispR = Math.min(baseR + (r3 - 0.5) * bandThickM * 1.4, cirrusTopM - halfH);
      if (wispR - halfH > farM || wispR + halfH < deepM) continue;
      const pts: number[] = [];
      pushArc(pts, frame, wispR + halfH, centre - halfSpan, centre + halfSpan, 4);
      pushArc(pts, frame, Math.max(0, wispR - halfH), centre + halfSpan, centre - halfSpan, 4);
      const light = r2 > 0.45;
      const alpha = ((light ? 0.16 : 0.18) + r1 * 0.08) * fade;
      if (box) fillClipped(wispG, pts, boxPolygon(box), { color: light ? palette.cloud : palette.soil, alpha });
      else wispG.poly(pts).fill({ color: light ? palette.cloud : palette.soil, alpha });
    }
  }
}
