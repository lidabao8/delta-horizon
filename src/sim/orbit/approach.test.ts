import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { closestApproach } from './approach';
import { elementsFromState } from './elements';
import { propagateKepler, type StateVector } from './kepler';

const sim = testSim();
const MU = sim.bodies.bodies['cradle']!.mu;

const circular = (radiusM: number, angleRad: number): StateVector => {
  const speed = Math.sqrt(MU / radiusM);
  return {
    r: { x: radiusM * Math.cos(angleRad), y: radiusM * Math.sin(angleRad) },
    v: { x: -speed * Math.sin(angleRad), y: speed * Math.cos(angleRad) },
  };
};

/** The lowest distance over the span by plain fine sampling, to check the search against. */
function bruteForce(a: StateVector, b: StateVector, spanS: number, stepS: number): { inS: number; distanceM: number } {
  let best = { inS: 0, distanceM: Infinity };
  for (let t = 0; t <= spanS; t += stepS) {
    const ra = propagateKepler(a, MU, t).r;
    const rb = propagateKepler(b, MU, t).r;
    const distanceM = Math.hypot(ra.x - rb.x, ra.y - rb.y);
    if (distanceM < best.distanceM) best = { inS: t, distanceM };
  }
  return best;
}

describe('closest approach of two vessels', () => {
  it('matches a fine brute-force sampling for a chaser on a lower, faster orbit', () => {
    // The target 100 km up; the chaser on an ellipse from 80 km that touches 100 km, starting behind it.
    const target = circular(737_100, 0.4);
    const low = circular(717_100, 0);
    const chaser: StateVector = { r: low.r, v: { x: low.v.x * 1.004, y: low.v.y * 1.004 } };
    const spanS = 3 * elementsFromState(chaser, MU).periodS;
    const found = closestApproach(chaser, target, MU, spanS);
    const brute = bruteForce(chaser, target, spanS, 0.05);
    expect(found.distanceM).toBeLessThanOrEqual(brute.distanceM + 1e-6);
    expect(found.distanceM).toBeGreaterThan(brute.distanceM - 5);
    expect(Math.abs(found.inS - brute.inS)).toBeLessThan(1);
    // The states it reports are the two vessels at that moment.
    expect(Math.hypot(found.a.r.x - found.b.r.x, found.a.r.y - found.b.r.y)).toBe(found.distanceM);
    expect(found.a).toEqual(propagateKepler(chaser, MU, found.inS));
  });

  it('matches brute force for orbits that cross at speed', () => {
    const target = circular(900_000, 2.5);
    const chaser: StateVector = { r: { x: 720_000, y: 0 }, v: { x: 0, y: 2800 } };
    const spanS = 3 * elementsFromState(chaser, MU).periodS;
    const found = closestApproach(chaser, target, MU, spanS);
    const brute = bruteForce(chaser, target, spanS, 0.05);
    expect(found.distanceM).toBeLessThanOrEqual(brute.distanceM + 1e-6);
    expect(found.distanceM).toBeGreaterThan(brute.distanceM - 150);
    expect(Math.abs(found.inS - brute.inS)).toBeLessThan(1);
    expect(found.relativeSpeedMS).toBeGreaterThan(100);
  });

  it('is now, for two vessels drifting apart', () => {
    const ahead = circular(737_100, 0.01);
    const behind = circular(717_100, 0);
    // The lower one is ahead in angle terms only if it started there; here the lower, faster one is behind and catching up...
    const catching = closestApproach(behind, ahead, MU, 600);
    expect(catching.inS).toBeGreaterThan(0);
    // ...while the same pair with the lower one already ahead only separates.
    const leaving = closestApproach(circular(717_100, 0.05), circular(737_100, 0), MU, 600);
    expect(leaving.inS).toBe(0);
    expect(leaving.distanceM).toBe(Math.hypot(leaving.a.r.x - leaving.b.r.x, leaving.a.r.y - leaving.b.r.y));
  });

  it('with no span, reports the present', () => {
    const a = circular(717_100, 0);
    const b = circular(737_100, 0.2);
    const now = closestApproach(a, b, MU, 0);
    expect(now.inS).toBe(0);
    expect(now.distanceM).toBeCloseTo(Math.hypot(a.r.x - b.r.x, a.r.y - b.r.y), 6);
  });

  it('finds a meeting on a later orbit, not only the first dip', () => {
    // Co-orbital, the chaser slightly lower: each orbit brings it closer, so the lowest dip is the last in the span.
    const target = circular(737_100, 0.03);
    const chaser = circular(735_100, 0);
    const periodS = elementsFromState(chaser, MU).periodS;
    const one = closestApproach(chaser, target, MU, periodS);
    const three = closestApproach(chaser, target, MU, 3 * periodS);
    expect(three.distanceM).toBeLessThan(one.distanceM);
    expect(three.inS).toBeGreaterThan(one.inS);
  });
});
