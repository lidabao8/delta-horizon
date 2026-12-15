import { directionSign, type AtmosphereDef, type BodyDef } from '../data/bodySchema';

/** Milestone T: a neutron star or a black hole (`BodyDef.compact`). */
export type CompactDef = NonNullable<BodyDef['compact']>;
import { TWO_PI } from '../math/angles';
import { VEC_ZERO, vadd, vangle, vneg, type Vec2 } from '../math/vec2';
import { trueAnomalyFromMean } from '../orbit/anomaly';
import { semiLatusRectum, stateAtTrueAnomaly } from '../orbit/elements';
import { propagateKepler, type StateVector } from '../orbit/kepler';
import { soiRadius } from './soi';

/** A body's orbit around its parent, ready to propagate. */
export interface BodyOrbit {
  readonly parentMu: number;
  /** State relative to the parent's centre at time zero. */
  readonly epochState: StateVector;
  readonly periodS: number;
}

/**
 * A body with everything derived from its data file entry. Built once from
 * the catalog; it is not part of the saved world.
 */
export interface Body {
  readonly id: string;
  readonly name: string;
  readonly parentId: string | null;
  readonly childIds: readonly string[];
  readonly radiusM: number;
  readonly mu: number;
  readonly atmosphere: AtmosphereDef | null;
  /** Null for the root body, which sits at the origin, and for a star fixed in space (Milestone N). */
  readonly orbit: BodyOrbit | null;
  /** Signed spin rate (rad/s): positive is counter-clockwise. */
  readonly rotationRateRadS: number;
  /** Direction of the body's own +x axis at time zero. */
  readonly rotationAtEpochRad: number;
  /** Infinite for the root body; set in data for a star fixed in space (Milestone N). */
  readonly soiRadiusM: number;
  readonly launchSite: { readonly name: string; readonly longitudeRad: number } | null;
  /** A star has no surface to land on: touching it burns a vessel up. */
  readonly isStar: boolean;
  /** Milestone N: the space between the stars (the root, with no mass, size or surface). */
  readonly isSpace: boolean;
  /** Milestone N: a star fixed in space at this position relative to its parent (the space body), or null. */
  readonly fixedPositionM: Vec2 | null;
  /** Milestone N: a star's brightness relative to Halcyon (1 for every other body; only stars use it). */
  readonly luminosity: number;
  /** Milestone N: a star's surface temperature (K), or null when not given. */
  readonly temperatureK: number | null;
  readonly surfaceHeat: { readonly fluxWm2: number; readonly reachM: number } | null;
  /** Milestone LF: the body's terrain (`bodies/terrain.ts`), or null for a smooth sphere. */
  readonly terrain: { readonly amplitudeM: number; readonly wavelengthM: number; readonly seed: number } | null;
  /** A gas giant (Milestone F), or null: its floor depth below the radius and the fuel its air yields. */
  readonly gasGiant: {
    readonly floorDepthM: number;
    readonly harvest: { readonly fuel: 'deuterium' | 'helium3'; readonly dipYield: number; readonly passiveKgPerDay: number; readonly passiveReachRadii: number };
  } | null;
  /** Milestone T: a neutron star or a black hole, or null for every other body. */
  readonly compact: CompactDef | null;
}

export interface BodySystem {
  readonly bodies: Readonly<Record<string, Body>>;
  /** Parents before children. */
  readonly list: readonly Body[];
  readonly rootId: string;
  /** The player's home world (where games start): the body flagged `home`, or else the first body that is not space. */
  readonly homeId: string;
}

const ROOT_STATE: StateVector = { r: VEC_ZERO, v: VEC_ZERO };

