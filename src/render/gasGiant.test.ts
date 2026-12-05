import { describe, expect, it } from 'vitest';
import type { Graphics } from 'pixi.js';
import {
  TITANUS_RINGS,
  bandPolygon,
  drawGasGiantCloseUp,
  gasGiantProfile,
  gasGiantStrata,
  isGasGiantLook,
  resolveRings,
  ringBandPolygon,
  visibleRingIntervals,
  type PolyGraphics,
} from './gasGiant';
import { drawPlanet, type PlanetFrame, type PlanetLook } from './planetShape';
import type { ArcView } from './flightView/arc';

interface FillCall {
  readonly points: number[];
  readonly style: number | { color: number; alpha: number };
}

function makeRecorder(): { graphics: PolyGraphics; calls: FillCall[] } {
  const calls: FillCall[] = [];
  const graphics: PolyGraphics = {
    poly(points: number[]) {
      return {
        fill(style: number | { color: number; alpha: number }) {
          calls.push({ points: [...points], style });
          return this;
        },
      };
    },
  };
  return { graphics, calls };
}

const BASE_FRAME: PlanetFrame = {
  cx: 100,
  cy: -50,
  k: 0.0001,
  flip: true,
  rotationRad: 0.3,
  radiusM: 4_200_000,
  n: 128,
};

describe('gasGiant profiles and detection', () => {
  it('provides cloud-band profiles for Tempest, Titanus, and Aster, and not Cradle', () => {
    for (const id of ['tempest', 'titanus', 'aster']) {
      const profile = gasGiantProfile(id);
      expect(profile).not.toBeNull();
      expect(profile!.bands.length).toBeGreaterThanOrEqual(5);
      expect(isGasGiantLook({ planetId: id })).toBe(true);
    }
    expect(gasGiantProfile('cradle')).toBeNull();
    expect(isGasGiantLook({ planetId: 'cradle' })).toBe(false);
    expect(isGasGiantLook({ planetId: 'tempest', gasGiant: false })).toBe(false);
    expect(isGasGiantLook({ gasGiant: true })).toBe(true);
  });

  it('gives rings to Titanus only, with an inner/outer gap', () => {
    const rings = resolveRings({ planetId: 'titanus' });
    expect(rings).toEqual(TITANUS_RINGS);
    expect(rings!.bands.length).toBeGreaterThanOrEqual(3);
    // Cassini-style gap between B-ring (1.85 R) and A-ring (1.94 R).
    const bOuter = rings!.bands[1]!.outerRadii;
    const aInner = rings!.bands[rings!.bands.length - 1]!.innerRadii;
    expect(aInner).toBeGreaterThan(bOuter);

    expect(resolveRings({ planetId: 'tempest' })).toBeNull();
    expect(resolveRings({ planetId: 'aster' })).toBeNull();
    expect(resolveRings({ planetId: 'cradle' })).toBeNull();
  });
});

