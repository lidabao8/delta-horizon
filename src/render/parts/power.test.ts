import { describe, expect, it } from 'vitest';
import { PALETTE } from '../palette';
import { radiatorGlowColor } from './power';

const red = (color: number): number => (color >> 16) & 0xff;
const blue = (color: number): number => color & 0xff;

describe('radiator glow (2026-12-12)', () => {
  it('keeps the plain panel colour when cool or lightly loaded', () => {
    expect(radiatorGlowColor(0)).toBe(PALETTE.radiatorPanel);
    expect(radiatorGlowColor(0.1)).toBe(PALETTE.radiatorPanel);
    expect(radiatorGlowColor(-1)).toBe(PALETTE.radiatorPanel);
  });

  it('turns red, then orange, the more heat it carries', () => {
    const mid = radiatorGlowColor(0.45);
    const full = radiatorGlowColor(1);
    expect(red(mid)).toBeGreaterThan(blue(mid) * 3);
    expect(red(full)).toBeGreaterThan(blue(full) * 2);
    // Brighter and more orange at full load than at half.
    expect(((full >> 8) & 0xff)).toBeGreaterThan((mid >> 8) & 0xff);
    expect(radiatorGlowColor(2)).toBe(full);
  });
});
