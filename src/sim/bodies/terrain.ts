import type { Vec2 } from '../math/vec2';
import { bodyRotationAt } from './rotation';
import type { Body } from './system';

/**
 * Real terrain (Milestone LF, B3.4). A body may have smooth hills: a height above its radius at each body-fixed
 * longitude, from deterministic value noise, so the same world always has the same hills. Flat around a launch site.
 * A body with no terrain is a smooth sphere: every function here then gives exactly its radius, so nothing moves.
 *
 * Pure and cheap: called for every contact corner every step near the ground.
 */

/** No hills within this distance of a launch site (m along the ground), then they rise over the next stretch. */
export const PAD_FLAT_M = 3000;
export const PAD_BLEND_M = 2000;

function hash01(k: number): number {
  let x = Math.imul(k | 0, 0x27d4eb2d) ^ 0x165667b1;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Smooth (C1) value noise, 0–1, of a position measured in cells; wraps after `period` cells so the world closes up. */
function noise(t: number, period: number, seed: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const s = f * f * (3 - 2 * f);
  const wrap = (n: number) => ((n % period) + period) % period;
  return hash01(wrap(i) + seed * 7919) * (1 - s) + hash01(wrap(i + 1) + seed * 7919) * s;
}

/** How much of the hills' height applies at a longitude: 0 at a launch site, rising to 1 a few kilometres away. */
export function padFlatness(body: Body, longitudeRad: number): number {
  if (!body.launchSite) return 1;
  let d = longitudeRad - body.launchSite.longitudeRad;
  d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
  const metres = Math.abs(d) * body.radiusM;
  if (metres <= PAD_FLAT_M) return 0;
  const t = Math.min(1, (metres - PAD_FLAT_M) / PAD_BLEND_M);
  return t * t * (3 - 2 * t);
}

/** Height of the ground above the body's radius at a body-fixed longitude (m); 0 everywhere on a body with no terrain. */
export function terrainHeightM(body: Body, longitudeRad: number): number {
  const terrain = body.terrain;
  if (!terrain) return 0;
  const circumferenceM = 2 * Math.PI * body.radiusM;
  const lon = ((longitudeRad % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const along = lon * body.radiusM;
  let h = 0;
  let weight = 0;
  for (const [scale, w] of [[1, 0.6], [0.37, 0.28], [0.13, 0.12]] as const) {
    const cell = terrain.wavelengthM * scale;
    const period = Math.max(1, Math.round(circumferenceM / cell));
    h += w * noise((along / circumferenceM) * period, period, terrain.seed + Math.round(scale * 100));
    weight += w;
  }
  return terrain.amplitudeM * (h / weight) * padFlatness(body, lon);
}

/** The highest the terrain can reach (m above the radius): what rails warp and prediction treat as "could touch". */
/** The highest the ground reaches above the radius; for a gas giant (Milestone F), its floor, far below the radius (negative). */
export const maxTerrainM = (body: Body): number => (body.gasGiant ? -body.gasGiant.floorDepthM : body.terrain ? body.terrain.amplitudeM : 0);

/** Body-fixed longitude of a point (relative to the body's centre) at a moment. */
export const longitudeOf = (body: Body, r: Vec2, timeS: number): number => Math.atan2(r.y, r.x) - bodyRotationAt(body, timeS);

/** Distance from the body's centre to the ground below a point at a moment: its radius, plus the terrain there. */
export function surfaceRadiusM(body: Body, r: Vec2, timeS: number): number {
  if (body.gasGiant) return body.radiusM - body.gasGiant.floorDepthM;
  if (!body.terrain) return body.radiusM;
  return body.radiusM + terrainHeightM(body, longitudeOf(body, r, timeS));
}

/** Height of a point above the ground below it (m): above the terrain, not just above the radius. */
export function heightAboveGroundM(body: Body, r: Vec2, timeS: number): number {
  return Math.hypot(r.x, r.y) - surfaceRadiusM(body, r, timeS);
}
