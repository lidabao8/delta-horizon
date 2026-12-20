import type { Graphics } from 'pixi.js';
import { biomeAt, biomeGroundColorAt, type BiomeArc } from '../biomeSurface';
import { shade } from '../palette';
import { mixColor, NIGHT_ALPHA, NIGHT_COLOR } from '../planetShape';
import type { ArcView } from './arc';

/**
 * Background terrain behind the ground (2026-12-20, the user: "add 2.5d stuff to planet surfaces too like mountains or terrain
 * in the background but not too much"). Two soft silhouettes, far mountains and nearer hills, stand on the horizon behind the
 * ground. They are drawn as if they lay a few kilometres behind the plane the rocket flies in, seen by a camera whose distance
 * from that plane is the view's radius: zoomed in they barely slide as the rocket moves and keep a modest size on screen;
 * zoomed out they slide almost with the ground, so they fade away before they could read as ground. They take the colour of the
 * biome they stand on, washed toward the air's colour with distance (airless worlds get darker, cratered ridges and no haze),
 * darken at night, and fade with the camera's height. They stand on the mean height of the ground in view, so the real
 * terrain's nearer hills can hide their feet. Drawing only: nothing stands on them and the sim never sees them.
 */

export type BackdropSurface = 'grass' | 'rock' | 'sand' | 'regolith' | 'scorched';

export interface BackdropLayer {
  /** How far behind the flight plane the layer lies (m). */
  readonly depthM: number;
  /** Its tallest features (m, before the surface kind's scale). */
  readonly amplitudeM: number;
  /** Width of its main features (m). */
  readonly featureM: number;
  /** How much of the air's colour it takes (0 none, 1 all), with air. */
  readonly haze: number;
  /** How dark it is drawn on an airless world (1 as the ground). */
  readonly airlessShade: number;
  readonly seed: number;
}

/** Far mountains first, then the nearer hills in front of them. */
export const BACKDROP_LAYERS: readonly BackdropLayer[] = [
  { depthM: 16_000, amplitudeM: 1_500, featureM: 6_000, haze: 0.68, airlessShade: 0.56, seed: 11 },
  { depthM: 5_000, amplitudeM: 330, featureM: 2_400, haze: 0.42, airlessShade: 0.7, seed: 23 },
];

/** How tall each kind of surface's background terrain is, against the layer's amplitude. */
const KIND_SCALE: Readonly<Record<BackdropSurface, number>> = { grass: 1, rock: 1.3, sand: 0.8, regolith: 0.8, scorched: 0.9 };

/** The camera's height above the ground (m) over which the background fades out. */
export const ALTITUDE_FADE_FROM_M = 3_000;
export const ALTITUDE_FADE_TO_M = 15_000;
/** The share of the ground's slide (see `slideShare`) over which a layer fades out as the view zooms out. */
const SLIDE_FADE_FROM = 0.3;
const SLIDE_FADE_TO = 0.7;

const TWO_PI = 2 * Math.PI;
const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/**
 * How far a layer slides on screen for each metre the ground slides (0–1), and its scale against the flight plane: the camera
 * stands `cameraM` (the view's radius) from the plane, the layer `depthM` behind it.
 */
export const slideShare = (cameraM: number, depthM: number): number => cameraM / (cameraM + depthM);

/** How visible a layer is (0–1): it fades as it slides nearly with the ground, and as the camera climbs. */
export function layerAlpha(share: number, cameraAltitudeM: number): number {
  const zoomFade = 1 - smooth((share - SLIDE_FADE_FROM) / (SLIDE_FADE_TO - SLIDE_FADE_FROM));
  const heightFade = 1 - smooth((cameraAltitudeM - ALTITUDE_FADE_FROM_M) / (ALTITUDE_FADE_TO_M - ALTITUDE_FADE_FROM_M));
  return zoomFade * heightFade;
}

