import { bodyStateAt, getBody, type BodySystem } from '../bodies/system';
import { angleDelta } from '../math/angles';
import { elementsFromState } from './elements';
import { propagateKepler, type StateVector } from './kepler';

/**
 * The next transfer window to a moon from a roughly circular orbit around its
 * parent (Milestone 4 step B6, the Lumen helper): when to burn prograde, and
 * how much, for a Hohmann-like transfer that rises to the moon's orbit as the
 * moon arrives there. A pure function of the orbit, the target and the time,
 * so it can grow into Milestone 12's planner for every body.
 */
export type TransferWindow =
  | {
      readonly kind: 'window';
      /** When the burn should be centered. */
      readonly burnAtS: number;
      /** Prograde Δv of the burn. */
      readonly progradeMS: number;
      /** How long the coast from the burn to the moon's orbit takes. */
      readonly transferS: number;
    }
  | { readonly kind: 'refused'; readonly reason: TransferRefusal };

/**
 * Why there is no window to offer: not orbiting the moon's parent; on an open
 * path; on an orbit more eccentric than the helper handles; or going round
 * the other way from the moon.
 */
export type TransferRefusal = 'notAroundParent' | 'notClosed' | 'eccentric' | 'wrongWay';

export function transferWindow(
  state: StateVector,
  bodyId: string,
  targetId: string,
  timeS: number,
  bodies: BodySystem,
  maxEccentricity: number,
): TransferWindow {
  const target = getBody(bodies, targetId);
  if (!target.orbit || target.parentId !== bodyId) return { kind: 'refused', reason: 'notAroundParent' };
  const parent = getBody(bodies, bodyId);
  const elements = elementsFromState(state, parent.mu);
  if (!Number.isFinite(elements.apoapsisRadiusM) || !Number.isFinite(elements.periodS)) return { kind: 'refused', reason: 'notClosed' };
  if (elements.eccentricity > maxEccentricity) return { kind: 'refused', reason: 'eccentric' };

  // Both go round the same way (the sign of the angular momentum), or no simple transfer meets the moon.
  const targetState = bodyStateAt(target, timeS);
  const sense = Math.sign(state.r.x * state.v.y - state.r.y * state.v.x);
  const targetSense = Math.sign(targetState.r.x * targetState.v.y - targetState.r.y * targetState.v.x);
  if (sense !== targetSense) return { kind: 'refused', reason: 'wrongWay' };

  const targetRadiusM = Math.hypot(targetState.r.x, targetState.r.y);
  const transferS = Math.PI * Math.sqrt(((elements.semiMajorAxisM + targetRadiusM) / 2) ** 3 / parent.mu);
  const ownRate = (sense * 2 * Math.PI) / elements.periodS;
  const targetRate = (sense * 2 * Math.PI) / target.orbit.periodS;
  // At the burn the moon must lead by what it will not have covered when the transfer gets there: half a turn less its travel.
  const wantedLead = sense * (Math.PI - (2 * Math.PI * transferS) / target.orbit.periodS);
  const leadAt = (atS: number): number => {
    const own = propagateKepler(state, parent.mu, atS - timeS).r;
    const moon = bodyStateAt(target, atS).r;
    return angleDelta(Math.atan2(own.y, own.x), Math.atan2(moon.y, moon.x));
  };
  const closingRate = targetRate - ownRate;
  const synodicS = (2 * Math.PI) / Math.abs(closingRate);
  // The first time ahead the lead is the one wanted, from the mean rates, then refined on the real orbit.
  let waitS = angleDelta(leadAt(timeS), wantedLead) / closingRate;
  waitS = ((waitS % synodicS) + synodicS) % synodicS;
  for (let i = 0; i < 4; i += 1) waitS += angleDelta(leadAt(timeS + waitS), wantedLead) / closingRate;
  if (waitS < 0) waitS += synodicS;

  // The prograde burn there that puts the far point of the path at the moon's orbit (vis-viva).
  const atBurn = propagateKepler(state, parent.mu, waitS);
  const burnRadiusM = Math.hypot(atBurn.r.x, atBurn.r.y);
  const transferAxisM = (burnRadiusM + targetRadiusM) / 2;
  const neededMS = Math.sqrt(parent.mu * (2 / burnRadiusM - 1 / transferAxisM));
  return { kind: 'window', burnAtS: timeS + waitS, progradeMS: neededMS - Math.hypot(atBurn.v.x, atBurn.v.y), transferS };
}
