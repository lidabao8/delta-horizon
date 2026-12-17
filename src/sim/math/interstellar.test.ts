import { describe, expect, it } from 'vitest';
import { dustFluxWM2, laserPushN, linkRateShare, magSailDragN, ramjetThrustN, seededShare, STANDARD_G_MS2 } from './interstellar';
import { SPEED_OF_LIGHT_MS } from './units';

const C = SPEED_OF_LIGHT_MS;
const RHO = 1.7e-21;
const AREA = Math.PI * 2e6 ** 2;

describe('ramjet thrust (docs/milestone-i.md section 3.1)', () => {
  const thrustMN = (beta: number, push = 0.9): number => ramjetThrustN(beta * C, AREA, RHO, 0.007, push) / 1e6;
  it('matches the plan table at a 2,000 km scoop', () => {
    const table: [number, number][] = [[0.03, 4.95], [0.05, 6.98], [0.1, 9.64], [0.2, 11.23], [0.5, 11.73], [0.9, 10.3], [0.99, 3.87]];
    for (const [beta, mn] of table) expect(thrustMN(beta)).toBeCloseTo(mn, 1);
  });
  it('goes to zero near 0.866c when only half of the fusion energy pushes', () => {
    expect(Math.abs(thrustMN(0.866, 0.5))).toBeLessThan(0.1);
    expect(thrustMN(0.8, 0.5)).toBeGreaterThan(1);
  });
  it('matches the slow-speed form ṁ(√(v² + 2εηc²) − v)', () => {
    const v = 0.03 * C;
    const flow = RHO * AREA * v;
    const slow = flow * (Math.sqrt(v * v + 2 * 0.007 * 0.9 * C * C) - v);
    expect(ramjetThrustN(v, AREA, RHO, 0.007, 0.9) / slow).toBeCloseTo(1, 2);
  });
});

describe('magnetic sail', () => {
  it('is γ²ρAv², capped at the brake limit', () => {
    const v = 0.05 * C;
    const g = 1 / Math.sqrt(1 - 0.05 ** 2);
    expect(magSailDragN(v, AREA, RHO, 1e9, 2 * STANDARD_G_MS2)).toBeCloseTo(g * g * RHO * AREA * v * v, 0);
    expect(magSailDragN(0.5 * C, AREA, RHO, 1e6, 2 * STANDARD_G_MS2)).toBeCloseTo(2 * STANDARD_G_MS2 * 1e6, 3);
  });
  it('slows 1,000 t from 0.5c to 0.03c in about 127 days', () => {
    let u = (0.5 * C) / Math.sqrt(0.75);
    let t = 0;
    const dt = 600;
    for (;;) {
      const gamma = Math.sqrt(1 + (u / C) ** 2);
      const v = u / gamma;
      if (v <= 0.03 * C) break;
      u -= (magSailDragN(v, AREA, RHO, 1e6, 2 * STANDARD_G_MS2) / 1e6) * dt;
      t += dt;
    }
    expect(t / 86400).toBeGreaterThan(120);
    expect(t / 86400).toBeLessThan(135);
  });
});

describe('laser push', () => {
  it('is 2P/c at rest within range', () => {
    expect(laserPushN(1e9, 1e10, 2e14, 0)).toBeCloseTo((2 * 1e9) / C, 9);
  });
  it('fades as (range/distance)² beyond the range and with the Doppler factor', () => {
    expect(laserPushN(1e9, 4e14, 2e14, 0)).toBeCloseTo((2 * 1e9) / C / 4, 9);
    expect(laserPushN(1e9, 1e10, 2e14, 0.2 * C)).toBeCloseTo(((2 * 1e9) / C) * (0.8 / 1.2), 9);
  });
});

describe('dust', () => {
  it('brings γ(γ−1)ρc²v per m²', () => {
    const v = 0.5 * C;
    const g = 1 / Math.sqrt(0.75);
    expect(dustFluxWM2(v, 1.7e-23)).toBeCloseTo(g * (g - 1) * 1.7e-23 * C * C * v, 6);
    expect(dustFluxWM2(0.2 * C, 1.7e-23)).toBeCloseTo(1.93, 1);
  });
});

describe('link rate and the dice', () => {
  it('is full in range and at rest, less with distance and recession', () => {
    expect(linkRateShare(1e10, 1e12, 0)).toBe(1);
    expect(linkRateShare(2e12, 1e12, 0)).toBeCloseTo(0.25, 9);
    expect(linkRateShare(1e10, 1e12, 0.5 * C)).toBeCloseTo(1 / 3, 9);
  });
  it('gives the same share for the same seed and slot, spread over [0, 1)', () => {
    expect(seededShare('v1', 7)).toBe(seededShare('v1', 7));
    let sum = 0;
    for (let i = 0; i < 2000; i += 1) {
      const share = seededShare('vessel', i);
      expect(share).toBeGreaterThanOrEqual(0);
      expect(share).toBeLessThan(1);
      sum += share;
    }
    expect(sum / 2000).toBeGreaterThan(0.45);
    expect(sum / 2000).toBeLessThan(0.55);
  });
});
