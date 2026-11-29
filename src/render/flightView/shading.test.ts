import { describe, expect, it } from 'vitest';

describe('star parallax', () => {
  it('keeps the far batch fixed and wraps every shift into one field size', async () => {
    const { PARALLAX_PX_PER_M, wrapShift } = await import('./stars');
    expect(PARALLAX_PX_PER_M[0]).toBe(0);
    for (const shift of [-1e7, -1, 0, 5, 4096, 1e9]) {
      expect(wrapShift(shift)).toBeGreaterThanOrEqual(0);
      expect(wrapShift(shift)).toBeLessThan(4096);
    }
    // A tiny move gives a tiny shift: no jump.
    expect(Math.abs(wrapShift(1.001) - wrapShift(1))).toBeCloseTo(0.001, 6);
  });
});
