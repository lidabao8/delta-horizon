import { describe, expect, it } from 'vitest';
import { propagateKepler, type StateVector } from './kepler';

/**
 * Milestone N (2026-12-13): very fast hyperbolas round a light body, as when a ship at 2,000 km/s passes Cinder. The solver
 * used to throw "could not bracket the solution" on these (near-radial passes within about 10⁹ m).
 */
const MU = 1.6e17; // Cinder
const SPEED = 2e6;
const energy = (s: StateVector) => (s.v.x ** 2 + s.v.y ** 2) / 2 - MU / Math.hypot(s.r.x, s.r.y);
const angular = (s: StateVector) => s.r.x * s.v.y - s.r.y * s.v.x;

describe('fast hyperbolas round a light star', () => {
  const offsets = [0, 1e3, 2e7, 1e8, 1e9, 2e10];
  const steps = [1e3, 1e5, 2.4e5, 2.5e5, 5e5];
  for (const side of offsets) {
    it(`propagates a pass ${side} m to the side at every step, conserving energy and angular momentum`, () => {
      // Inbound from Cinder's sphere edge. Offsets inside the star (radius 1.05×10⁷ m) hit it first: checked only before then.
      const start: StateVector = { r: { x: -5e11, y: side }, v: { x: SPEED, y: 0 } };
      for (const dt of side < 1.05e7 ? [1e3, 1e5, 2.4e5] : steps) {
        const end = propagateKepler(start, MU, dt);
        expect(Number.isFinite(end.r.x) && Number.isFinite(end.r.y)).toBe(true);
        expect(energy(end)).toBeCloseTo(energy(start), -3); // within ~1e3 J/kg of 2e12
        expect(Math.abs(angular(end) - angular(start))).toBeLessThanOrEqual(1e-6 * Math.abs(angular(start)) + 1);
        // Two half steps land where one whole step does.
        const half = propagateKepler(propagateKepler(start, MU, dt / 2), MU, dt / 2);
        expect(Math.hypot(half.r.x - end.r.x, half.r.y - end.r.y)).toBeLessThan(1e-6 * Math.hypot(end.r.x, end.r.y) + 10);
      }
    });
  }

  it('a radial fall covers about speed × time while far out', () => {
    const end = propagateKepler({ r: { x: -5e11, y: 0 }, v: { x: SPEED, y: 0 } }, MU, 1e5);
    expect(end.r.x).toBeCloseTo(-5e11 + SPEED * 1e5, -6);
    expect(end.r.y).toBe(0);
  });
});
