import { describe, expect, it } from 'vitest';
import { blackbodyHue } from '../blackbody';
import { SKY_DIM_FLOOR, aberratedAngle, dopplerFactor, dopplerTint, seenFromShip, skyBrightness, skyColorDoppler, tintColor } from './aberration';
import { farStarColor, farStarLook, seenFarStar } from './farStars';

describe('the sky from a ship near the speed of light (Milestone R)', () => {
  it('at β = 0 nothing moves and nothing changes color', () => {
    for (const theta of [0, 0.3, Math.PI / 2, 2.5, Math.PI]) {
      expect(aberratedAngle(theta, 0)).toBe(theta);
      expect(dopplerFactor(theta, 0)).toBe(1);
    }
    const seen = seenFromShip(1.234, { directionRad: -0.4, beta: 0 });
    expect(seen.directionRad).toBeCloseTo(1.234, 12);
    expect(seen.doppler).toBe(1);
    expect(dopplerTint(4_000, 1, blackbodyHue)).toEqual([1, 1, 1]);
  });

  it('at β = 0.5 a star 90° off is seen at 60°, on its own side of the line of motion', () => {
    expect(aberratedAngle(Math.PI / 2, 0.5)).toBeCloseTo(Math.PI / 3, 12);
    const motion = { directionRad: 0.7, beta: 0.5 };
    expect(seenFromShip(0.7 + Math.PI / 2, motion).directionRad).toBeCloseTo(0.7 + Math.PI / 3, 12);
    expect(seenFromShip(0.7 - Math.PI / 2, motion).directionRad).toBeCloseTo(0.7 - Math.PI / 3, 12);
    // Straight ahead and straight behind stay put.
    expect(seenFromShip(0.7, motion).directionRad).toBeCloseTo(0.7, 12);
    expect(Math.cos(seenFromShip(0.7 + Math.PI, motion).directionRad - 0.7)).toBeCloseTo(-1, 9);
  });

  it('the Doppler factor straight ahead is √((1 + β)/(1 − β)), and its inverse behind', () => {
    for (const beta of [0.01, 0.3, 0.5, 0.9]) {
      expect(dopplerFactor(0, beta)).toBeCloseTo(Math.sqrt((1 + beta) / (1 - beta)), 12);
      expect(dopplerFactor(Math.PI, beta)).toBeCloseTo(Math.sqrt((1 - beta) / (1 + beta)), 12);
    }
  });

  it('ahead turns blue, behind red', () => {
    const ahead = dopplerTint(5_800, dopplerFactor(0, 0.5), blackbodyHue);
    const behind = dopplerTint(5_800, dopplerFactor(Math.PI, 0.5), blackbodyHue);
    expect(ahead[2]).toBe(1);
    expect(ahead[0]).toBeLessThan(1);
    expect(behind[0]).toBe(1);
    expect(behind[2]).toBeLessThan(1);
    expect(tintColor(0xffffff, [1, 0.5, 0])).toBe(0xff8000);
  });

  it('another star: unchanged with no motion; ahead, bluer and brighter', () => {
    const rest = seenFarStar(0.3, 4e15, 0.05, 3_400, null);
    expect(rest).toEqual({ directionRad: 0.3, color: farStarColor(3_400), ...farStarLook(0.05, 4e15) });
    const ahead = seenFarStar(0.3, 4e15, 0.05, 3_400, { directionRad: 0.3, beta: 0.5 });
    expect(ahead.directionRad).toBeCloseTo(0.3, 12);
    expect(ahead.color).toBe(farStarColor(3_400 * skyColorDoppler(Math.sqrt(3))));
    expect(ahead.alpha).toBeGreaterThan(rest.alpha);
  });

  it('redshifted stars stay visible near lightspeed, and clearly red (2026-12-17)', () => {
    expect(skyBrightness(1)).toBe(1);
    expect(skyColorDoppler(1)).toBe(1);
    // Smooth across D = 1: no step either side.
    expect(skyBrightness(1 - 1e-9)).toBeCloseTo(1, 6);
    expect(skyBrightness(1 + 1e-9)).toBeCloseTo(1, 6);
    // Straight behind at 0.9c a star keeps nearly half its brightness, where D⁴ left a third of a percent.
    const behind = dopplerFactor(Math.PI, 0.9);
    expect(skyBrightness(behind)).toBeGreaterThan(SKY_DIM_FLOOR);
    expect(skyBrightness(behind)).toBeLessThan(0.5);
    // Even a hot star behind at 0.5c turns orange to red: blue well below red.
    const tint = dopplerTint(11_000, skyColorDoppler(dopplerFactor(Math.PI, 0.5)), blackbodyHue);
    expect(tint[0]).toBe(1);
    expect(tint[2]).toBeLessThan(0.6);
    // Brightness only grows with D.
    let last = 0;
    for (let d = 0.05; d < 5; d += 0.05) {
      expect(skyBrightness(d)).toBeGreaterThanOrEqual(last);
      last = skyBrightness(d);
    }
  });
});