/** Builds the body system from validated definitions ordered parent first (`catalog.bodyList`). */
export function buildBodySystem(defs: readonly BodyDef[]): BodySystem {
  const bodies: Record<string, Body> = {};
  const list: Body[] = [];

  for (const def of defs) {
    const parent = def.parent === null ? null : bodies[def.parent];
    if (def.parent !== null && !parent) {
      throw new Error(`buildBodySystem: "${def.id}" is listed before its parent "${def.parent}".`);
    }

    let orbit: BodyOrbit | null = null;
    let soiRadiusM = Infinity;
    if (def.orbit && parent) {
      const shape = {
        mu: parent.mu,
        semiLatusRectumM: semiLatusRectum(def.orbit.semiMajorAxisM, def.orbit.eccentricity),
        eccentricity: def.orbit.eccentricity,
        argPeriapsisRad: def.orbit.argPeriapsisRad,
        direction: directionSign(def.orbit.direction),
      };
      const trueAnomaly = trueAnomalyFromMean(def.orbit.eccentricity, def.orbit.meanAnomalyAtEpochRad);
      orbit = {
        parentMu: parent.mu,
        epochState: stateAtTrueAnomaly(shape, trueAnomaly),
        periodS: TWO_PI * Math.sqrt(def.orbit.semiMajorAxisM ** 3 / parent.mu),
      };
      soiRadiusM = soiRadius(def.orbit.semiMajorAxisM, def.gravParamM3S2, parent.mu);
    } else if (def.soiRadiusM !== undefined) {
      soiRadiusM = def.soiRadiusM;
    }

    let rotationRateRadS: number;
    let rotationAtEpochRad = 0;
    if (def.tidallyLocked && def.orbit && orbit) {
      // One turn per orbit, the same way round, starting with the body's
      // +x axis (longitude zero) pointing at the parent.
      rotationRateRadS = (directionSign(def.orbit.direction) * TWO_PI) / orbit.periodS;
      // On a circular orbit that is simply the direction to the parent at the epoch. On an eccentric one the face
      // is aligned with the parent at the MEAN position, so it swings evenly (about 2e radians) to each side.
      rotationAtEpochRad =
        def.orbit.eccentricity === 0
          ? vangle(vneg(orbit.epochState.r))
          : def.orbit.argPeriapsisRad + directionSign(def.orbit.direction) * def.orbit.meanAnomalyAtEpochRad + Math.PI;
    } else if (def.space) {
      rotationRateRadS = 0;
    } else {
      rotationRateRadS = (directionSign(def.rotationDirection!) * TWO_PI) / def.rotationPeriodS!;
    }

    const body: Body = {
      id: def.id,
      name: def.name,
      parentId: def.parent,
      childIds: defs.filter((other) => other.parent === def.id).map((other) => other.id),
      radiusM: def.radiusM,
      mu: def.gravParamM3S2,
      atmosphere: def.atmosphere ?? null,
      orbit,
      rotationRateRadS,
      rotationAtEpochRad,
      soiRadiusM,
      launchSite: def.launchSite ?? null,
      isStar: def.star === true,
      isSpace: def.space === true,
      fixedPositionM: def.position ? { x: def.position.xM, y: def.position.yM } : null,
      luminosity: def.luminosity ?? 1,
      temperatureK: def.temperatureK ?? null,
      surfaceHeat: def.surfaceHeat ?? null,
      terrain: def.terrain ?? null,
      gasGiant: def.gasGiant ?? null,
      compact: def.compact ?? null,
    };
    bodies[body.id] = body;
    list.push(body);
  }

  const root = list[0];
  if (!root || root.parentId !== null) throw new Error('buildBodySystem: the first body must be the root.');
  // Milestone N: with the Neighborhood as the root, "the root is home" would pick empty space, so the fallback skips it.
  const home = defs.find((def) => def.home) ?? defs.find((def) => !def.space)!;
  return { bodies, list, rootId: root.id, homeId: home.id };
}

/** Looks a body up by id, throwing a clear error rather than returning undefined. */
export function getBody(system: BodySystem, id: string): Body {
  const body = system.bodies[id];
  if (!body) throw new Error(`Unknown body "${id}".`);
  return body;
}

/** A body's position and velocity relative to its parent's centre at time `timeS`. */
export function bodyStateAt(body: Body, timeS: number): StateVector {
  if (body.fixedPositionM) return { r: body.fixedPositionM, v: VEC_ZERO };
  if (!body.orbit) return ROOT_STATE;
  return propagateKepler(body.orbit.epochState, body.orbit.parentMu, timeS);
}

/** A body's position and velocity relative to the root body's centre at time `timeS`. */
export function bodyRootStateAt(system: BodySystem, bodyId: string, timeS: number): StateVector {
  let r = VEC_ZERO;
  let v = VEC_ZERO;
  let body: Body | null = getBody(system, bodyId);
  while (body && body.orbit) {
    const state = bodyStateAt(body, timeS);
    r = vadd(r, state.r);
    v = vadd(v, state.v);
    body = body.parentId === null ? null : getBody(system, body.parentId);
  }
  // Milestone N: a star fixed in space adds its position. Halcyon's is exactly zero and is skipped, so every Halcyon-system
  // result keeps its bits (even the sign of a zero).
  const fixed = body?.fixedPositionM;
  if (fixed && (fixed.x !== 0 || fixed.y !== 0)) r = vadd(r, fixed);
  return { r, v };
}

/** Milestone N: the star a body belongs to (itself, for a star), or null for the space between the stars. */
export function starOf(system: BodySystem, bodyId: string): Body | null {
  for (let body: Body | null = getBody(system, bodyId); body; body = body.parentId === null ? null : getBody(system, body.parentId)) {
    if (body.isStar) return body;
  }
  return null;
}

/**
 * Milestone X: whether a body belongs to a star other than the home star (the star itself or anything that circles it). The
 * space between the stars belongs to no star and is not counted. Choosing such a body as the target waits for Stellar
 * cartography in Science and Career.
 */
export function isOtherStarsBody(system: BodySystem, bodyId: string): boolean {
  const star = starOf(system, bodyId);
  return star !== null && star.id !== starOf(system, system.homeId)?.id;
}

/**
 * Milestone N: a body's position and velocity relative to its star's centre (`starOf`), or relative to the root for the space
 * body. For every body in Halcyon's system this is exactly `bodyRootStateAt` (the same additions in the same order).
 */
export function bodyStarStateAt(system: BodySystem, bodyId: string, timeS: number): StateVector {
  let r = VEC_ZERO;
  let v = VEC_ZERO;
  let body: Body | null = getBody(system, bodyId);
  while (body && body.orbit && !body.isStar) {
    const state = bodyStateAt(body, timeS);
    r = vadd(r, state.r);
    v = vadd(v, state.v);
    body = body.parentId === null ? null : getBody(system, body.parentId);
  }
  return { r, v };
}

/** Gravity at a body's surface (μ / R²); zero for the space between the stars (Milestone N), which has neither. */
export const surfaceGravityMS2 = (body: Body): number => (body.isSpace ? 0 : body.mu / body.radiusM ** 2);

/** Milestone N: whether a body is a place (anything but the space between the stars). */
export const isVisitable = (body: Body): boolean => !body.isSpace;
