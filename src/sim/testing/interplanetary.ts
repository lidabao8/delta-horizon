import { bodyRootStateAt, getBody, type BodySystem } from '../bodies/system';
import { propagateKepler, type StateVector } from '../orbit/kepler';

/**
 * Test support (Milestone 11c): a coasting state at the edge of Cradle's
 * sphere of influence that, flown on in Halcyon's frame, arrives `missM` from
 * the centre of `targetId` after `flightS` seconds. A shooting method on the
 * direction and speed of the exit: the aim of a player's departure burn and
 * mid-course corrections, without flying them.
 */
export function aimedDeparture(
  bodies: BodySystem,
  targetId: string,
  startS: number,
  flightS: number,
  missM: number,
): StateVector {
  const cradle = getBody(bodies, 'cradle');
  const sun = getBody(bodies, 'halcyon');
  const edgeM = cradle.soiRadiusM * (1 + 1e-9);
  const home = bodyRootStateAt(bodies, 'cradle', startS);
  const target = bodyRootStateAt(bodies, targetId, startS + flightS).r;
  const aim = { x: target.x + missM, y: target.y };

  // The exit is 0.4 rad off radial, so the path has real angular momentum (a purely radial one has a periapsis of zero).
  const TILT_RAD = 0.4;
  const exitState = (angleRad: number, speedMS: number): StateVector => ({
    r: { x: edgeM * Math.cos(angleRad - TILT_RAD), y: edgeM * Math.sin(angleRad - TILT_RAD) },
    v: { x: speedMS * Math.cos(angleRad), y: speedMS * Math.sin(angleRad) },
  });
  const arrival = (angleRad: number, speedMS: number): { x: number; y: number } => {
    const out = exitState(angleRad, speedMS);
    const sunState = { r: { x: home.r.x + out.r.x, y: home.r.y + out.r.y }, v: { x: home.v.x + out.v.x, y: home.v.y + out.v.y } };
    return propagateKepler(sunState, sun.mu, flightS).r;
  };
  const miss = (angleRad: number, speedMS: number): [number, number] => {
    const at = arrival(angleRad, speedMS);
    return [at.x - aim.x, at.y - aim.y];
  };

  // Start along Cradle's own motion, like a departure burn, then Newton's method with a numerical Jacobian.
  let angle = Math.atan2(home.v.y, home.v.x);
  let speed = 1000;
  for (let i = 0; i < 60; i += 1) {
    const [fx, fy] = miss(angle, speed);
    if (Math.hypot(fx, fy) < 1) break;
    const da = 1e-6;
    const ds = 1e-3;
    const [ax, ay] = miss(angle + da, speed);
    const [sx, sy] = miss(angle, speed + ds);
    const j11 = (ax - fx) / da;
    const j21 = (ay - fy) / da;
    const j12 = (sx - fx) / ds;
    const j22 = (sy - fy) / ds;
    const det = j11 * j22 - j12 * j21;
    const stepA = (fx * j22 - fy * j12) / det;
    const stepS = (j11 * fy - j21 * fx) / det;
    // Damped, so a poor first guess cannot throw the speed negative.
    angle -= Math.max(-0.3, Math.min(0.3, stepA));
    speed = Math.max(50, speed - Math.max(-500, Math.min(500, stepS)));
  }
  const final = miss(angle, speed);
  if (Math.hypot(final[0], final[1]) > 1e5) throw new Error(`aimedDeparture did not converge for ${targetId}: ${Math.hypot(final[0], final[1])} m off`);
  return exitState(angle, speed);
}
