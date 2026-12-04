import { directionSign, type AtmosphereDef, type BodyDef } from '../data/bodySchema';
import { TWO_PI } from '../math/angles';
import { VEC_ZERO, vadd, vangle, vneg } from '../math/vec2';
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
  /** Null for the root body, which sits at the origin. */
  readonly orbit: BodyOrbit | null;
  /** Signed spin rate (rad/s): positive is counter-clockwise. */
  readonly rotationRateRadS: number;
  /** Direction of the body's own +x axis at time zero. */
  readonly rotationAtEpochRad: number;
  /** Infinite for the root body. */
  readonly soiRadiusM: number;
  readonly launchSite: { readonly name: string; readonly longitudeRad: number } | null;
  /** A star has no surface to land on: touching it burns a vessel up. */
  readonly isStar: boolean;
  readonly surfaceHeat: { readonly fluxWm2: number; readonly reachM: number } | null;
  /** Milestone LF: the body's terrain (`bodies/terrain.ts`), or null for a smooth sphere. */
  readonly terrain: { readonly amplitudeM: number; readonly wavelengthM: number; readonly seed: number } | null;
  /** A gas giant (Milestone F), or null: its floor depth below the radius and the fuel its air yields. */
  readonly gasGiant: {
    readonly floorDepthM: number;
    readonly harvest: { readonly fuel: 'deuterium' | 'helium3'; readonly dipYield: number; readonly passiveKgPerDay: number; readonly passiveReachRadii: number };
  } | null;
}

export interface BodySystem {
  readonly bodies: Readonly<Record<string, Body>>;
  /** Parents before children. */
  readonly list: readonly Body[];
  readonly rootId: string;
  /** The player's home world (where games start); the root body unless a body is flagged `home`. */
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
      surfaceHeat: def.surfaceHeat ?? null,
      terrain: def.terrain ?? null,
      gasGiant: def.gasGiant ?? null,
    };
    bodies[body.id] = body;
    list.push(body);
  }

  const root = list[0];
  if (!root || root.parentId !== null) throw new Error('buildBodySystem: the first body must be the root.');
  const home = defs.find((def) => def.home) ?? defs.find((def) => def.id === root.id)!;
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
  return { r, v };
}
