import { describe, expect, it } from 'vitest';
import { findRoot } from './roots';

describe('findRoot', () => {
  it('finds a simple root to the requested tolerance', () => {
    const root = findRoot((x) => x * x - 2, 0, 2);
    expect(root).toBeCloseTo(Math.SQRT2, 11);
  });

  it('works whichever end of the bracket is positive', () => {
    expect(findRoot((x) => 2 - x * x, 0, 2)).toBeCloseTo(Math.SQRT2, 11);
    expect(findRoot((x) => x * x - 2, 2, 0)).toBeCloseTo(Math.SQRT2, 11);
  });

  it('returns an endpoint that is already a root', () => {
    expect(findRoot((x) => x - 3, 3, 10)).toBe(3);
    expect(findRoot((x) => x - 10, 3, 10)).toBe(10);
  });

  it('solves Kepler’s equation for a very eccentric orbit', () => {
    const e = 0.99;
    const meanAnomaly = 0.01;
    const E = findRoot((x) => x - e * Math.sin(x) - meanAnomaly, 0, Math.PI);
    expect(E - e * Math.sin(E)).toBeCloseTo(meanAnomaly, 12);
  });

  it('copes with a flat, awkward function', () => {
    // Nearly flat around the root: the worst case for interpolation.
    const root = findRoot((x) => (x - 1) ** 9, -4, 3, { tolerance: 1e-9 });
    expect(root).toBeCloseTo(1, 2);
  });

  it('keeps precision at large magnitudes', () => {
    // Event times are seconds since the start of the game and get large.
    const root = findRoot((t) => t - 123456789.125, 0, 1e9);
    expect(root).toBeCloseTo(123456789.125, 5);
  });

  it('throws when the interval does not bracket a root', () => {
    expect(() => findRoot((x) => x * x + 1, -1, 1)).toThrow(/no sign change/);
    expect(() => findRoot(() => Number.NaN, 0, 1)).toThrow(/no sign change/);
  });
});
