import { describe, expect, it } from 'vitest';
import type { Graphics } from 'pixi.js';
import {
  TITANUS_RINGS,
  bandEdges,
  cloudDeckShapes,
  hasCloudDeck,
  drawGasGiant,
  gasGiantBandShapes,
  gasGiantBands,
  rippleShape,
  gasGiantPiece,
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

describe('band shapes and ringBandPolygon geometry', () => {
  it('builds bands from strips and low, soft ripples (no triangles, circles or ovals)', () => {
    for (const planetId of ['tempest', 'titanus', 'aster']) {
      const look: PlanetLook = { groundColor: 0xc99a6b, soilColor: 0x7a5236, planetId, gasGiant: true };
      const shapes = gasGiantBandShapes(look);
      const strips = gasGiantProfile(planetId)!.bands.length;
      expect(shapes.length).toBeGreaterThan(strips * 3);
      for (const shape of shapes.slice(0, strips)) expect(shape.pts.length / 2).toBe(4);
      for (const shape of shapes.slice(strips)) {
        // A swell drawn with many short lines, much wider than high.
        expect(shape.pts.length / 2).toBeGreaterThanOrEqual(8);
        const xs = shape.pts.filter((_, i) => i % 2 === 0);
        const ys = shape.pts.filter((_, i) => i % 2 === 1);
        const width = Math.max(...xs) - Math.min(...xs);
        const height = Math.max(...ys) - Math.min(...ys);
        expect(height).toBeLessThan(width * 0.3);
      }
    }
  });

  it('moves the ripples across the face as the giant turns, and only shows the near side', () => {
    const look: PlanetLook = { groundColor: 0xc99a6b, soilColor: 0x7a5236, planetId: 'tempest', gasGiant: true };
    const { ripples } = gasGiantBands(look);
    const r = ripples[0]!;
    const near = rippleShape(r, -r.lonRad);
    expect(near).not.toBeNull();
    // Face on, its middle sits at the centre line of the face.
    const xs = near!.filter((_, i) => i % 2 === 0);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(0, 1);
    const later = rippleShape(r, -r.lonRad + 0.3)!;
    expect(later[0]!).toBeGreaterThan(near![0]!);
    expect(rippleShape(r, Math.PI - r.lonRad)).toBeNull();
  });

  it('turns Aster on its side like Uranus: bands near vertical, unlike the others', () => {
    expect(Math.abs(Math.cos(gasGiantProfile('aster')!.bandTiltRad))).toBeLessThan(0.2);
    expect(Math.abs(Math.cos(gasGiantProfile('tempest')!.bandTiltRad))).toBeGreaterThan(0.9);
  });

  it('keeps every band fill inside the cloud tops, whole, in both y-up and y-down frames', () => {
    const look: PlanetLook = { groundColor: 0xd9c58f, soilColor: 0x8a7448, cloudColor: 0xf6ecd0, planetId: 'titanus', gasGiant: true };
    for (const flip of [false, true]) {
      const frame: PlanetFrame = { ...BASE_FRAME, flip };
      const { graphics, calls } = makeRecorder();
      drawGasGiant(graphics, makeRecorder().graphics, frame, look, frame.k, null);
      const maxR = frame.radiusM * frame.k * 1.0001;
      for (const call of calls) {
        for (let i = 0; i < call.points.length; i += 2) {
          expect(Math.hypot(call.points[i]! - frame.cx, call.points[i + 1]! - frame.cy)).toBeLessThanOrEqual(maxR);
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
  it('draws back rings, the cloud body, and front rings for Titanus in drawPlanet', () => {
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
    const rings = TITANUS_RINGS.bands.length;
    // Back rings first, front rings last, and the cloud layers and every band in between.
    expect(calls.length).toBeGreaterThanOrEqual(rings * 2 + gasGiantProfile('titanus')!.bands.length);
    for (const call of [...calls.slice(0, rings), ...calls.slice(-rings)]) {
      const dist = Math.hypot(call.points[0]! - BASE_FRAME.cx, call.points[1]! - BASE_FRAME.cy);
      expect(dist).toBeGreaterThan(BASE_FRAME.radiusM * BASE_FRAME.k * 1.2);
    }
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

    // Camera sitting right at the crush floor: one opaque layer of deep haze, only see-through bands over it, never throws.
    const floorView: ArcView = {
      centreX: 0,
      centreY: -(5_000_000 - 86_000),
      focusAngleRad: Math.PI / 2,
      focusDistanceM: 5_000_000 - 86_000,
      viewRadiusM: 2_000,
      zoom: 0.5,
    };
    const piece = gasGiantPiece(floorView, 5_000_000, 86_000);
    expect(piece).not.toBeNull();
    const frame: PlanetFrame = { cx: floorView.centreX, cy: floorView.centreY, k: 1, flip: false, rotationRad: 0, radiusM: 5_000_000, n: 2 ** 28 };
    const soil = makeRecorder();
    drawGasGiant(soil.graphics, makeRecorder().graphics, frame, look, floorView.zoom, piece);
    expect(soil.calls[0]!.style).toBe(look.soilColor);
    expect(soil.calls.slice(1).every((c) => typeof c.style !== 'number')).toBe(true);
  });

  it('keeps the bands close up: the same shapes cut to the view, so zooming in drops none', () => {
    const look: PlanetLook = { groundColor: 0xc99a6b, soilColor: 0x7a5236, cloudColor: 0xf0dcc0, planetId: 'tempest', gasGiant: true, floorDepthM: 86_000 };
    const R = 5_000_000;
    // Just above the cloud tops on the right-hand rim, 40 km across.
    const view: ArcView = { centreX: -(R + 5_000), centreY: 0, focusAngleRad: 0, focusDistanceM: R + 5_000, viewRadiusM: 20_000, zoom: 0.03 };
    const piece = gasGiantPiece(view, R, 86_000)!;
    const frame: PlanetFrame = { cx: view.centreX, cy: view.centreY, k: 1, flip: false, rotationRad: 0, radiusM: R, n: 2 ** 28 };
    const close = makeRecorder();
    drawGasGiant(close.graphics, makeRecorder().graphics, frame, look, view.zoom, piece);
    const bandFills = close.calls.filter((c) => typeof c.style !== 'number');
    expect(bandFills.length).toBeGreaterThan(0);
    // Everything drawn stays near the view: no vertex far off screen.
    for (const call of close.calls) {
      for (let i = 0; i < call.points.length; i += 2) expect(Math.max(Math.abs(call.points[i]!), Math.abs(call.points[i + 1]!))).toBeLessThan(60_000);
    }
  });
});

describe('gas giant seams (2026-12-13)', () => {
  it('never lays two band strips over each other', () => {
    for (const planetId of ['tempest', 'titanus', 'aster']) {
      const look: PlanetLook = { groundColor: 0xc99a6b, soilColor: 0x7a5236, planetId, gasGiant: true };
      const spans = gasGiantBands(look).strips.map((s) => [Math.min(s.pts[1]!, s.pts[5]!), Math.max(s.pts[1]!, s.pts[5]!)] as const);
      spans.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < spans.length; i += 1) expect(spans[i]![0]).toBeGreaterThanOrEqual(spans[i - 1]![1] - 1e-12);
    }
    const edges = bandEdges([
      { center: 0, halfWidth: 0.2, tone: 'cloud', alpha: 1 },
      { center: 0.3, halfWidth: 0.15, tone: 'cloud', alpha: 1 },
    ]);
    expect(edges[0]![0]).toBeCloseTo(-0.2, 12);
    expect(edges[0]![1]).toBeCloseTo(0.175, 12);
    expect(edges[1]![0]).toBe(edges[0]![1]);
    expect(edges[1]![1]).toBeCloseTo(0.45, 12);
  });

  it('draws the cloud tops on the world facets, the same outline as the night and the atmosphere', () => {
    const R = 4_200_000;
    const k = 300 / R;
    const frame: PlanetFrame = { cx: 400, cy: 300, k, flip: true, rotationRad: 0.37, radiusM: R, n: 512 };
    const { graphics, calls } = makeRecorder();
    drawGasGiant(graphics, graphics, frame, { groundColor: 0xd9c58f, soilColor: 0x8a7448, planetId: 'titanus', gasGiant: true }, k, null);
    const top = calls[0]!.points;
    expect(top.length).toBe(2 * 512);
    for (let i = 0; i < 512; i += 1) {
      const a = (i * 2 * Math.PI) / 512 + 0.37;
      expect(top[2 * i]!).toBeCloseTo(400 + 300 * Math.cos(a), 6);
      expect(top[2 * i + 1]!).toBeCloseTo(300 - 300 * Math.sin(a), 6);
    }
  });
});

describe('cloud decks (2026-12-13)', () => {
  it('gives Vesper a thick banded deck, and no other rocky world', () => {
    expect(hasCloudDeck('vesper')).toBe(true);
    expect(hasCloudDeck('cradle')).toBe(false);
    expect(cloudDeckShapes('cradle', 0)).toBeNull();
    const deck = cloudDeckShapes('vesper', 0)!;
    expect(deck.shapes.length).toBeGreaterThan(9 + 100);
    expect(isGasGiantLook({ planetId: 'vesper' })).toBe(false);
    // The ripples drift as the world turns; the strips stay put.
    const later = cloudDeckShapes('vesper', 0.2)!;
    expect(later.shapes.slice(0, 10)).toEqual(deck.shapes.slice(0, 10));
    expect(later.shapes.slice(10)).not.toEqual(deck.shapes.slice(10));
  });

  it('paints the deck over Vesper face but not over a world without one', () => {
    const R = 600_000;
    const k = 300 / R;
    const frame: PlanetFrame = { cx: 400, cy: 300, k, flip: true, rotationRad: 0, radiusM: R, n: 1024 };
    const vesper = makeRecorder();
    drawPlanet(vesper.graphics as unknown as Graphics, frame, { groundColor: 0xc9a64b, soilColor: 0x7a5c2b, surface: 'sand', planetId: 'vesper' }, k, null);
    const plain = makeRecorder();
    drawPlanet(plain.graphics as unknown as Graphics, frame, { groundColor: 0xc9a64b, soilColor: 0x7a5c2b, surface: 'sand', planetId: 'notvesper' }, k, null);
    expect(vesper.calls.length).toBeGreaterThan(plain.calls.length + 100);
    expect(vesper.calls.some((c) => typeof c.style === 'object' && c.style.color === 0xf2deb0 && c.style.alpha === 0.5)).toBe(true);
  });
});
