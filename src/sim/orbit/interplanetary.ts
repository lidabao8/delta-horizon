import { bodyStateAt, getBody, type Body, type BodySystem } from '../bodies/system';
import { angleDelta } from '../math/angles';
import { timeSincePeriapsis } from './anomaly';
import { elementsFromState } from './elements';
import { propagateKepler, type StateVector } from './kepler';

/**
 * A window from a parking orbit around planet P to planet T, both orbiting the same star (Milestone 12p step 2). A first guess,
 * from patched conics on the planets' real (elliptical) orbits: `refine.ts` then aims it at T's sphere against the real prediction.
 *
 * 1. Departure: the time the transfer half-ellipse that leaves P's position reaches T's distance just as T gets there.
 * 2. The transfer's speed at departure, along P's direction of motion, less P's own velocity, is the hyperbolic excess v∞.
 * 3. The prograde burn from the parking orbit that leaves P at v∞: √(v∞² + 2μ/r) − v.
 * 4. Where in the parking orbit to burn: the escape hyperbola's asymptote turns θ∞ = acos(−1/e) from the burn point, so the burn
 *    point lies θ∞ back from v∞'s direction, in the parking orbit's sense of motion. The burn is timed so the vessel leaves P's
 *    sphere near the departure time.
 *
 * Every direction comes from the orbits' own sense of motion: the planets go clockwise, a parking orbit may go either way.
 */
export type PlanetWindow =
  | {
      readonly kind: 'window';
      readonly burnAtS: number;
      readonly progradeMS: number;
      /** When the transfer leaves P's sphere and reaches T's distance (world times). */
      readonly departS: number;
      readonly arriveAtS: number;
      /** Arrival speed relative to T, for the capture estimate. */
      readonly arrivalVInfMS: number;
    }
  | { readonly kind: 'refused'; readonly reason: 'notClosed' | 'eccentric' | 'wrongWay' };

const SAMPLES = 200;

const cross = (r: { x: number; y: number }, v: { x: number; y: number }): number => r.x * v.y - r.y * v.x;
const angleOf = (r: { x: number; y: number }): number => Math.atan2(r.y, r.x);

