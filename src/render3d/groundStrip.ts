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

/** How much of the sphere to cover: enough for the view, at most a half-turn along and close to a pole across. */
export function stripSpec(viewRadiusM: number, bodyRadiusM: number, along = 220, across = 41): StripSpec {
  const half = Math.min(Math.PI, (viewRadiusM * 2.2) / bodyRadiusM);
  return { along, across, halfAlongRad: half, halfAcrossRad: Math.min(1.45, half) };
}

/**
 * Vertex positions (relative to `focus`, in the scene frame: x, y in the plane, z toward the viewer) and the height of each
 * vertex above the radius, for a grid of `spec.along` × `spec.across` vertices centred on the focus's direction.
 */
export function stripVertices(body: Body, rotationRad: number, focus: Vec2, spec: StripSpec): { positions: Float32Array; heights: Float32Array } {
  const centre = Math.atan2(focus.y, focus.x);
  const positions = new Float32Array(spec.along * spec.across * 3);
  const heights = new Float32Array(spec.along * spec.across);
  let k = 0;
  for (let j = 0; j < spec.across; j += 1) {
    const lat = spec.across === 1 ? 0 : -spec.halfAcrossRad + (2 * spec.halfAcrossRad * j) / (spec.across - 1);
    // The middle row lies exactly in the plane, so the sim's ground is drawn there.
    const latitude = Math.abs(lat) < 1e-12 ? 0 : lat;
    for (let i = 0; i < spec.along; i += 1) {
      const a = centre - spec.halfAlongRad + (2 * spec.halfAlongRad * i) / (spec.along - 1);
      const h = groundHeightM(body, a - rotationRad, latitude);
      const r = body.radiusM + h;
      const c = Math.cos(latitude);
      positions[k * 3] = r * c * Math.cos(a) - focus.x;
      positions[k * 3 + 1] = r * c * Math.sin(a) - focus.y;
      positions[k * 3 + 2] = r * Math.sin(latitude);
      heights[k] = h;
      k += 1;
    }
  }
  return { positions, heights };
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
