import { describe, expect, it } from 'vitest';
import {
  TITANUS_RINGS,
  darkenColor,
  drawPlanetRings,
  mixColor,
  ringArcPolygon,
  ringGridSteps,
  ringShadowHalfAngle,
  type MapGraphics,
} from './gasGiantMap';

function mockGraphics(): {
  g: MapGraphics;
  circles: { x: number; y: number; r: number }[];
  polys: number[][];
  fills: number;
  strokes: number;
} {
  const state = {
    circles: [] as { x: number; y: number; r: number }[],
    polys: [] as number[][],
    fills: 0,
    strokes: 0,
  };
  const g: MapGraphics = {
    circle(x, y, r) {
      state.circles.push({ x, y, r });
      return g;
    },
    poly(points) {
      state.polys.push(points);
      return g;
    },
    fill() {
      state.fills += 1;
      return g;
    },
    stroke() {
      state.strokes += 1;
      return g;
    },
  };
  return {
    g,
    circles: state.circles,
    polys: state.polys,
    get fills() {
      return state.fills;
    },
    get strokes() {
      return state.strokes;
    },
  };
}

describe('gasGiantMap', () => {
  it('blends and darkens RGB colors cleanly', () => {
    expect(mixColor(0x000000, 0xffffff, 0)).toBe(0x000000);
    expect(mixColor(0x000000, 0xffffff, 1)).toBe(0xffffff);
    expect(mixColor(0x204060, 0x4080c0, 0.5)).toBe(0x306090);
    expect(darkenColor(0x804020, 0.5)).toBe(0x402010);
  });

  it('places Titanus rings outside its atmosphere with a Cassini gap', () => {
    const titanusAtmoTopRatio = 1 + 600_000 / 4_200_000;
    expect(TITANUS_RINGS.innerRatio).toBeGreaterThan(titanusAtmoTopRatio);
    expect(TITANUS_RINGS.outerRatio).toBeGreaterThan(TITANUS_RINGS.innerRatio);
    const hasGap = TITANUS_RINGS.bands.some(
      (band, i) => i > 0 && band.innerRatio - TITANUS_RINGS.bands[i - 1]!.outerRatio > 0.05,
    );
    expect(hasGap).toBe(true);
  });

  it('computes cylindrical shadow half-angles that form parallel tangent rays across rings', () => {
    const dIn = ringShadowHalfAngle(1.4);
    const dOut = ringShadowHalfAngle(2.2);
    expect(dIn).toBeGreaterThan(dOut);
    expect(1.4 * Math.sin(dIn)).toBeCloseTo(1, 10);
    expect(2.2 * Math.sin(dOut)).toBeCloseTo(1, 10);
    expect(ringShadowHalfAngle(0.8)).toBe(Math.PI / 2);
  });

  it('draws shadowed rings without NaN coordinates', () => {
    const ringRec = mockGraphics();
    drawPlanetRings(ringRec.g, 100, 120, 60, TITANUS_RINGS, Math.PI / 4);
    // Each ring band draws a lit polygon and a shadowed polygon.
    expect(ringRec.polys.length).toBe(TITANUS_RINGS.bands.length * 2);
    for (const poly of ringRec.polys) {
      expect(poly.every(Number.isFinite)).toBe(true);
    }

    // At tiny system-map sizes, rings collapse to a single crisp stroke.
    const tinyRec = mockGraphics();
    drawPlanetRings(tinyRec.g, 100, 120, 4, TITANUS_RINGS, 0);
    expect(tinyRec.circles.length).toBe(1);
    expect(tinyRec.strokes).toBe(1);
  });

  it('generates ring arc polygons at the exact inner and outer radii', () => {
    const poly = ringArcPolygon(10, 20, 50, 90, 0, Math.PI / 2, 0, Math.PI / 2, 8);
    const vertexCount = poly.length / 2;
    expect(vertexCount).toBe(18);
    for (let i = 0; i < 9; i += 1) {
      expect(Math.hypot(poly[i * 2]! - 10, poly[i * 2 + 1]! - 20)).toBeCloseTo(90, 8);
    }
    for (let i = 9; i < 18; i += 1) {
      expect(Math.hypot(poly[i * 2]! - 10, poly[i * 2 + 1]! - 20)).toBeCloseTo(50, 8);
    }
  });
});

describe('map ring seams (2026-12-13)', () => {
  it('gives neighbouring ring bands the very same corners on the circle they share', () => {
    const rec = mockGraphics();
    drawPlanetRings(rec.g, 100, 120, 200, TITANUS_RINGS, 0.7);
    const onCircle = (poly: number[], r: number) => {
      const pts: string[] = [];
      for (let i = 0; i + 1 < poly.length; i += 2) if (Math.abs(Math.hypot(poly[i]! - 100, poly[i + 1]! - 120) - r) < 1e-6) pts.push(`${poly[i]!.toFixed(6)},${poly[i + 1]!.toFixed(6)}`);
      return pts.sort();
    };
    // Bands 2 and 3 meet at 1.72 R: lit with lit, shadow with shadow.
    const r = 1.72 * 200;
    expect(onCircle(rec.polys[2]!, r)).toEqual(onCircle(rec.polys[4]!, r));
    expect(onCircle(rec.polys[3]!, r)).toEqual(onCircle(rec.polys[5]!, r));
    expect(onCircle(rec.polys[2]!, r).length).toBeGreaterThan(20);
  });

  it('keeps ring corners put as the map zooms (a power of two)', () => {
    expect(ringGridSteps(10)).toBe(64);
    expect(ringGridSteps(800)).toBe(256);
    expect(ringGridSteps(1e6)).toBe(512);
  });
});
