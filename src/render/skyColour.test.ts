import { describe, expect, it } from 'vitest';
import { skyMix, skyOpacity, skyRgb } from './skyColour';

describe('sky colour by air density', () => {
  it('is the low colour at the surface and the high colour in space', () => {
    expect(skyRgb(1, 0x8fc3ec, 0x23467c)).toEqual([0x8f, 0xc3, 0xec]);
    expect(skyRgb(0, 0x8fc3ec, 0x23467c)).toEqual([0x23, 0x46, 0x7c]);
  });

  it('moves smoothly: neighbouring rows of the strip differ by about one level or less, for the real atmospheres', () => {
    // Top at 7 to 9 scale heights, 1024 rows, white to black (the worst case for banding).
    for (const heights of [7, 9]) {
      let previous = 255;
      for (let row = 1; row < 1024; row += 1) {
        const density = Math.exp((-heights * row) / 1023);
        const now = skyRgb(density, 0xffffff, 0x000000)[0];
        expect(Math.abs(now - previous)).toBeLessThan(1.6);
        previous = now;
      }
    }
  });

  it('is monotonic, and holds its colour later than a square root would', () => {
    for (let d = 0.01; d < 1; d += 0.01) expect(skyMix(d + 0.01)).toBeGreaterThanOrEqual(skyMix(d));
    expect(skyMix(0.1)).toBeGreaterThan(Math.sqrt(0.1));
    expect(skyOpacity(0)).toBe(0);
    expect(skyOpacity(1)).toBeGreaterThan(0.99);
  });
});

describe('the map atmosphere rings', () => {
  it('start at the top of the air with the faintest ring, and the strongest hugs the surface', async () => {
    const { atmosphereRings } = await import('./skyColour');
    const rings = atmosphereRings(70000, 5600, 0x8fc3ec, 0x23467c);
    expect(rings[0]!.altitudeM).toBe(70000);
    for (let i = 1; i < rings.length; i += 1) {
      expect(rings[i]!.altitudeM).toBeLessThan(rings[i - 1]!.altitudeM);
      expect(rings[i]!.alpha).toBeGreaterThanOrEqual(rings[i - 1]!.alpha);
    }
  });
});
