import { describe, expect, it } from 'vitest';
import { aeroTargets, reentryTarget } from './aero';

describe('aero effect strengths', () => {
  // 2026-12-17: the user saw the shock cones only faintly when flying fast; the shock needed 6 kPa of dynamic pressure for full
  // strength, so it all but vanished in the thin air where rockets fly fastest.
  it('shows the shock at full strength in thin air at high Mach', () => {
    expect(aeroTargets(3, 3000, 0.02, 0).shock).toBeCloseTo(1, 5);
    expect(aeroTargets(2, 1000, 0.01, 0).shock).toBeGreaterThan(0.6);
  });

  it('has no shock below Mach 1.05 and none in empty space', () => {
    expect(aeroTargets(1.0, 20000, 0.5, 0).shock).toBe(0);
    expect(aeroTargets(5, 0, 0, 0).shock).toBe(0);
  });

  it('changes smoothly with Mach and dynamic pressure, with no step', () => {
    let last = aeroTargets(1, 3000, 0.1, 0).shock;
    for (let m = 1.001; m <= 2; m += 0.001) {
      const now = aeroTargets(m, 3000, 0.1, 0).shock;
      expect(Math.abs(now - last)).toBeLessThan(0.006);
      last = now;
    }
    last = aeroTargets(2, 0, 0.1, 0).shock;
    for (let q = 10; q <= 6000; q += 10) {
      const now = aeroTargets(2, q, 0.1, 0).shock;
      expect(Math.abs(now - last)).toBeLessThan(0.03);
      last = now;
    }
  });

  it('dims the shock during re-entry but keeps it', () => {
    expect(aeroTargets(5, 3000, 0.02, 1).shock).toBeCloseTo(0.4, 5);
  });
});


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
