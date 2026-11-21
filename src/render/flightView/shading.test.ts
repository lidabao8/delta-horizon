import { describe, expect, it } from 'vitest';
import { BANDS, bandQuad } from './shading';

describe('shading bands', () => {
  it('cover the whole width with no gap or overlap', () => {
    expect(BANDS[0]!.from).toBe(-1);
    expect(BANDS[BANDS.length - 1]!.to).toBe(1);
    for (let i = 1; i < BANDS.length; i += 1) expect(BANDS[i]!.from).toBe(BANDS[i - 1]!.to);
  });

  it('light the left and darken the right (one light for everything)', () => {
    const highlight = BANDS.filter((b) => b.color === 0xffffff && b.alpha > 0);
    const shadow = BANDS.filter((b) => b.color === 0 && b.alpha > 0);
    expect(Math.max(...highlight.map((b) => b.to))).toBeLessThanOrEqual(0);
    expect(Math.min(...shadow.map((b) => b.from))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...shadow.map((b) => b.alpha))).toBeGreaterThan(Math.max(...highlight.map((b) => b.alpha)) * 0.9);
  });

  it('follow a tapering solid: the far edge of a cone narrows with the cone', () => {
    const far = BANDS[BANDS.length - 1]!;
    const quad = bandQuad(far, 0, 0, 2, 1, 0.5);
    expect(quad).toEqual([0.6, 0, 1, 0, 0.5, 2, 0.3, 2]);
  });
});
