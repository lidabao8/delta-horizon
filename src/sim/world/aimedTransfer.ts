import { bodyRootStateAt, getBody, starOf, type BodySystem } from '../bodies/system';
import { timeToRadius } from '../orbit/events';
import { propagateKepler, type StateVector } from '../orbit/kepler';

/**
 * A prograde burn from a circular orbit round Cradle that sends a vessel to `targetId` (Milestone 11c): the point on the orbit where it
 * is made and its size, found by a shooting method on the real conics (the escape hyperbola to Cradle's sphere, then the path round
 * Halcyon), so that it arrives `missM` from the planet's centre `flightS` seconds after `startS`. It is what a player does with a
 * maneuver node and a mid-course correction, without the flying: used by the dev scenarios and by the transfer tests.
 *
 * Returns the state just after the burn, in Cradle's frame, and the burn's size.
 */
export function aimedTransferFromOrbit(
  bodies: BodySystem,
  targetId: string,
  parkingAltitudeM: number,
  startS: number,
  flightS: number,
  missM: number,
): { readonly state: StateVector; readonly burnMS: number } {
  const cradle = getBody(bodies, 'cradle');
  // The home world's star (Milestone N: no longer found as the root).
  const sun = starOf(bodies, cradle.id)!;
  const r1 = cradle.radiusM + parkingAltitudeM;
  const vCircular = Math.sqrt(cradle.mu / r1);
  const target = bodyRootStateAt(bodies, targetId, startS + flightS).r;
  const aim = { x: target.x + missM, y: target.y };
  // Cradle and Lumen turn clockwise: prograde is clockwise.
  const afterBurn = (angleRad: number, burnMS: number): StateVector => {
    const speed = vCircular + burnMS;
    return { r: { x: r1 * Math.cos(angleRad), y: r1 * Math.sin(angleRad) }, v: { x: speed * Math.sin(angleRad), y: -speed * Math.cos(angleRad) } };
  };
  const miss = (angleRad: number, burnMS: number): [number, number] => {
    const state = afterBurn(angleRad, burnMS);
    const exitS = timeToRadius(state, cradle.mu, cradle.soiRadiusM, 'outward');
    if (exitS === null) return [1e12, 1e12];
    const out = propagateKepler(state, cradle.mu, exitS);
    const home = bodyRootStateAt(bodies, 'cradle', startS + exitS);
    const sunState = { r: { x: home.r.x + out.r.x, y: home.r.y + out.r.y }, v: { x: home.v.x + out.v.x, y: home.v.y + out.v.y } };
    const at = propagateKepler(sunState, sun.mu, flightS - exitS).r;
    return [at.x - aim.x, at.y - aim.y];
  };

  // A coarse scan for a start, then Newton's method with a numerical Jacobian.
  let angle = 0;
  let burn = 1200;
  let best = Infinity;
  for (let i = 0; i < 72; i += 1) {
    for (const trial of [900, 1200, 1700, 2400, 3000]) {
      const [x, y] = miss((i * 2 * Math.PI) / 72, trial);
      const size = Math.hypot(x, y);
      if (size < best) {
        best = size;
        angle = (i * 2 * Math.PI) / 72;
        burn = trial;
      }
    }
  }
  for (let i = 0; i < 80; i += 1) {
    const [fx, fy] = miss(angle, burn);
    if (Math.hypot(fx, fy) < 1) break;
    const da = 1e-7;
    const db = 1e-3;
    const [ax, ay] = miss(angle + da, burn);
    const [bx, by] = miss(angle, burn + db);
    const j11 = (ax - fx) / da;
    const j21 = (ay - fy) / da;
    const j12 = (bx - fx) / db;
    const j22 = (by - fy) / db;
    const det = j11 * j22 - j12 * j21;
    if (!Number.isFinite(det) || det === 0) break;
    angle -= Math.max(-0.05, Math.min(0.05, (fx * j22 - fy * j12) / det));
    burn = Math.max(100, burn - Math.max(-200, Math.min(200, (j11 * fy - j21 * fx) / det)));
  }
  const final = miss(angle, burn);
  if (Math.hypot(final[0], final[1]) > 2e5) throw new Error(`aimedTransferFromOrbit did not converge for ${targetId}: ${Math.hypot(final[0], final[1])} m off`);
  return { state: afterBurn(angle, burn), burnMS: burn };
}
