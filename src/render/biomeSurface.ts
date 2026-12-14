import { shade } from './palette';
import { facetHeightM, mixColor, pushSurface, type PlanetFrame } from './planetShape';

/**
 * Biomes drawn on a rocky world (2026-12-13, the user: "Blend oceans and other biomes smoothly into the design of cradle, right
 * now they are just rectangles, also add biomes to other planets and integrate them smoothly too, make sure poles are also
 * considered biomes for science"; "The ring containing the oceans and other biomes … changes thickness when zooming, make it
 * not"). The arcs are the science regions of `data/career.json`, each with its look, so the biome the player sees is the one
 * the Experiments panel reports. Land recolours the ground layer; next to its neighbours the colour changes gradually across a
 * short blend centred on the shared boundary. A sea fills a basin from the surface, deepest in the middle and thinning to
 * nothing at both shores, lighter in the shallows; an ice cap is a lens of ice the same way. Every depth here is a fixed share
 * of the world's radius, so nothing changes thickness as the view zooms. Gradients are drawn as slices thin enough on screen
 * (and close enough in colour) that no step shows. Drawing only.
 */

export type BiomeKind = 'land' | 'sea' | 'ice';

/** One biome's arc of the surface, by body-fixed longitude (rad; `toRad` > `fromRad`), and how it looks. */
export interface BiomeArc {
  readonly id: string;
  readonly fromRad: number;
  readonly toRad: number;
  readonly kind: BiomeKind;
  readonly color: number;
}

const TWO_PI = 2 * Math.PI;
const DEG = Math.PI / 180;

/** The widest blend between two biomes (rad): about 4°. */
export const BLEND_RAD = 4 * DEG;
/** The deepest a sea basin goes, as a share of the radius. */
export const SEA_DEPTH_SHARE = 0.1;
/** The thickest an ice cap gets, as a share of the radius. */
export const ICE_DEPTH_SHARE = 0.1;
/** How far a land biome reaches into the crust at its middle, as a share of the radius (the ground layer at its ends). */
export const LAND_DEPTH_SHARE = 0.085;
/** Light sand under shallow water. */
const SAND = 0xd9c79a;

type RegionData = readonly { id: string; fromDeg: number; toDeg: number; look?: { kind: BiomeKind; color: string } | undefined }[];
const arcsCache = new WeakMap<RegionData, readonly BiomeArc[]>();

/** The biome arcs from a body's science regions (degrees, colours as `#rrggbb`), in order round the world. Empty without. */
export function biomeArcsOf(regions: RegionData | undefined): readonly BiomeArc[] {
  if (!regions) return [];
  const hit = arcsCache.get(regions);
  if (hit) return hit;
  const arcs = regions.map((region) => {
    const from = ((((region.fromDeg % 360) + 360) % 360) * DEG);
    return {
      id: region.id,
      fromRad: from,
      toRad: from + (region.toDeg - region.fromDeg) * DEG,
      kind: region.look?.kind ?? 'land',
      color: region.look ? Number.parseInt(region.look.color.slice(1), 16) : -1,
    };
  });
  arcs.sort((a, b) => a.fromRad - b.fromRad);
  arcsCache.set(regions, arcs);
  return arcs;
}

const wrap = (rad: number) => ((rad % TWO_PI) + TWO_PI) % TWO_PI;

/** The biome at a body-fixed longitude (the same rule as the science's `regionAt`), or null. */
export function biomeAt(biomes: readonly BiomeArc[], longitudeRad: number): BiomeArc | null {
  const lon = wrap(longitudeRad);
  for (const arc of biomes) {
    const into = wrap(lon - arc.fromRad);
    if (into < arc.toRad - arc.fromRad) return arc;
  }
  return null;
}

/** How wide the blend between two neighbouring biomes is (rad): at most `BLEND_RAD`, and never more than a third of either. */
export function blendWidth(a: BiomeArc, b: BiomeArc): number {
  return Math.min(BLEND_RAD, (a.toRad - a.fromRad) / 3, (b.toRad - b.fromRad) / 3);
}

