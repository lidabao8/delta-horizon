import type { Vec2 } from '../sim/math/vec2';
import type { Body } from '../sim/bodies/system';
import { terrainHeightM } from '../sim/bodies/terrain';

/**
 * The ground of the 3D look (3D look plan, L1, 2026-12-21): a patch of the world's sphere around the camera, rebuilt each frame
 * relative to the focus so no large number reaches the GPU. Along the game's plane (latitude 0) its height is the sim's own
 * terrain (`terrainHeightM`), so a landed ship stands exactly on it. Away from the plane the hills are drawing only: the same
 * terrain read at a shifted longitude, blended in over the first few hundred metres, so the land does not look like one ridge
 * pulled sideways. Pure numbers; the caller turns them into a mesh.
 */

/** How far from the plane (m) the drawing-only hills take over from the sim's own. */
export const DEPTH_BLEND_M = 400;

/** Ground height (m above the radius) at a body-fixed longitude and a latitude (rad). At latitude 0 it is the sim's terrain. */
export function groundHeightM(body: Body, longitudeRad: number, latitudeRad: number): number {
  const own = terrainHeightM(body, longitudeRad);
  if (latitudeRad === 0) return own;
  const offM = Math.abs(latitudeRad) * body.radiusM;
  const w = Math.min(1, offM / DEPTH_BLEND_M);
  const blend = w * w * (3 - 2 * w);
  // A second sample, shifted by the latitude, so the hills change across the plane as well as along it.
  const other = terrainHeightM(body, longitudeRad + latitudeRad * 1.7 + (latitudeRad > 0 ? 0.0013 : -0.0029));
  return own * (1 - blend) + other * blend;
}

export interface StripSpec {
  /** Samples along the plane and across it. */
  readonly along: number;
  readonly across: number;
  /** Half the span along the plane and across it (rad of arc). */
  readonly halfAlongRad: number;
  readonly halfAcrossRad: number;
}

/**
 * How much of the sphere to cover: enough for the view, at most a half-turn along and close to a pole across. The span is
 * rounded up to steps of a quarter octave, so it changes only now and then while zooming and the patch can be kept.
 */
export function stripSpec(viewRadiusM: number, bodyRadiusM: number, along = 160, across = 25): StripSpec {
  const raw = Math.max(1e-9, (viewRadiusM * 2.2) / bodyRadiusM);
  const half = Math.min(Math.PI, 2 ** (Math.ceil(Math.log2(raw) * 4) / 4));
  return { along, across, halfAlongRad: half, halfAcrossRad: Math.min(1.45, half) };
}

/** The patch's centre longitude (body-fixed): the focus's, snapped to the patch's own step so the patch can be kept while it moves. */
export function stripCentreLon(spec: StripSpec, focusLonRad: number): number {
  const step = (2 * spec.halfAlongRad) / (spec.along - 1);
  return Math.round(focusLonRad / step) * step;
}

/**
 * The patch in the body's own frame (it turns with the body): vertex positions relative to `anchor`, the ground point at the
 * centre longitude (so every number stays small), and each vertex's height above the radius. x, y in the plane, z toward the
 * viewer.
 */
export function stripVertices(body: Body, centreLonRad: number, spec: StripSpec): { positions: Float32Array; heights: Float32Array; anchor: Vec2 } {
  const anchorR = body.radiusM + terrainHeightM(body, centreLonRad);
  const anchor = { x: anchorR * Math.cos(centreLonRad), y: anchorR * Math.sin(centreLonRad) };
  const positions = new Float32Array(spec.along * spec.across * 3);
  const heights = new Float32Array(spec.along * spec.across);
  let k = 0;
  for (let j = 0; j < spec.across; j += 1) {
    const lat = spec.across === 1 ? 0 : -spec.halfAcrossRad + (2 * spec.halfAcrossRad * j) / (spec.across - 1);
    // The middle row lies exactly in the plane, so the sim's ground is drawn there.
    const latitude = Math.abs(lat) < 1e-12 ? 0 : lat;
    for (let i = 0; i < spec.along; i += 1) {
      const a = centreLonRad - spec.halfAlongRad + (2 * spec.halfAlongRad * i) / (spec.along - 1);
      const h = groundHeightM(body, a, latitude);
      const r = body.radiusM + h;
      const c = Math.cos(latitude);
      positions[k * 3] = r * c * Math.cos(a) - anchor.x;
      positions[k * 3 + 1] = r * c * Math.sin(a) - anchor.y;
      positions[k * 3 + 2] = r * Math.sin(latitude);
      heights[k] = h;
      k += 1;
    }
  }
  return { positions, heights, anchor };
}

/** Triangle indices for the grid. */
export function stripIndices(spec: StripSpec): Uint32Array {
  const out = new Uint32Array((spec.along - 1) * (spec.across - 1) * 6);
  let k = 0;
  for (let j = 0; j < spec.across - 1; j += 1) {
    for (let i = 0; i < spec.along - 1; i += 1) {
      const a = j * spec.along + i;
      const b = a + 1;
      const c = a + spec.along;
      const d = c + 1;
      out.set([a, b, c, b, d, c], k);
      k += 6;
    }
  }
  return out;
}