describe('bandPolygon and ringBandPolygon geometry', () => {
  it('keeps every cloud band vertex strictly within the planet disc in both y-up and y-down frames', () => {
    const maxR = BASE_FRAME.radiusM * BASE_FRAME.k * 1.0001;
    for (const flip of [false, true]) {
      const frame: PlanetFrame = { ...BASE_FRAME, flip };
      for (const [u0, u1] of [[-1, -0.72], [-0.34, -0.1], [-0.1, 0.16], [0.72, 1]] as const) {
        const pts = bandPolygon(frame, u0, u1, 0.24, 1.3);
        expect(pts.length).toBeGreaterThanOrEqual(12);
        for (let i = 0; i < pts.length; i += 2) {
          const dist = Math.hypot(pts[i]! - frame.cx, pts[i + 1]! - frame.cy);
          expect(dist).toBeLessThanOrEqual(maxR);
        }
      }
    }
  });

  it('places ring ribbon vertices within the expected elliptical bounds', () => {
    const pts = ringBandPolygon(BASE_FRAME, 1.46, 1.85, TITANUS_RINGS.tiltRad, TITANUS_RINGS.aspect, 0, Math.PI, 24);
    expect(pts.length).toBe((24 + 1) * 2 * 2);
    const minExpected = 1.46 * TITANUS_RINGS.aspect * BASE_FRAME.radiusM * BASE_FRAME.k * 0.999;
    const maxExpected = 1.85 * BASE_FRAME.radiusM * BASE_FRAME.k * 1.001;
    for (let i = 0; i < pts.length; i += 2) {
      const dist = Math.hypot(pts[i]! - BASE_FRAME.cx, pts[i + 1]! - BASE_FRAME.cy);
      expect(dist).toBeGreaterThanOrEqual(minExpected);
      expect(dist).toBeLessThanOrEqual(maxExpected);
    }
  });

  it('clips close-up ring intervals to the visible half and skips out-of-view rings', () => {
    const farView: ArcView = { centreX: 0, centreY: -20_000_000, focusAngleRad: Math.PI / 2, focusDistanceM: 20_000_000, viewRadiusM: 1_000_000, zoom: 0.001 };
    expect(visibleRingIntervals(farView, 4_200_000, TITANUS_RINGS, 'back')).toEqual([]);

    const ansaX = -1.7 * 4_200_000 * Math.cos(TITANUS_RINGS.tiltRad);
    const ansaY = -1.7 * 4_200_000 * Math.sin(TITANUS_RINGS.tiltRad);
    const closeView: ArcView = {
      centreX: ansaX,
      centreY: ansaY,
      focusAngleRad: TITANUS_RINGS.tiltRad,
      focusDistanceM: 1.7 * 4_200_000,
      viewRadiusM: 50_000,
      zoom: 0.01,
    };
    const back = visibleRingIntervals(closeView, 4_200_000, TITANUS_RINGS, 'back');
    const front = visibleRingIntervals(closeView, 4_200_000, TITANUS_RINGS, 'front');
    expect(back.length).toBeGreaterThan(0);
    expect(front.length).toBeGreaterThan(0);
    expect(back[0]![1] - back[0]![0]).toBeLessThan(0.5);
  });
});

describe('drawPlanet and floorless close-up strata', () => {
  it('draws back rings, cloud bands, and front rings for Titanus in drawPlanet', () => {
    const look: PlanetLook = {
      groundColor: 0xd9c58f,
      soilColor: 0x8a7448,
      cloudColor: 0xf6ecd0,
      hazeColor: 0xe6d6a6,
      planetId: 'titanus',
      gasGiant: true,
    };
    const { graphics, calls } = makeRecorder();
    drawPlanet(graphics as unknown as Graphics, BASE_FRAME, look, BASE_FRAME.k, null);
    // 4 back ring bands + 1 base disc + 8 cloud bands + 4 front ring bands = 17 fills.
    expect(calls.length).toBe(TITANUS_RINGS.bands.length * 2 + 1 + gasGiantProfile('titanus')!.bands.length);
  });

  it('runs deep cloud strata continuously across the crush floor with no ground edge', () => {
    const look: PlanetLook = {
      groundColor: 0xc99a6b,
      soilColor: 0x7a5236,
      cloudColor: 0xf0dcc0,
      hazeColor: 0xd8b48a,
      planetId: 'tempest',
      gasGiant: true,
      floorDepthM: 86_000,
    };
    const strata = gasGiantStrata(look, 86_000);
    // No stratum boundary sits at the crush floor (86,000 m).
    expect(strata.some((s) => Math.abs(s.outerDepthM - 86_000) < 1000 || Math.abs(s.innerDepthM - 86_000) < 1000)).toBe(false);

    // Camera sitting right at the crush floor renders smooth deep haze (1 stratum) and never throws.
    const floorView: ArcView = {
      centreX: 0,
      centreY: -(5_000_000 - 86_000),
      focusAngleRad: Math.PI / 2,
      focusDistanceM: 5_000_000 - 86_000,
      viewRadiusM: 2_000,
      zoom: 0.5,
    };
    const soil = makeRecorder();
    const wisps = makeRecorder();
    const piece = drawGasGiantCloseUp(soil.graphics, wisps.graphics, floorView, 5_000_000, 0, look, 86_000);
    expect(piece).not.toBeNull();
    expect(soil.calls.length).toBe(1);
    expect(soil.calls[0]!.style).toBe(look.soilColor);
  });
});