/** The colour a biome gives the ground layer: its own, or for a sea the sand of its floor. `ground` stands in for no look. */
function bandColor(arc: BiomeArc, ground: number): number {
  if (arc.color < 0) return ground;
  return arc.kind === 'sea' ? mixColor(ground, SAND, 0.55) : arc.color;
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** The biome arcs, repeated round the world, that touch the body-fixed window [w0, w1], each with its two neighbours. */
function* arcsIn(biomes: readonly BiomeArc[], w0: number, w1: number): Generator<{ arc: BiomeArc; from: number; to: number; prev: BiomeArc; next: BiomeArc }> {
  const n = biomes.length;
  if (n === 0) return;
  const first = biomes[0]!.fromRad;
  for (let k = Math.floor((w0 - first) / TWO_PI) - 1; first + k * TWO_PI < w1 + TWO_PI; k += 1) {
    for (let i = 0; i < n; i += 1) {
      const arc = biomes[i]!;
      const from = arc.fromRad + k * TWO_PI;
      const to = arc.toRad + k * TWO_PI;
      if (to + BLEND_RAD < w0 || from - BLEND_RAD > w1) continue;
      yield { arc, from, to, prev: biomes[(i + n - 1) % n]!, next: biomes[(i + 1) % n]! };
    }
  }
}

/** Slices for a gradient over `px` on screen between two colours: thin enough and close enough in colour that none shows. */
export function sliceCount(px: number, a: number, b: number): number {
  let delta = 0;
  for (const s of [16, 8, 0]) delta = Math.max(delta, Math.abs(((a >> s) & 255) - ((b >> s) & 255)));
  if (delta === 0) return 1;
  return Math.max(1, Math.min(96, Math.ceil(px / 1.5), delta));
}

/** A target that can fill a polygon (a Pixi Graphics). */
export interface PolyTarget {
  poly(points: number[]): { fill(style: number | { color: number; alpha: number }): unknown };
}

/** A point `depthM` below the drawn (faceted) surface at a body-fixed longitude. */
function below(out: number[], frame: PlanetFrame, lon: number, depthM: number): void {
  const r = (frame.radiusM + facetHeightM(frame, lon) - depthM) * frame.k;
  const a = lon + frame.rotationRad;
  out.push(frame.cx + r * Math.cos(a), frame.cy + (frame.flip ? -r : r) * Math.sin(a));
}

/**
 * Fills the layer between `topM` below the surface and `bottom` (a depth, or a depth by body-fixed longitude) from `lonA` to
 * `lonB`. The top follows the facets exactly; a varying bottom is sampled smoothly (about every 6 px).
 */
function fillLayer(g: PolyTarget, frame: PlanetFrame, lonA: number, lonB: number, topM: number, bottom: number | ((lon: number) => number), style: number | { color: number; alpha: number }): void {
  if (lonB <= lonA) return;
  const points: number[] = [];
  pushSurface(points, frame, lonA + frame.rotationRad, lonB + frame.rotationRad, topM);
  if (typeof bottom === 'number') {
    pushSurface(points, frame, lonB + frame.rotationRad, lonA + frame.rotationRad, bottom);
  } else {
    const px = (lonB - lonA) * frame.radiusM * frame.k;
    const steps = Math.max(2, Math.min(256, Math.ceil(px / 6)));
    for (let s = steps; s >= 0; s -= 1) {
      const lon = lonA + ((lonB - lonA) * s) / steps;
      below(points, frame, lon, Math.max(topM, bottom(lon)));
    }
  }
  g.poly(points).fill(style);
}

/**
 * A run of colour from `a` to `b` along [lonA, lonB], in thin slices, each reaching a little into the next so no seam shows.
 * `colorAt` gives the colour at a share 0–1 of the way.
 */
function fillGradient(g: PolyTarget, frame: PlanetFrame, pxPerM: number, lonA: number, lonB: number, topM: number, bottom: number | ((lon: number) => number), from: number, to: number, colorAt: (t: number) => number, share = 1): void {
  if (lonB <= lonA) return;
  const count = Math.max(1, Math.ceil(sliceCount((lonB - lonA) * frame.radiusM * pxPerM, from, to) * share));
  const width = (lonB - lonA) / count;
  for (let s = 0; s < count; s += 1) {
    const a = lonA + s * width;
    const b = s === count - 1 ? lonB : a + width * 1.35;
    fillLayer(g, frame, a, b, topM, bottom, colorAt((s + 0.5) / count));
  }
}

export interface BiomeDepths {
  /** The lit top strip (m below the surface). */
  readonly topM: number;
  /** The bottom of the ground layer, the band the biomes recolour. */
  readonly groundM: number;
}

/**
 * Draws the biomes of a rocky world: the ground layer in each biome's colour, blended at every boundary, the lit top strip on
 * it, then each sea's basin and each ice cap. `window` is the body-fixed longitude range to draw (the whole world when null).
 */
export function drawBiomes(g: PolyTarget, frame: PlanetFrame, biomes: readonly BiomeArc[], groundColor: number, depths: BiomeDepths, pxPerM: number, window: { fromLon: number; toLon: number } | null): void {
  if (biomes.length === 0) return;
  const w0 = window ? window.fromLon : biomes[0]!.fromRad;
  const w1 = window ? window.toLon : w0 + TWO_PI;
  const clipped = (a: number, b: number): [number, number] => [Math.max(a, w0), Math.min(b, w1)];

  // How deep the ground layer reaches: a land biome bulges into the crust, deepest in its middle and back to the ground
  // layer's own depth at its ends, so neighbours meet in a soft dip rather than a straight cut.
  const landBottom = (lon: number): number => {
    const arc = biomeAt(biomes, lon);
    if (!arc || arc.kind !== 'land' || arc.color < 0) return depths.groundM;
    const width = arc.toRad - arc.fromRad;
    const deepest = Math.max(depths.groundM, Math.min(LAND_DEPTH_SHARE * frame.radiusM, 0.2 * width * frame.radiusM));
    const u = wrap(lon - arc.fromRad) / width;
    return depths.groundM + (deepest - depths.groundM) * Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.5);
  };
  // The ground layer, then the lit strip on top of it, both in the biome colours.
  // The lit strip is a thin line: a quarter of the slices blend it as smoothly to the eye.
  for (const [topM, bottomM, tone, share] of [[0, landBottom, 1, 1], [0, depths.topM, 1.08, 0.25]] as const) {
    const colour = (arc: BiomeArc) => shade(bandColor(arc, groundColor), tone);
    for (const { arc, from, to, prev, next } of arcsIn(biomes, w0, w1)) {
      const before = blendWidth(prev, arc) / 2;
      const after = blendWidth(arc, next) / 2;
      const [coreA, coreB] = clipped(from + before, to - after);
      fillLayer(g, frame, coreA, coreB, topM, bottomM, colour(arc));
      // The blend into the next biome, centred on the boundary.
      const mine = colour(arc);
      const theirs = colour(next);
      const [blendA, blendB] = clipped(to - after, to + after);
      if (blendB > blendA) {
        const span = 2 * after;
        fillGradient(g, frame, pxPerM, blendA, blendB, topM, bottomM, mine, theirs, (t) => {
          const at = blendA + t * (blendB - blendA);
          return mixColor(mine, theirs, smooth((at - (to - after)) / span));
        }, share);
      }
    }
  }

  // Seas and ice caps over the layers: a basin from the surface down, thinning to nothing at the arc's ends.
  for (const { arc, from, to } of arcsIn(biomes, w0, w1)) {
    if (arc.kind === 'land' || arc.color < 0) continue;
    drawBasin(g, frame, arc.kind, from, to, arc.color, depths, pxPerM, w0, w1);
  }
}

