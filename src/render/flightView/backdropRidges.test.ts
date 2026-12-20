import { describe, expect, it } from 'vitest';
import { Graphics } from 'pixi.js';
import {
  ALTITUDE_FADE_FROM_M,
  ALTITUDE_FADE_TO_M,
  BACKDROP_LAYERS,
  drawBackdropRidges,
  layerAlpha,
  layerColor,
  layerHeightM,
  periodicNoise,
  slideShare,
  type BackdropSurface,
} from './backdropRidges';
import type { ArcView } from './arc';

const KINDS: BackdropSurface[] = ['grass', 'rock', 'sand', 'regolith', 'scorched'];

describe('background ridges', () => {
  it('slide less than the ground when zoomed in, and nearly with it when zoomed out', () => {
    expect(slideShare(60, 5_000)).toBeLessThan(0.02);
    expect(slideShare(200_000, 5_000)).toBeGreaterThan(0.95);
    expect(slideShare(60, 16_000)).toBeLessThan(slideShare(60, 5_000));
  });

  it('fade out as they near the ground’s slide and as the camera climbs', () => {
    expect(layerAlpha(0.01, 0)).toBe(1);
    expect(layerAlpha(0.9, 0)).toBe(0);
    expect(layerAlpha(0.01, ALTITUDE_FADE_FROM_M)).toBe(1);
    expect(layerAlpha(0.01, ALTITUDE_FADE_TO_M)).toBe(0);
    let last = 2;
    for (let share = 0; share <= 1; share += 0.05) {
      const a = layerAlpha(share, 0);
      expect(a).toBeLessThanOrEqual(last);
      last = a;
    }
  });

  it('noise meets itself round the world', () => {
    for (const t of [0, 0.3, 5.7]) expect(periodicNoise(t + 40, 40, 3)).toBeCloseTo(periodicNoise(t, 40, 3), 12);
  });

  it('heights stay positive and bounded, and match across longitude 0 = 2π', () => {
    const radiusM = 600_000;
    for (const layer of BACKDROP_LAYERS) {
      for (const kind of KINDS) {
        for (let i = 0; i < 400; i += 1) {
          const h = layerHeightM(layer, kind, radiusM, (i / 400) * 2 * Math.PI);
          expect(h).toBeGreaterThan(0);
          expect(h).toBeLessThanOrEqual(layer.amplitudeM * 1.3 * 1.2 + 1e-9);
        }
        expect(layerHeightM(layer, kind, radiusM, 2 * Math.PI - 1e-9)).toBeCloseTo(layerHeightM(layer, kind, radiusM, 0), 3);
      }
    }
  });

  it('wash toward the haze with air, darken without, and darken at night', () => {
    const [far, near] = BACKDROP_LAYERS;
    const style = { surface: 'grass' as const, groundColor: 0x567f3f, hazeColor: 0x7ab6e6, dark: 0 };
    const blue = (c: number) => c & 0xff;
    expect(blue(layerColor(far!, style, 0))).toBeGreaterThan(blue(layerColor(near!, style, 0)));
    const airless = { surface: 'regolith' as const, groundColor: 0xa9a7a0, dark: 0 };
    expect(layerColor(far!, airless, 0)).not.toBe(airless.groundColor);
    expect(layerColor(far!, { ...style, dark: 1 }, 0) & 0xff).toBeLessThan(layerColor(far!, style, 0) & 0xff);
  });

  it('draw nothing once faded, and something at the pad', () => {
    const radiusM = 600_000;
    const view = (zoom: number, altitudeM: number): ArcView => ({
      centreX: 0,
      centreY: -(radiusM + altitudeM),
      focusAngleRad: Math.PI / 2,
      focusDistanceM: radiusM + altitudeM,
      viewRadiusM: 900 / zoom,
      zoom,
    });
    const style = { surface: 'grass' as const, groundColor: 0x567f3f, hazeColor: 0x7ab6e6, dark: 0 };
    const count = (v: ArcView) => {
      const g = new Graphics();
      drawBackdropRidges(g, v, radiusM, 0, (v.viewRadiusM * 1.2) / radiusM, style);
      return g.context.instructions.length;
    };
    expect(count(view(14, 0))).toBeGreaterThan(0);
    expect(count(view(14, 40_000))).toBe(0);
    expect(count(view(0.002, 0))).toBe(0);
  });
});
