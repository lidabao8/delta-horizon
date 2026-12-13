import type { FillGradient, Graphics, Matrix } from 'pixi.js';
import { laidRamp, makeRamp, rampMatrix, sampledStops, smooth01, type RampStop } from './smoothShade';
import { shade } from './palette';
import { PAD_BLEND_M, PAD_FLAT_M } from '../sim/bodies/terrain';
import { drawGasGiant, drawGasGiantRings, isGasGiantLook, type RingLook } from './gasGiant';
import type { ClipBox } from './patternClip';
import { drawRockyPattern } from './rockyPattern';
import { biomeAt, biomeSeaIntervals, drawBasin, drawBiomes, type BiomeArc } from './biomeSurface';

/**
 * One drawing of a world for every zoom (Milestone LF, SFS style): a flat-colored cross-section whose outline is a polygon
 * of facets at fixed body-fixed longitudes, following the sim's terrain. The flight view's ground, the world seen whole from
 * space, the map and the menu all draw it from here, so a world looks the same from the launch pad to the far side of the
 * system and the view can zoom smoothly from flight into the map. Drawing only.
 *
 * The facets are about `FACET_PX` pixels long at any zoom: the count is a power of two, so each vertex keeps its longitude
 * as the view zooms (vertices only appear or vanish between levels), and from far off a world is a visible polygon.
 */

export const FACET_PX = 3;

/**
 * Vertices round the whole world at a zoom (pixels per metre): a power of two, at least 128, so a world reads as round at
 * any size and a change of level moves nothing by more than a fraction of a pixel. `max` caps a whole outline's cost.
 */
export function facetCount(radiusM: number, pxPerM: number, max = 2 ** 28): number {
  const ideal = (2 * Math.PI * radiusM * pxPerM) / FACET_PX;
  const k = Math.round(Math.log2(Math.max(1, ideal)));
  return Math.min(max, 2 ** Math.min(28, Math.max(7, k)));
}

/** Where and how big a world is drawn. */
export interface PlanetFrame {
  /** The world's centre, in the drawing's units. */
  readonly cx: number;
  readonly cy: number;
  /** Drawing units per metre (1 for the flight view's world container; the zoom for the map's pixels). */
  readonly k: number;
  /** Whether the drawing's y runs down (screen pixels) rather than up (the sim's metres). */
  readonly flip: boolean;
  /** How far the world has turned (rad): body-fixed longitude 0 points this way. */
  readonly rotationRad: number;
  /** An extra turn of the face shapes only, for the look (`planetSpin.ts`): terrain, seas and the pad keep `rotationRad`. */
  readonly faceSpinRad?: number | undefined;
  readonly radiusM: number;
  /** Vertices round the whole world (`facetCount`). */
  readonly n: number;
  /** The sim's terrain height at a body-fixed longitude (m); flat without. */
  readonly heightAt?: ((longitudeRad: number) => number) | undefined;
}

export interface PlanetLook {
  readonly groundColor: number;
  readonly soilColor: number;
  readonly surface?: 'grass' | 'rock' | 'sand' | 'regolith' | 'scorched' | undefined;
  /** Seas on a grass world (drawing only: the sim has no water). */
  readonly seaColor?: number | undefined;
  /** Body-fixed longitude of the launch site: no sea near it. */
  readonly padLongitudeRad?: number | null | undefined;
  /** True for a gas giant: draw cloud bands and no solid rocky crust. */
  readonly gasGiant?: boolean | undefined;
  /** Bright cloud highlight colour, for gas giant bands. */
  readonly cloudColor?: number | undefined;
  /** Sky/haze colour near the cloud tops, for gas giant bands. */
  readonly hazeColor?: number | undefined;
  /** World id, used to pick each giant's band and ring preset. */
  readonly planetId?: string | undefined;
  /** Planetary rings (e.g. Titanus); defaults from `planetId` when omitted. */
  readonly rings?: RingLook | undefined;
  /** Crush-floor depth below cloud tops (m), for gas giant close-up strata. */
  readonly floorDepthM?: number | undefined;
  /** The world's biomes (its science regions with their looks, `biomeSurface.ts`); seas then come from these, not from noise. */
  readonly biomes?: readonly BiomeArc[] | undefined;
}