/**
 * A sea or an ice cap over the body-fixed arc [from, to], drawn where it meets the window [w0, w1]: a basin from the surface
 * down, deepest in the middle and thinning to nothing at both ends. Water is lighter over the shelves near each shore.
 */
export function drawBasin(g: PolyTarget, frame: PlanetFrame, kind: 'sea' | 'ice', from: number, to: number, color: number, depths: BiomeDepths, pxPerM: number, w0: number, w1: number): void {
  const clipped = (a: number, b: number): [number, number] => [Math.max(a, w0), Math.min(b, w1)];
  const widthRad = to - from;
  const sea = kind === 'sea';
  const deepest = Math.min((sea ? SEA_DEPTH_SHARE : ICE_DEPTH_SHARE) * frame.radiusM, 0.25 * widthRad * frame.radiusM);
  const depthAt = (lon: number) => deepest * Math.pow(Math.max(0, Math.sin((Math.PI * (lon - from)) / widthRad)), 0.65);
  const [a, b] = clipped(from, to);
  if (b <= a) return;
  if (!sea) {
    fillLayer(g, frame, a, b, 0, depthAt, color);
    // A brighter rim of fresh frost along the top.
    fillLayer(g, frame, a, b, 0, (lon) => Math.min(depths.topM, depthAt(lon)), shade(color, 1.05));
    return;
  }
  const shallow = mixColor(color, 0xffffff, 0.22);
  const shelf = Math.min(1.5 * BLEND_RAD, widthRad / 3);
  const [shoreA, shoreB] = clipped(from, from + shelf);
  fillGradient(g, frame, pxPerM, shoreA, shoreB, 0, depthAt, shallow, color, (t) => mixColor(shallow, color, smooth((shoreA + t * (shoreB - shoreA) - from) / shelf)));
  const [openA, openB] = clipped(from + shelf, to - shelf);
  fillLayer(g, frame, openA, openB, 0, depthAt, color);
  const [farA, farB] = clipped(to - shelf, to);
  fillGradient(g, frame, pxPerM, farA, farB, 0, depthAt, color, shallow, (t) => mixColor(color, shallow, smooth((farA + t * (farB - farA) - (to - shelf)) / shelf)));
  // Foam along the water's top.
  fillLayer(g, frame, a, b, 0, (lon) => Math.min(depths.topM, depthAt(lon)), mixColor(color, 0xffffff, 0.3));
}

