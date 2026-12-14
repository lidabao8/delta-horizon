import { describe, expect, it } from 'vitest';
import { PALETTE } from '../palette';
import { radiatorGlowColor, radiatorGlows, radiatorTubeColor } from './power';
import { withEmissionPass } from './emissive';

const red = (color: number): number => (color >> 16) & 0xff;
const green = (color: number): number => (color >> 8) & 0xff;
const blue = (color: number): number => color & 0xff;

describe('radiator glow by temperature (2026-12-12)', () => {
  it('keeps the plain panel and copper tube colours while cool', () => {
    for (const k of [0, 250, 600]) {
      expect(radiatorGlowColor(k)).toBe(PALETTE.radiatorPanel);
      expect(radiatorTubeColor(k)).toBe(PALETTE.coolant);
      expect(radiatorGlows(k)).toBe(false);
    }
  });

  it('turns dark red, then red, then orange as it heats, never yellow-white at full load', () => {
    const dull = radiatorGlowColor(1000);
    const full = radiatorGlowColor(1500);
    expect(red(dull)).toBeGreaterThan(blue(dull) * 3);
    expect(red(dull)).toBeLessThan(170);
    expect(red(full)).toBeGreaterThan(230);
    expect(green(full)).toBeGreaterThan(green(dull));
    expect(blue(full)).toBeLessThan(20);
  });

  it('changes smoothly: no jump between neighbouring temperatures', () => {
    let last = radiatorGlowColor(500);
    let lastTube = radiatorTubeColor(500);
    for (let k = 501; k <= 1600; k += 1) {
      const now = radiatorGlowColor(k);
      const tube = radiatorTubeColor(k);
      for (const shift of [16, 8, 0]) {
        expect(Math.abs(((now >> shift) & 0xff) - ((last >> shift) & 0xff))).toBeLessThanOrEqual(3);
        expect(Math.abs(((tube >> shift) & 0xff) - ((lastTube >> shift) & 0xff))).toBeLessThanOrEqual(3);
      }
      last = now;
      lastTube = tube;
    }
  });

  it('gives only its own light in the self-lit pass: dim dull red, not the white panel', () => {
    let lit = 0;
    withEmissionPass(() => {
      lit = radiatorGlowColor(820);
    });
    expect(red(lit)).toBeLessThan(130);
    expect(green(lit)).toBeLessThan(30);
    expect(blue(lit)).toBe(0);
  });
});