const TWO_PI = 2 * Math.PI;

/** The height of the drawn (faceted) surface at a body-fixed longitude: the terrain at the two vertices either side, joined straight. */
export function facetHeightM(frame: PlanetFrame, longitudeRad: number): number {
  const heightAt = frame.heightAt;
  if (!heightAt) return 0;
  const t = (longitudeRad / TWO_PI) * frame.n;
  const i = Math.floor(t);
  const f = t - i;
  const a = heightAt((i * TWO_PI) / frame.n);
  if (f < 1e-9) return a;
  return a + (heightAt(((i + 1) * TWO_PI) / frame.n) - a) * f;
}

function emit(out: number[], frame: PlanetFrame, longitudeRad: number, depthM: number, height: number): void {
  const r = (frame.radiusM + height - depthM) * frame.k;
  const a = longitudeRad + frame.rotationRad;
  out.push(frame.cx + r * Math.cos(a), frame.cy + (frame.flip ? -r : r) * Math.sin(a));
}

/**
 * Points along the surface, `depthM` below it, between two world angles (either way round): the ends where asked, and every
 * facet vertex between them, so every layer and every zoom shares the same corners.
 */
export function pushSurface(out: number[], frame: PlanetFrame, fromRad: number, toRad: number, depthM = 0): void {
  const step = TWO_PI / frame.n;
  const lonFrom = fromRad - frame.rotationRad;
  const lonTo = toRad - frame.rotationRad;
  const vertexHeight = (i: number) => (frame.heightAt ? frame.heightAt(i * step) : 0);
  emit(out, frame, lonFrom, depthM, facetHeightM(frame, lonFrom));
  if (Math.abs(lonTo - lonFrom) / step > 40_000) {
    // Far more vertices than could ever be seen: a straight join is as good.
  } else if (lonTo >= lonFrom) {
    for (let i = Math.floor(lonFrom / step) + 1; i * step < lonTo; i += 1) emit(out, frame, i * step, depthM, vertexHeight(i));
  } else {
    for (let i = Math.ceil(lonFrom / step) - 1; i * step > lonTo; i -= 1) emit(out, frame, i * step, depthM, vertexHeight(i));
  }
  emit(out, frame, lonTo, depthM, facetHeightM(frame, lonTo));
}

/** The whole outline, `depthM` below the surface: one point per facet vertex. */
export function pushLoop(out: number[], frame: PlanetFrame, depthM = 0): void {
  const step = TWO_PI / frame.n;
  for (let i = 0; i < frame.n; i += 1) emit(out, frame, i * step, depthM, frame.heightAt ? frame.heightAt(i * step) : 0);
}

/** A ring of the same facets at a radius, without terrain (the atmosphere's bands, a star). */
export function pushRing(out: number[], frame: PlanetFrame, radiusM: number): void {
  const step = TWO_PI / frame.n;
  for (let i = 0; i < frame.n; i += 1) {
    const a = i * step + frame.rotationRad;
    const r = radiusM * frame.k;
    out.push(frame.cx + r * Math.cos(a), frame.cy + (frame.flip ? -r : r) * Math.sin(a));
  }
}

