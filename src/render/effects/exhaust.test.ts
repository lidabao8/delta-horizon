import { describe, expect, it } from 'vitest';
import { PARTICLE_CAP, firingNozzles, particleCap, plumeShape, shockDiamonds, smokeRatePerS } from './exhaust';

describe('particle cap', () => {
  it('is 600 at high, 240 at medium, none at low, and none under reduced flashing', () => {
    expect(PARTICLE_CAP).toEqual({ low: 0, medium: 240, high: 600 });
    expect(particleCap('high', false)).toBe(600);
    expect(particleCap('high', true)).toBe(0);
  });
});

describe('smoke', () => {
  it('needs air and a lit engine, and grows with output and quality', () => {
    expect(smokeRatePerS(1, 0, 'high')).toBe(0);
    expect(smokeRatePerS(0, 1, 'high')).toBe(0);
    expect(smokeRatePerS(1, 1, 'low')).toBe(0);
    expect(smokeRatePerS(1, 1, 'high')).toBeGreaterThan(smokeRatePerS(1, 1, 'medium'));
    expect(smokeRatePerS(1, 1, 'high')).toBeGreaterThan(smokeRatePerS(0.4, 1, 'high'));
    expect(smokeRatePerS(1, 0.2, 'high')).toBeLessThan(smokeRatePerS(1, 1, 'high'));
  });
  it('leaves room under the cap for a busy launch: five engines at full output, puffs living 3.5 s', () => {
    expect(5 * smokeRatePerS(1, 1, 'high') * 3.5).toBeLessThanOrEqual(PARTICLE_CAP.high);
  });
});

describe('plume shape', () => {
  it('is tight in thick air and wide and faint in a vacuum', () => {
    const air = plumeShape(1, 0, 1);
    const vacuum = plumeShape(1, 1, 1);
    expect(vacuum.bulgeM).toBeGreaterThan(air.bulgeM * 2);
    expect(vacuum.outerAlpha).toBeLessThan(air.outerAlpha);
    expect(plumeShape(1, 0, 1).lengthM).toBeGreaterThan(plumeShape(0.2, 0, 1).lengthM);
  });
  it('is short, slim and faint at a low throttle, and smaller than before at every throttle (2026-12-12)', () => {
    const full = plumeShape(1, 0, 1);
    expect(full.lengthM).toBeCloseTo(8.5, 9);
    expect(full.bulgeM).toBeCloseTo(0.9, 9);
    expect(full.outerAlpha).toBeCloseTo(0.5, 9);
    const low = plumeShape(0.1, 0, 1);
    expect(low.lengthM).toBeLessThan(1);
    expect(low.lengthM).toBeLessThan(full.lengthM * 0.12);
    expect(low.bulgeM).toBeLessThan(full.bulgeM * 0.5);
    // Smaller than the first version of the morning (length 0.8 + 10.5 output^0.8 nozzle widths) at every throttle.
    for (let k = 1; k <= 10; k += 1) expect(plumeShape(k / 10, 0, 1).lengthM).toBeLessThan(0.8 + 10.5 * (k / 10) ** 0.8);
    expect(low.outerAlpha).toBeLessThan(full.outerAlpha);
    // Grows steadily with output.
    for (let k = 1; k < 10; k += 1) expect(plumeShape(k / 10 + 0.1, 0, 1).lengthM).toBeGreaterThan(plumeShape(k / 10, 0, 1).lengthM);
  });
  it('shows shock diamonds only in a strong plume in thick air', () => {
    expect(shockDiamonds(1, 0, 1, 8).length).toBeGreaterThanOrEqual(3);
    expect(shockDiamonds(1, 0.9, 1, 8)).toEqual([]);
    expect(shockDiamonds(0.2, 0, 1, 3)).toEqual([]);
  });
});

describe('RCS nozzles', () => {
  it('fires the tail nozzle to push toward the nose and the nose nozzle to push back', () => {
    expect(firingNozzles(1, 0, 0, true, true)).toEqual([{ end: 'bottom', dx: 0, dy: -1 }]);
    expect(firingNozzles(-1, 0, 0, true, true)).toEqual([{ end: 'top', dx: 0, dy: 1 }]);
  });
  it('pushes left from the block whose nozzle points right, and right from the other', () => {
    expect(firingNozzles(0, 1, 0, true, true)).toEqual([{ end: 'outward', dx: 1, dy: 0 }]);
    expect(firingNozzles(0, 1, 0, false, true)).toEqual([]);
    expect(firingNozzles(0, -1, 0, false, true)).toEqual([{ end: 'outward', dx: -1, dy: 0 }]);
  });
  it('turns counter-clockwise by firing right near the nose and left near the tail, never both ends of one nozzle', () => {
    expect(firingNozzles(0, 0, 1, true, true)).toHaveLength(1);
    expect(firingNozzles(0, 0, 1, true, false)).toEqual([]);
    expect(firingNozzles(0, 0, 1, false, false)).toEqual([{ end: 'outward', dx: -1, dy: 0 }]);
    expect(firingNozzles(0, 0, 0, true, true)).toEqual([]);
  });
});
