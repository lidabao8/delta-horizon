import type { Graphics } from 'pixi.js';
import { shade } from './palette';
import { PAD_BLEND_M, PAD_FLAT_M } from '../sim/bodies/terrain';

/**
 * One drawing of a world for every zoom (Milestone LF, SFS style): a flat-colored cross-section whose outline is a polygon
 * of facets at fixed body-fixed longitudes, following the sim's terrain. The flight view's ground, the world seen whole from
 * space, the map and the menu all draw it from here, so a world looks the same from the launch pad to the far side of the
 * system and the view can zoom smoothly from flight into the map. Drawing only.
 *
 * The facets are about `FACET_PX` pixels long at any zoom: the count is a power of two, so each vertex keeps its longitude
 * as the view zooms (vertices only appear or vanish between levels), and from far off a world is a visible polygon.
 */

export const FACET_PX = 30;

/** Vertices round the whole world at a zoom (pixels per metre): a power of two, at least 8. */
export function facetCount(radiusM: number, pxPerM: number): number {
  const ideal = (2 * Math.PI * radiusM * pxPerM) / FACET_PX;
  const k = Math.round(Math.log2(Math.max(1, ideal)));
  return 2 ** Math.min(28, Math.max(3, k));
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

/** Whether a body-fixed longitude is sea, on a grass world with seas: broad stretches, never near the pad. Wraps round the world. */
export function isSea(look: PlanetLook, radiusM: number, longitudeRad: number): boolean {
  if (look.surface !== 'grass' || look.seaColor === undefined) return false;
  const lon = ((longitudeRad % TWO_PI) + TWO_PI) % TWO_PI;
  if (look.padLongitudeRad !== undefined && look.padLongitudeRad !== null) {
    let d = lon - look.padLongitudeRad;
    d -= TWO_PI * Math.round(d / TWO_PI);
    if (Math.abs(d) * radiusM < SEA_CLEAR_M) return false;
  }
  const period = Math.max(1, Math.round((TWO_PI * radiusM) / SEA_CELL_M));
  const t = (lon / TWO_PI) * period;
  const i = Math.floor(t);
  const f = t - i;
  const s = f * f * (3 - 2 * f);
  const v = hash01((i % period) + 3 * 7919) * (1 - s) + hash01(((i + 1) % period) + 3 * 7919) * s;
  return v < 0.34;
}

/** Mixes two colours: 0 gives `a`, 1 gives `b`. */
export function mixColor(a: number, b: number, t: number): number {
  const ch = (shift: number) => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** The layers under the surface, as depths (m) at a zoom: a lit top strip, the ground, dirt, soil and the deep interior. */
export function layerDepths(radiusM: number, pxPerM: number): { topM: number; groundM: number; dirtM: number; coreM: number } {
  const topM = Math.min(Math.max(0.5, 3 / pxPerM), 0.02 * radiusM);
  const groundM = Math.min(Math.max(1.5, 6 / pxPerM), 0.04 * radiusM);
  const dirtM = groundM + Math.min(Math.max(3, 18 / pxPerM), 0.08 * radiusM);
  const coreM = Math.max(dirtM * 1.6, 0.06 * radiusM);
  return { topM, groundM, dirtM, coreM };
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
 * at `arc.deepRadiusM` (the flight view close to the ground). Seas on the facets that are sea.
 */
export function drawPlanet(g: Graphics, frame: PlanetFrame, look: PlanetLook, pxPerM: number, arc: { fromRad: number; toRad: number; deepRadiusM: number } | null): void {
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
  drawSeas(g, frame, look, depths, arc);
}

/** Sea on each facet whose middle is sea: deep water over the ground and dirt, with a pale line at the top. */
function drawSeas(g: Graphics, frame: PlanetFrame, look: PlanetLook, depths: ReturnType<typeof layerDepths>, arc: { fromRad: number; toRad: number } | null): void {
  if (look.surface !== 'grass' || look.seaColor === undefined) return;
  const step = TWO_PI / frame.n;
  const lonFrom = arc ? Math.min(arc.fromRad, arc.toRad) - frame.rotationRad : 0;
  const lonTo = arc ? Math.max(arc.fromRad, arc.toRad) - frame.rotationRad : TWO_PI;
  const first = Math.floor(lonFrom / step);
  const last = Math.ceil(lonTo / step);
  if (last - first > 4096) return;
  const foam = mixColor(look.seaColor, 0xffffff, 0.3);
  for (let i = first; i < last; i += 1) {
    if (!isSea(look, frame.radiusM, (i + 0.5) * step)) continue;
    const a = Math.max(lonFrom, i * step) + frame.rotationRad;
    const b = Math.min(lonTo, (i + 1) * step) + frame.rotationRad;
    const water: number[] = [];
    pushSurface(water, frame, a, b, 0);
    pushSurface(water, frame, b, a, depths.dirtM);
    g.poly(water).fill(look.seaColor);
    const top: number[] = [];
    pushSurface(top, frame, a, b, 0);
    pushSurface(top, frame, b, a, depths.topM);
    g.poly(top).fill(foam);
  }
}

/**
 * The night side: the half of the world away from its star, in two flat steps (SFS style, no gradient), following the facets.
 * `sunRad` is the direction from the world's centre to the star in the sim's axes (y up).
 */
export function drawNight(g: Graphics, frame: PlanetFrame, sunRad: number): void {
  const away = sunRad + Math.PI;
  for (const [spread, alpha] of [[Math.PI / 2 + 0.1, 0.2], [Math.PI / 2 - 0.1, 0.28]] as const) {
    const points: number[] = [];
    pushSurface(points, frame, away - spread, away + spread, 0);
    g.poly(points).fill({ color: 0x02040a, alpha });
  }
}

/** The atmosphere seen from outside: bands of the same facets, each a little bigger and fainter. */
export function drawAtmosphereBands(g: Graphics, frame: PlanetFrame, rings: readonly { altitudeM: number; color: number; alpha: number }[]): void {
  for (const ring of rings) {
    const points: number[] = [];
    pushRing(points, frame, frame.radiusM + ring.altitudeM);
    g.poly(points).fill({ color: ring.color, alpha: ring.alpha });
  }
}