function hash01(k: number): number {
  let x = Math.imul(k | 0, 0x27d4eb2d) ^ 0x165667b1;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** No sea within this distance of the launch site (m). */
const SEA_CLEAR_M = 2 * (PAD_FLAT_M + PAD_BLEND_M);
const SEA_CELL_M = 22_000;

const SEA_LEVEL = 0.34;
const seaPeriod = (radiusM: number) => Math.max(1, Math.round((TWO_PI * radiusM) / SEA_CELL_M));
const seaCell = (i: number, period: number) => hash01((((i % period) + period) % period) + 3 * 7919);
/** The inverse of smoothstep on [0, 1]. */
const unsmooth = (s: number) => 0.5 - Math.sin(Math.asin(Math.max(-1, Math.min(1, 1 - 2 * s))) / 3);

/**
 * The stretches of sea between two body-fixed longitudes, as exact [from, to] longitudes: the same noise as `isSea`, with its
 * shorelines solved exactly, so seas keep their size and place at every zoom and level of detail.
 */
export function seaIntervals(look: PlanetLook, radiusM: number, lonFrom: number, lonTo: number): [number, number][] {
  if (look.biomes && look.biomes.length > 0) return biomeSeaIntervals(look.biomes, lonFrom, lonTo);
  if (look.surface !== 'grass' || look.seaColor === undefined || lonTo <= lonFrom) return [];
  const period = seaPeriod(radiusM);
  const cellRad = TWO_PI / period;
  const out: [number, number][] = [];
  const add = (a: number, b: number) => {
    const from = Math.max(a, lonFrom);
    const to = Math.min(b, lonTo);
    if (to <= from) return;
    const last = out[out.length - 1];
    if (last && from - last[1] < 1e-12) last[1] = to;
    else out.push([from, to]);
  };
  for (let i = Math.floor(lonFrom / cellRad); i * cellRad < lonTo; i += 1) {
    const v0 = seaCell(i, period);
    const v1 = seaCell(i + 1, period);
    const a = i * cellRad;
    const b = (i + 1) * cellRad;
    if (v0 < SEA_LEVEL && v1 < SEA_LEVEL) add(a, b);
    else if (v0 < SEA_LEVEL || v1 < SEA_LEVEL) {
      const f = unsmooth((SEA_LEVEL - v0) / (v1 - v0));
      if (v0 < SEA_LEVEL) add(a, a + f * cellRad);
      else add(a + f * cellRad, b);
    }
  }
  // No sea near the launch site.
  const pad = look.padLongitudeRad;
  if (pad === undefined || pad === null) return out;
  const clearRad = SEA_CLEAR_M / radiusM;
  let result = out;
  for (let k = Math.floor((lonFrom - pad - clearRad) / TWO_PI); k <= Math.ceil((lonTo - pad + clearRad) / TWO_PI); k += 1) {
    const c = pad + k * TWO_PI;
    const next: [number, number][] = [];
    for (const [a, b] of result) {
      if (b <= c - clearRad || a >= c + clearRad) next.push([a, b]);
      else {
        if (a < c - clearRad) next.push([a, c - clearRad]);
        if (b > c + clearRad) next.push([c + clearRad, b]);
      }
    }
    result = next;
  }
  return result;
}

/** Whether a body-fixed longitude is sea, on a grass world with seas: broad stretches, never near the pad. Wraps round the world. */
export function isSea(look: PlanetLook, radiusM: number, longitudeRad: number): boolean {
  if (look.biomes && look.biomes.length > 0) return biomeAt(look.biomes, longitudeRad)?.kind === 'sea';
  if (look.surface !== 'grass' || look.seaColor === undefined) return false;
  const lon = ((longitudeRad % TWO_PI) + TWO_PI) % TWO_PI;
  if (look.padLongitudeRad !== undefined && look.padLongitudeRad !== null) {
    let d = lon - look.padLongitudeRad;
    d -= TWO_PI * Math.round(d / TWO_PI);
    if (Math.abs(d) * radiusM < SEA_CLEAR_M) return false;
  }
  const period = seaPeriod(radiusM);
  const t = (lon / TWO_PI) * period;
  const i = Math.floor(t);
  const f = t - i;
  const s = f * f * (3 - 2 * f);
  const v = seaCell(i, period) * (1 - s) + seaCell(i + 1, period) * s;
  return v < SEA_LEVEL;
}

/** Mixes two colours: 0 gives `a`, 1 gives `b`. */
export function mixColor(a: number, b: number, t: number): number {
  const ch = (shift: number) => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** The ground layer (where the biomes show), the dirt under it and the deep interior, as shares of the radius. */
export const GROUND_SHARE = 0.035;
export const DIRT_SHARE = 0.07;
export const CORE_SHARE = 0.11;

/**
 * The layers under the surface, as depths (m): a lit top strip, the ground, dirt, soil and the deep interior. The ground, dirt
 * and interior are fixed shares of the radius (2026-12-13, the user: the ring of oceans and biomes "changes thickness when
 * zooming, make it not"), so the ring keeps its size against the world at every zoom; only the lit strip, a line about 3 px
 * thick, follows the zoom.
 */
export function layerDepths(radiusM: number, pxPerM: number): { topM: number; groundM: number; dirtM: number; coreM: number } {
  const topM = Math.min(Math.max(0.5, 3 / pxPerM), 0.01 * radiusM);
  return { topM, groundM: GROUND_SHARE * radiusM, dirtM: DIRT_SHARE * radiusM, coreM: CORE_SHARE * radiusM };
}

/**
 * The thin strips at the very surface that follow the zoom (a lit line and a band a few pixels deep), for marks drawn along the
 * ground close up, such as the speed bands. The world's layers themselves use `layerDepths`.
 */
export function surfaceStripDepths(radiusM: number, pxPerM: number): { topM: number; groundM: number } {
  return {
    topM: Math.min(Math.max(0.5, 3 / pxPerM), 0.01 * radiusM),
    groundM: Math.min(Math.max(1.5, 6 / pxPerM), GROUND_SHARE * radiusM),
  };
}

/** The colours of those layers. */
export function layerColors(look: PlanetLook): { top: number; ground: number; dirt: number; soil: number; core: number } {
  const subtle = look.surface !== undefined;
  return {
    top: subtle ? shade(look.groundColor, 1.08) : look.groundColor,
    ground: look.groundColor,
    dirt: mixColor(look.groundColor, look.soilColor, 0.62),
    soil: look.soilColor,
    core: shade(mixColor(look.groundColor, look.soilColor, 0.45), 0.7),
  };
}

/**
 * Draws a world's layers: the whole world when `arc` is null, or only the arc between two world angles, closed far below
 * at `arc.deepRadiusM` (the flight view close to the ground; `arc.box`, the view's box, keeps the face shapes near it).
 * The face shapes of the world (`rockyPattern.ts`) in the crust, and seas on the facets that are sea.
 */
export function drawPlanet(
  g: Graphics,
  frame: PlanetFrame,
  look: PlanetLook,
  pxPerM: number,
  arc: { fromRad: number; toRad: number; deepRadiusM: number; box?: ClipBox | undefined } | null,
): void {
  if (isGasGiantLook(look)) {
    if (arc) {
      drawGasGiant(g, g, frame, look, pxPerM, arc);
      return;
    }
    drawGasGiantRings(g, frame, look, 'back');
    drawGasGiant(g, g, frame, look, pxPerM, null);
    drawGasGiantRings(g, frame, look, 'front');
    return;
  }
  const depths = layerDepths(frame.radiusM, pxPerM);
  const colors = layerColors(look);
  const layers: [number, number][] = [
    [0, colors.top],
    [depths.topM, colors.ground],
    [depths.groundM, colors.dirt],
    [depths.dirtM, colors.soil],
    [depths.coreM, colors.core],
  ];
  for (const [depthM, color] of layers) {
    const points: number[] = [];
    if (arc) {
      if (frame.radiusM - depthM <= arc.deepRadiusM) continue;
      pushSurface(points, frame, arc.fromRad, arc.toRad, depthM);
      const r = arc.deepRadiusM * frame.k;
      for (const a of [arc.toRad, arc.fromRad]) points.push(frame.cx + r * Math.cos(a), frame.cy + (frame.flip ? -r : r) * Math.sin(a));
    } else {
      pushLoop(points, frame, depthM);
    }
    g.poly(points).fill(color);
  }
  // The world's face: its own plates, veins and craters, in the crust under the ground and dirt, at every zoom.
  drawRockyPattern(g, frame, look, depths.dirtM, pxPerM, arc);
  if (look.biomes && look.biomes.length > 0) {
    const window = arc ? { fromLon: Math.min(arc.fromRad, arc.toRad) - frame.rotationRad, toLon: Math.max(arc.fromRad, arc.toRad) - frame.rotationRad } : null;
    drawBiomes(g, frame, look.biomes, look.groundColor, depths, pxPerM, window);
  } else {
    drawSeas(g, frame, look, depths, pxPerM, arc);
  }
}

/** Sea on its exact stretches of coast (`seaIntervals`), for a world without biomes: each a basin thinning to its shores. */
function drawSeas(g: Graphics, frame: PlanetFrame, look: PlanetLook, depths: ReturnType<typeof layerDepths>, pxPerM: number, arc: { fromRad: number; toRad: number } | null): void {
  if (look.surface !== 'grass' || look.seaColor === undefined) return;
  const lonFrom = arc ? Math.min(arc.fromRad, arc.toRad) - frame.rotationRad : 0;
  const lonTo = arc ? Math.max(arc.fromRad, arc.toRad) - frame.rotationRad : TWO_PI;
  // Whole stretches, so each basin is shaped by its own shores even where the view cuts it.
  const reach = 0.2;
  for (const [lonA, lonB] of seaIntervals(look, frame.radiusM, lonFrom - reach, lonTo + reach)) {
    drawBasin(g, frame, 'sea', lonA, lonB, look.seaColor, depths, pxPerM, lonFrom, lonTo);
  }
}

/** How dark the ground is where the star stands at `cosSun` from straight up (1 overhead, −1 at midnight): 0 by day, 1 at night. */
export function nightShade(cosSun: number): number {
  const t = Math.min(1, Math.max(0, (0.1 - cosSun) / 0.3));
  return t * t * (3 - 2 * t);
}

export const NIGHT_COLOR = 0x040818;
export const NIGHT_ALPHA = 0.62;
/** Slices of the stepped night, kept only where no ramp can be made (the unit tests). */
const NIGHT_STEPS = 28;
/** Where dusk begins and night is full, as the cosine of the angle from the star (`nightShade`). */
const DUSK_COS = 0.1;
const NIGHT_COS = -0.2;

let nightRamp: FillGradient | null | undefined;

/** The night's ramp: clear at dusk's start, deepening along `nightShade` to full night. Made once. */
function getNightRamp(): FillGradient | null {
  if (nightRamp === undefined) {
    nightRamp = makeRamp(sampledStops(24, (t) => ({ color: NIGHT_COLOR, alpha: NIGHT_ALPHA * smooth01(t) })));
  }
  return nightRamp;
}

/**
 * The night's ramp laid on a world (2026-12-13, the user: a smooth gradient between the dark and light sides, not steps):
 * from the line where dusk begins to the line where night is full, both straight across the world square to the star, so
 * every point is as dark as `nightShade` of its place. Exported for tests.
 */
export function nightRampMatrix(frame: PlanetFrame, sunRad: number): Matrix {
  const R = frame.radiusM * frame.k;
  const sx = Math.cos(sunRad);
  const sy = (frame.flip ? -1 : 1) * Math.sin(sunRad);
  return rampMatrix(frame.cx + sx * DUSK_COS * R, frame.cy + sy * DUSK_COS * R, -sx, -sy, (DUSK_COS - NIGHT_COS) * R);
}

/**
 * The night side: darkness that deepens smoothly across dusk into night (`nightShade`). `sunRad` is the direction from the
 * world's centre to the star in the sim's axes (y up). With `arc`, only that piece of the world (the flight view near the
 * ground), closed far below at `arc.deepRadiusM`. One shape filled with a smooth ramp; where no ramp can be made, thin
 * slices a step darker each.
 */
export function drawNight(g: Graphics, frame: PlanetFrame, sunRad: number, arc: { fromRad: number; toRad: number; deepRadiusM: number } | null = null): void {
  const away = sunRad + Math.PI;
  // Where dusk begins, as an angle either side of `away`: everything nearer `away` is in shade.
  const reach = Math.acos(-DUSK_COS);
  const ramp = getNightRamp();
  if (ramp) {
    const pieces: { from: number; to: number }[] = [];
    if (!arc) pieces.push({ from: away - reach, to: away + reach });
    else {
      const lo = Math.min(arc.fromRad, arc.toRad);
      const hi = Math.max(arc.fromRad, arc.toRad);
      for (let turn = -2; turn <= 2; turn += 1) {
        const from = Math.max(lo, away - reach + turn * TWO_PI);
        const to = Math.min(hi, away + reach + turn * TWO_PI);
        if (to > from) pieces.push({ from, to });
      }
    }
    const r = arc ? arc.deepRadiusM * frame.k : 0;
    for (const piece of pieces) {
      const points: number[] = [];
      pushSurface(points, frame, piece.from, piece.to, 0);
      // Whole, the chord closes it; a piece of the world closes far below.
      if (arc) for (const a of [piece.to, piece.from]) points.push(frame.cx + r * Math.cos(a), frame.cy + (frame.flip ? -r : r) * Math.sin(a));
      g.poly(points).fill(laidRamp(ramp, nightRampMatrix(frame, sunRad)));
    }
    return;
  }
  drawSteppedNight(g, frame, sunRad, arc);
}

/** The night in thin slices (no ramp): each slice the band between two chords, a step darker than the last. */
function drawSteppedNight(g: Graphics, frame: PlanetFrame, sunRad: number, arc: { fromRad: number; toRad: number; deepRadiusM: number } | null): void {
  const away = sunRad + Math.PI;
  // Slice k covers cosines of the angle from the star between c0 and c1; its angles from `away` are acos(-c).
  const edges: number[] = [];
  for (let k = 0; k <= NIGHT_STEPS; k += 1) edges.push(DUSK_COS - ((DUSK_COS - NIGHT_COS) * k) / NIGHT_STEPS);
  const pieces: { from: number; to: number; alpha: number }[] = [];
  for (let k = 0; k < NIGHT_STEPS; k += 1) {
    const c0 = edges[k]!;
    const c1 = edges[k + 1]!;
    const alpha = NIGHT_ALPHA * nightShade((c0 + c1) / 2);
    const outer = Math.acos(-c0); // farther from `away`
    const inner = Math.acos(-c1);
    pieces.push({ from: away + inner, to: away + outer, alpha }, { from: away - outer, to: away - inner, alpha });
  }
  const deep = Math.acos(-edges[NIGHT_STEPS]!);
  if (!arc) {
    for (let k = 0; k < NIGHT_STEPS; k += 1) {
      const a = pieces[2 * k]!;
      const b = pieces[2 * k + 1]!;
      if (a.alpha < 0.004) continue;
      const points: number[] = [];
      pushSurface(points, frame, a.from, a.to, 0);
      pushSurface(points, frame, b.from, b.to, 0);
      g.poly(points).fill({ color: NIGHT_COLOR, alpha: a.alpha });
    }
    const cap: number[] = [];
    pushSurface(cap, frame, away - deep, away + deep, 0);
    g.poly(cap).fill({ color: NIGHT_COLOR, alpha: NIGHT_ALPHA });
    return;
  }
  pieces.push({ from: away - deep, to: away + deep, alpha: NIGHT_ALPHA });
  const lo = Math.min(arc.fromRad, arc.toRad);
  const hi = Math.max(arc.fromRad, arc.toRad);
  const r = arc.deepRadiusM * frame.k;
  for (const piece of pieces) {
    if (piece.alpha < 0.004) continue;
    for (let turn = -2; turn <= 2; turn += 1) {
      const from = Math.max(lo, piece.from + turn * TWO_PI);
      const to = Math.min(hi, piece.to + turn * TWO_PI);
      if (to <= from) continue;
      const points: number[] = [];
      pushSurface(points, frame, from, to, 0);
      for (const a of [to, from]) points.push(frame.cx + r * Math.cos(a), frame.cy + (frame.flip ? -r : r) * Math.sin(a));
      g.poly(points).fill({ color: NIGHT_COLOR, alpha: piece.alpha });
    }
  }
}

/** One band of a world's atmosphere seen from outside (`atmosphereRings`): a disc out to `altitudeM`, drawn translucent. */
export interface AtmosphereBand {
  readonly altitudeM: number;
  readonly color: number;
  readonly alpha: number;
}

/**
 * The atmosphere's look from the surface (offset 0) to its top (offset 1): what the nested bands add up to at each height,
 * joined smoothly instead of in steps. Exported for tests.
 */
export function atmosphereStops(rings: readonly AtmosphereBand[]): RampStop[] {
  // The glow fades out a little past the top band, so it looks as big as the stepped drawing's faint last step did.
  const top = Math.max(1, ...rings.map((r) => r.altitudeM)) * ATMOSPHERE_FADE;
  // The bands, outermost first (the order they were painted, each over the last).
  const sorted = [...rings].sort((a, b) => b.altitudeM - a.altitudeM);
  const atHeight = (h: number): { color: number; alpha: number } => {
    let alpha = 0;
    let r = 0;
    let gr = 0;
    let b = 0;
    for (const ring of sorted) {
      if (ring.altitudeM <= h) continue;
      const a = ring.alpha;
      const next = a + alpha * (1 - a);
      if (next <= 0) continue;
      const w = (alpha * (1 - a)) / next;
      r = ((ring.color >> 16) & 255) * (a / next) + r * w;
      gr = ((ring.color >> 8) & 255) * (a / next) + gr * w;
      b = (ring.color & 255) * (a / next) + b * w;
      alpha = next;
    }
    return { color: (Math.round(r) << 16) | (Math.round(gr) << 8) | Math.round(b), alpha };
  };
  // One stop in the middle of each step of the stepped drawing, the surface's value at the bottom, clear at the top.
  const heights = sorted.map((ring) => ring.altitudeM).reverse();
  const stops: RampStop[] = [{ offset: 0, ...atHeight(0) }];
  let below = 0;
  for (const h of heights) {
    const mid = (below + h) / 2;
    if (mid > 0) stops.push({ offset: mid / top, ...atHeight(mid) });
    below = h;
  }
  const last = stops[stops.length - 1]!;
  stops.push({ offset: 1, color: last.color, alpha: 0 });
  return stops;
}

const atmosphereRamps = new Map<string, FillGradient | null>();
/** How far past its top band the atmosphere's glow fades out (a share of the top's height). */
const ATMOSPHERE_FADE = 1.08;
/** Wedges round the atmosphere, each with the ramp laid along its middle (too few to see: the ramp bends 6° between them). */
const ATMOSPHERE_WEDGES = 64;

/**
 * The atmosphere seen from outside: one smooth glow from the surface to its top (2026-12-13, the user: smooth gradients,
 * not steps), on the same facets as the world's outline. Where no ramp can be made, nested bands each a little bigger and
 * fainter.
 */
export function drawAtmosphereBands(
  g: Graphics,
  frame: PlanetFrame,
  rings: readonly AtmosphereBand[],
  arc: { fromRad: number; toRad: number } | null = null,
): boolean {
  const key = rings.map((r) => `${r.altitudeM}:${r.color}:${r.alpha.toFixed(4)}`).join('|');
  let ramp = atmosphereRamps.get(key);
  if (ramp === undefined) {
    ramp = makeRamp(atmosphereStops(rings));
    atmosphereRamps.set(key, ramp);
  }
  const topM = Math.max(0, ...rings.map((r) => r.altitudeM));
  if (!ramp || topM <= 0) {
    // A piece without a ramp is the caller's to draw (it closes its own bands below the screen).
    if (arc) return false;
    for (const ring of rings) {
      const points: number[] = [];
      pushRing(points, frame, frame.radiusM + ring.altitudeM);
      g.poly(points).fill({ color: ring.color, alpha: ring.alpha });
    }
    return true;
  }
  const n = frame.n;
  const per = Math.max(1, Math.ceil(n / ATMOSPHERE_WEDGES));
  const step = TWO_PI / n;
  if (arc) {
    // 2026-12-13 (combined): only the wedge the screen shows (the map zoomed in close), with the same smooth ramp.
    drawAtmosphereArc(g, frame, ramp, topM, arc, per * step);
    return true;
  }
  const outer = (frame.radiusM + topM * ATMOSPHERE_FADE) * frame.k;
  // The inner edge lies under the world (its lowest valleys included); the ramp starts at the surface.
  const inner = frame.radiusM * 0.9 * frame.k;
  const length = Math.max(1, topM) * ATMOSPHERE_FADE * frame.k;
  const sy = frame.flip ? -1 : 1;
  for (let i0 = 0; i0 < n; i0 += per) {
    const i1 = Math.min(n, i0 + per);
    const points: number[] = [];
    for (let i = i0; i <= i1; i += 1) {
      const a = i * step + frame.rotationRad;
      points.push(frame.cx + outer * Math.cos(a), frame.cy + sy * outer * Math.sin(a));
    }
    for (let i = i1; i >= i0; i -= 1) {
      const a = i * step + frame.rotationRad;
      points.push(frame.cx + inner * Math.cos(a), frame.cy + sy * inner * Math.sin(a));
    }
    const mid = ((i0 + i1) / 2) * step + frame.rotationRad;
    const ex = Math.cos(mid);
    const ey = sy * Math.sin(mid);
    const R = frame.radiusM * frame.k;
    g.poly(points).fill(laidRamp(ramp, rampMatrix(frame.cx + ex * R, frame.cy + ey * R, ex, ey, length)));
  }
  return true;
}

/** The smooth atmosphere glow over a wedge of a world only, in wedges about as wide as the whole glow's. */
function drawAtmosphereArc(g: Graphics, frame: PlanetFrame, ramp: FillGradient, topM: number, arc: { fromRad: number; toRad: number }, spanRad: number): void {
  const lo = Math.min(arc.fromRad, arc.toRad);
  const hi = Math.max(arc.fromRad, arc.toRad);
  const outer = (frame.radiusM + topM * ATMOSPHERE_FADE) * frame.k;
  const inner = frame.radiusM * 0.9 * frame.k;
  const length = Math.max(1, topM) * ATMOSPHERE_FADE * frame.k;
  const sy = frame.flip ? -1 : 1;
  const R = frame.radiusM * frame.k;
  const pieces = Math.max(1, Math.ceil((hi - lo) / spanRad));
  // Enough corners per wedge that its edges stay round at the screen's scale.
  const facetRad = TWO_PI / frame.n;
  for (let p = 0; p < pieces; p += 1) {
    const a0 = lo + ((hi - lo) * p) / pieces;
    const a1 = lo + ((hi - lo) * (p + 1)) / pieces;
    const corners = Math.max(1, Math.min(512, Math.ceil((a1 - a0) / facetRad)));
    const points: number[] = [];
    for (let i = 0; i <= corners; i += 1) {
      const a = a0 + ((a1 - a0) * i) / corners;
      points.push(frame.cx + outer * Math.cos(a), frame.cy + sy * outer * Math.sin(a));
    }
    for (let i = corners; i >= 0; i -= 1) {
      const a = a0 + ((a1 - a0) * i) / corners;
      points.push(frame.cx + inner * Math.cos(a), frame.cy + sy * inner * Math.sin(a));
    }
    const mid = (a0 + a1) / 2;
    const ex = Math.cos(mid);
    const ey = sy * Math.sin(mid);
    g.poly(points).fill(laidRamp(ramp, rampMatrix(frame.cx + ex * R, frame.cy + ey * R, ex, ey, length)));
  }
}