function hash01(k: number): number {
  let x = Math.imul(k | 0, 0x27d4eb2d) ^ 0x165667b1;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise of `t` cells that repeats every `period` cells (so it meets itself round the world), 0–1. */
export function periodicNoise(t: number, period: number, seed: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const s = f * f * (3 - 2 * f);
  const a = ((i % period) + period) % period;
  const b = (a + 1) % period;
  return hash01(a + seed * 7919) * (1 - s) + hash01(b + seed * 7919) * s;
}

/** Cells round the world for features about `featureM` wide (a whole number, so the noise meets itself). */
const cellsRound = (radiusM: number, featureM: number): number => Math.max(6, Math.round((TWO_PI * radiusM) / featureM));

/**
 * The height of a layer's silhouette (m) at a body-fixed longitude: ridged peaks on rock, rounded hills on grass, low and smooth
 * on sand, and on airless worlds (regolith, scorched) worn ridges cut by crater bowls with raised rims. Never quite zero, so a
 * sliver always stands above the ground's own line.
 */
export function layerHeightM(layer: BackdropLayer, kind: BackdropSurface, radiusM: number, longitudeRad: number): number {
  const turns = longitudeRad / TWO_PI;
  const n1 = cellsRound(radiusM, layer.featureM);
  const n2 = cellsRound(radiusM, layer.featureM / 2.7);
  const n3 = cellsRound(radiusM, layer.featureM / 7.3);
  const a = periodicNoise(turns * n1, n1, layer.seed);
  const b = periodicNoise(turns * n2, n2, layer.seed + 1);
  const c = periodicNoise(turns * n3, n3, layer.seed + 2);
  let h: number;
  if (kind === 'rock') {
    // Ridged: sharp crests where the noise crosses its middle.
    const ridge = (v: number) => 1 - Math.abs(2 * v - 1);
    h = 0.6 * ridge(a) ** 1.5 + 0.28 * ridge(b) + 0.12 * c;
  } else if (kind === 'sand') {
    h = 0.75 * a * a + 0.25 * b;
  } else {
    h = 0.58 * a + 0.3 * b + 0.12 * c;
  }
  if (kind === 'regolith' || kind === 'scorched') {
    // Crater bowls: in some cells, a dip with a raised rim on both sides.
    const nc = cellsRound(radiusM, layer.featureM * 0.8);
    const t = turns * nc;
    const cell = Math.floor(t);
    const wrapped = ((cell % nc) + nc) % nc;
    if (hash01(wrapped + layer.seed * 131) < 0.45) {
      const u = 2 * (t - cell) - 1; // −1 … 1 across the cell
      const r = Math.abs(u);
      const depth = 0.2 + 0.25 * hash01(wrapped + layer.seed * 977);
      // A smooth bowl, a soft rim round it, and both gone by the cell's edge so neighbouring cells meet.
      const edge = 1 - smooth((r - 0.8) / 0.2);
      const bowl = -depth * Math.max(0, 1 - (r / 0.7) ** 2) ** 1.5;
      const rim = 0.18 * Math.exp(-(((r - 0.72) / 0.2) ** 2));
      h = h * (1 - 0.5 * edge * (1 - r)) + edge * (bowl + rim);
    }
  }
  return layer.amplitudeM * KIND_SCALE[kind] * Math.max(0.06, Math.min(1.2, h));
}

export interface BackdropStyle {
  readonly surface: BackdropSurface;
  readonly groundColor: number;
  /** The air's colour near the ground; none on an airless world. */
  readonly hazeColor?: number;
  readonly biomes?: readonly BiomeArc[];
  /** The sim's terrain height at a body-fixed longitude (m); the silhouettes stand on it. */
  readonly heightAt?: (longitudeRad: number) => number;
  readonly terrainMaxM?: number;
  /** How dark it is at the camera's spot (0 day, 1 full night: `nightShade`). */
  readonly dark: number;
}

/** A layer's colour over a biome: the biome's ground, washed toward the haze with air, or darkened without, then night. */
export function layerColor(
  layer: BackdropLayer,
  style: BackdropStyle,
  longitudeRad: number,
  kind = style.biomes ? biomeAt(style.biomes, longitudeRad)?.kind : undefined,
): number {
  const ground = kind === 'sea' ? style.groundColor : biomeGroundColorAt(style.biomes, longitudeRad, style.groundColor);
  const day = style.hazeColor !== undefined ? mixColor(shade(ground, 0.86), style.hazeColor, layer.haze) : shade(ground, layer.airlessShade);
  return style.dark > 0 ? mixColor(day, NIGHT_COLOR, NIGHT_ALPHA * style.dark) : day;
}

/** Quantised to steps of 4 per channel, so runs of the same colour share one outline. */
const quantise = (color: number): number => color & 0xfcfcfc;

/**
 * Draws the background silhouettes into `g` (drawn behind the ground, which hides their lower part). `halfAngle` is the half
 * angle of the ground on screen, seen from the body's centre.
 */
export function drawBackdropRidges(
  g: Graphics,
  view: ArcView,
  radiusM: number,
  rotationRad: number,
  halfAngle: number,
  style: BackdropStyle,
): void {
  const focusLon = view.focusAngleRad - rotationRad;
  const groundHereM = style.heightAt ? style.heightAt(focusLon) : 0;
  const altitudeM = view.focusDistanceM - (radiusM + groundHereM);
  const cameraM = view.viewRadiusM;
  const from = view.focusAngleRad - halfAngle;
  const to = view.focusAngleRad + halfAngle;
  // About one sample every 8 px across the ground on screen (the outlines are soft, so that is plenty).
  const samples = Math.min(240, Math.max(24, Math.ceil(((to - from) * radiusM * view.zoom) / 8)));
  // The bottom of each outline, well under the ground (which is drawn over it) and under the bottom of the view.
  const baseR = Math.max(radiusM * 0.5, radiusM - (style.terrainMaxM ?? 0) - view.viewRadiusM * 0.3);
  const angles: number[] = [];
  for (let i = 0; i <= samples; i += 1) angles.push(from + ((to - from) * i) / samples);
  // The silhouettes stand on the mean height of the ground in view, not on each bump of it: nearer hills of the real terrain then
  // hide parts of them, and they bob only as slowly as that mean changes.
  let sumM = 0;
  const probes = 16;
  if (style.heightAt) for (let i = 0; i <= probes; i += 1) sumM += style.heightAt(from + ((to - from) * i) / probes - rotationRad);
  const horizonR = radiusM + sumM / (probes + 1);
  const kind = style.surface;
  for (const layer of BACKDROP_LAYERS) {
    const share = slideShare(cameraM, layer.depthM);
    const alpha = layerAlpha(share, altitudeM);
    if (alpha <= 0.01) continue;
    // Too small on screen to see.
    if (layer.amplitudeM * KIND_SCALE[kind] * share * view.zoom < 2) continue;
    let runStart = 0;
    let runColor = -1;
    const top: number[] = [];
    const flush = (endIndex: number): void => {
      if (top.length < 4) return;
      // The bottom is hidden behind the ground, so a few points along it are enough (chords only dip lower).
      const base: number[] = [];
      const a0 = angles[runStart]!;
      const a1 = angles[endIndex]!;
      for (let j = 8; j >= 0; j -= 1) {
        const a = a0 + ((a1 - a0) * j) / 8;
        base.push(view.centreX + baseR * Math.cos(a), view.centreY + baseR * Math.sin(a));
      }
      g.poly([...top, ...base]).fill({ color: runColor, alpha });
    };
    for (let i = 0; i <= samples; i += 1) {
      const a = angles[i]!;
      // The layer's own longitude: it slides `share` as far as the ground for each step across, and its features are 1/share as wide.
      const lon = focusLon + (a - view.focusAngleRad) / share;
      const biomeKind = style.biomes ? biomeAt(style.biomes, lon)?.kind : undefined;
      // Over a sea the far shore is low and flat.
      const h = biomeKind === 'sea' ? 0.06 * layer.amplitudeM * KIND_SCALE[kind] : layerHeightM(layer, kind, radiusM, lon);
      const r = horizonR + h * share;
      const color = quantise(layerColor(layer, style, lon, biomeKind));
      if (color !== runColor && top.length > 0) {
        // Close the run at this sample and start the next from it, so the pieces meet with no gap.
        top.push(view.centreX + r * Math.cos(a), view.centreY + r * Math.sin(a));
        flush(i);
        top.length = 0;
        runStart = i;
      }
      runColor = color;
      top.push(view.centreX + r * Math.cos(a), view.centreY + r * Math.sin(a));
    }
    flush(samples);
  }
}
