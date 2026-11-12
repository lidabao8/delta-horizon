import { describe, expect, it } from 'vitest';
import { TWO_PI, angleDelta, clamp, wrapPi, wrapTwoPi } from './angles';

describe('wrapPi', () => {
  it('leaves angles already in (−π, π] alone', () => {
    expect(wrapPi(0)).toBe(0);
    expect(wrapPi(1)).toBe(1);
    expect(wrapPi(-1)).toBe(-1);
    expect(wrapPi(Math.PI)).toBe(Math.PI);
  });

  it('maps −π to +π, so the range is half-open', () => {
    expect(wrapPi(-Math.PI)).toBe(Math.PI);
    expect(wrapPi(3 * Math.PI)).toBeCloseTo(Math.PI, 12);
  });

  it('wraps large positive and negative angles', () => {
    expect(wrapPi(1 + 10 * TWO_PI)).toBeCloseTo(1, 12);
    expect(wrapPi(-1 - 10 * TWO_PI)).toBeCloseTo(-1, 12);
    expect(wrapPi(Math.PI + 0.1)).toBeCloseTo(-Math.PI + 0.1, 12);
  });
});

describe('wrapTwoPi', () => {
  it('wraps to [0, 2π)', () => {
    expect(wrapTwoPi(0)).toBe(0);
    expect(wrapTwoPi(TWO_PI)).toBe(0);
    expect(wrapTwoPi(-0.5)).toBeCloseTo(TWO_PI - 0.5, 12);
    expect(wrapTwoPi(7 * TWO_PI + 2)).toBeCloseTo(2, 12);
    expect(wrapTwoPi(-1e-20)).toBeLessThan(TWO_PI);
  });
});

describe('angleDelta', () => {
  it('takes the short way round', () => {
    expect(angleDelta(0.1, 0.3)).toBeCloseTo(0.2, 12);
    expect(angleDelta(3, -3)).toBeCloseTo(TWO_PI - 6, 12);
    expect(angleDelta(-3, 3)).toBeCloseTo(6 - TWO_PI, 12);
  });
});

describe('clamp', () => {
  it('limits a value to a range', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
  });
});
