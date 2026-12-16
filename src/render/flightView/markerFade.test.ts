import { describe, expect, it } from 'vitest';
import { drawnExtentM, vesselShown } from './markerFade';

describe('marker fade', () => {
  it('shows the vessel down to a few pixels, then cross-fades to the marker', () => {
    expect(vesselShown(14)).toBe(1);
    expect(vesselShown(6)).toBe(1);
    expect(vesselShown(4.5)).toBeCloseTo(0.5, 6);
    expect(vesselShown(3)).toBe(0);
  });

  it('counts an open parachute, so a vessel under its canopy stays drawn longer', () => {
    expect(drawnExtentM(4, null)).toBe(4);
    expect(drawnExtentM(4, { dragAreaM2: 400, open: 0 })).toBe(4);
    expect(drawnExtentM(4, { dragAreaM2: 400, open: 1 })).toBeGreaterThan(20);
  });
});