/** The planet window from `state` (around `planet`) to `target`, searched over one synodic period from `timeS`. */
export function planetWindow(state: StateVector, planet: Body, target: Body, timeS: number, bodies: BodySystem, maxEccentricity: number): PlanetWindow {
  const star = getBody(bodies, planet.parentId!);
  const parking = elementsFromState(state, planet.mu);
  if (!Number.isFinite(parking.periodS) || parking.apoapsisRadiusM > planet.soiRadiusM) return { kind: 'refused', reason: 'notClosed' };
  if (parking.eccentricity > maxEccentricity) return { kind: 'refused', reason: 'eccentric' };
  const ownSense = Math.sign(cross(state.r, state.v));
  const planetNow = bodyStateAt(planet, timeS);
  const sense = Math.sign(cross(planetNow.r, planetNow.v));
  // A parking orbit going against the planet's motion cannot hand it a prograde escape that keeps the burn prograde in the
  // planet's frame without turning round; the moon helper refuses the same case.
  if (ownSense !== sense) return { kind: 'refused', reason: 'wrongWay' };

  // 1. Departure: f(t) = the angle from where T is at arrival to the point opposite P at departure.
  const transfer = (departS: number) => {
    const from = bodyStateAt(planet, departS);
    const r1 = Math.hypot(from.r.x, from.r.y);
    let r2 = Math.hypot(bodyStateAt(target, departS).r.x, bodyStateAt(target, departS).r.y);
    let tofS = 0;
    for (let i = 0; i < 3; i += 1) {
      tofS = Math.PI * Math.sqrt(((r1 + r2) / 2) ** 3 / star.mu);
      const there = bodyStateAt(target, departS + tofS).r;
      r2 = Math.hypot(there.x, there.y);
    }
    const there = bodyStateAt(target, departS + tofS).r;
    return { from, r1, r2, tofS, miss: angleDelta(angleOf(from.r) + Math.PI, angleOf(there)) };
  };
  const planetRate = (2 * Math.PI) / planet.orbit!.periodS;
  const targetRate = (2 * Math.PI) / target.orbit!.periodS;
  const synodicS = (2 * Math.PI) / Math.abs(planetRate - targetRate);
  const stepS = synodicS / SAMPLES;
  let departS: number | null = null;
  let previous = transfer(timeS);
  for (let i = 1; i <= SAMPLES + 1 && departS === null; i += 1) {
    const atS = timeS + i * stepS;
    const next = transfer(atS);
    // A real crossing, not the wrap from +π to −π: both sides small.
    if (Math.sign(previous.miss) !== Math.sign(next.miss) && Math.abs(previous.miss) < 1 && Math.abs(next.miss) < 1) {
      let lo = atS - stepS;
      let hi = atS;
      let loMiss = previous.miss;
      for (let k = 0; k < 50; k += 1) {
        const mid = (lo + hi) / 2;
        const midMiss = transfer(mid).miss;
        if (Math.sign(midMiss) === Math.sign(loMiss)) {
          lo = mid;
          loMiss = midMiss;
        } else hi = mid;
      }
      departS = (lo + hi) / 2;
    }
    previous = next;
  }
  if (departS === null) return { kind: 'refused', reason: 'notClosed' };

  // 2. v∞: the transfer's speed at departure along P's direction of motion, less P's velocity.
  const { from, r1, r2, tofS } = transfer(departS);
  const axisM = (r1 + r2) / 2;
  const departSpeed = Math.sqrt(star.mu * (2 / r1 - 1 / axisM));
  const tangent = { x: (-sense * from.r.y) / r1, y: (sense * from.r.x) / r1 };
  const vInf = { x: departSpeed * tangent.x - from.v.x, y: departSpeed * tangent.y - from.v.y };
  const vInfMS = Math.hypot(vInf.x, vInf.y);

  // 4. The burn point: θ∞ back from v∞'s direction, in the parking orbit's sense. Escape time from there to the sphere's edge.
  const parkingRadiusM = parking.semiMajorAxisM;
  const e = 1 + (parkingRadiusM * vInfMS ** 2) / planet.mu;
  const thetaInf = Math.acos(-1 / e);
  const burnAngle = angleOf(vInf) - ownSense * thetaInf;
  const semiLatusM = parkingRadiusM * (1 + e);
  const nuAtEdge = Math.acos(Math.max(-1, Math.min(1, (semiLatusM / planet.soiRadiusM - 1) / e)));
  const escapeS = timeSincePeriapsis(semiLatusM, e, planet.mu, nuAtEdge);
  const wantedBurnS = departS - escapeS;

  // The parking orbit passes the burn point once a turn: the pass nearest the wanted time, and not before now.
  const angleAt = (atS: number): number => angleDelta(burnAngle, angleOf(propagateKepler(state, planet.mu, atS - timeS).r));
  const periodS = parking.periodS;
  const steps = 72;
  let crossS: number | null = null;
  let last = angleAt(timeS);
  for (let i = 1; i <= steps && crossS === null; i += 1) {
    const atS = timeS + (i * periodS) / steps;
    const now = angleAt(atS);
    if (Math.sign(now) !== Math.sign(last) && Math.abs(now) < 1 && Math.abs(last) < 1) {
      let lo = atS - periodS / steps;
      let hi = atS;
      let loAngle = last;
      for (let k = 0; k < 40; k += 1) {
        const mid = (lo + hi) / 2;
        const midAngle = angleAt(mid);
        if (Math.sign(midAngle) === Math.sign(loAngle)) {
          lo = mid;
          loAngle = midAngle;
        } else hi = mid;
      }
      crossS = (lo + hi) / 2;
    }
    last = now;
  }
  if (crossS === null) return { kind: 'refused', reason: 'notClosed' };
  const turns = Math.max(0, Math.round((wantedBurnS - crossS) / periodS));
  const burnAtS = crossS + turns * periodS;

  // 3. The burn there.
  const atBurn = propagateKepler(state, planet.mu, burnAtS - timeS);
  const burnRadiusM = Math.hypot(atBurn.r.x, atBurn.r.y);
  const progradeMS = Math.sqrt(vInfMS ** 2 + (2 * planet.mu) / burnRadiusM) - Math.hypot(atBurn.v.x, atBurn.v.y);

  // Arrival speed relative to T: the transfer's speed at its far end, along the same sense, less T's velocity.
  const arriveAtS = departS + tofS;
  const atTarget = bodyStateAt(target, arriveAtS);
  const arriveSpeed = Math.sqrt(star.mu * (2 / r2 - 1 / axisM));
  const rT = Math.hypot(atTarget.r.x, atTarget.r.y);
  const arriveTangent = { x: (-sense * atTarget.r.y) / rT, y: (sense * atTarget.r.x) / rT };
  const arrivalVInfMS = Math.hypot(arriveSpeed * arriveTangent.x - atTarget.v.x, arriveSpeed * arriveTangent.y - atTarget.v.y);

  return { kind: 'window', burnAtS, progradeMS, departS, arriveAtS, arrivalVInfMS };
}
