import { describe, expect, it } from 'vitest';
import { reentryTarget } from './aero';

/** 2026-12-17: a hull still hot from the climb draws no plasma where there is no air. */
describe('re-entry plasma target', () => {
  it('is zero in vacuum however hot the hull is', () => {
    expect(reentryTarget(1, 0, 3300, 0)).toBe(0);
  });

  it('shows a hot hull in air at speed', () => {
    expect(reentryTarget(0.8, 0.001, 3000, 5000)).toBeGreaterThan(0.9);
  });

  it('fades smoothly as the dynamic pressure falls, with no step', () => {
    let previous = reentryTarget(0.8, 0, 3000, 200);
    for (let q = 200; q >= 0; q -= 0.25) {
      const now = reentryTarget(0.8, 0, 3000, q);
      expect(now).toBeLessThanOrEqual(previous + 1e-12);
      expect(previous - now).toBeLessThan(0.02);
      previous = now;
    }
    expect(previous).toBe(0);
  });
});