/** The stretches of sea between two body-fixed longitudes, as exact [from, to] longitudes (unwrapped to the window). */
export function biomeSeaIntervals(biomes: readonly BiomeArc[], lonFrom: number, lonTo: number): [number, number][] {
  const out: [number, number][] = [];
  if (lonTo <= lonFrom) return out;
  for (const { arc, from, to } of arcsIn(biomes, lonFrom, lonTo)) {
    if (arc.kind !== 'sea') continue;
    const a = Math.max(from, lonFrom);
    const b = Math.min(to, lonTo);
    if (b > a) out.push([a, b]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

/** The ground layer's colour at a body-fixed longitude, blends included: what `drawBiomes` paints there. `ground` without biomes. */
export function biomeGroundColorAt(biomes: readonly BiomeArc[] | undefined, longitudeRad: number, ground: number): number {
  if (!biomes || biomes.length === 0) return ground;
  const n = biomes.length;
  const lon = wrap(longitudeRad);
  for (let i = 0; i < n; i += 1) {
    const arc = biomes[i]!;
    const into = wrap(lon - arc.fromRad);
    const width = arc.toRad - arc.fromRad;
    if (into >= width) continue;
    const prev = biomes[(i + n - 1) % n]!;
    const next = biomes[(i + 1) % n]!;
    const before = blendWidth(prev, arc) / 2;
    const after = blendWidth(arc, next) / 2;
    const mine = bandColor(arc, ground);
    if (into < before) return mixColor(bandColor(prev, ground), mine, smooth((into + before) / (2 * before)));
    if (width - into < after) return mixColor(mine, bandColor(next, ground), smooth((into - (width - after)) / (2 * after)));
    return mine;
  }
  return ground;
}
