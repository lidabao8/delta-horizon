import { describe, expect, it } from 'vitest';
import {
  TITANUS_RINGS,
  bandPolygon,
  buildGasGiantStyle,
  darkenColor,
  drawGasGiantDisc,
  drawPlanetRings,
  mixColor,
  ringArcPolygon,
  ringShadowHalfAngle,
  type GasGiantPalette,
  type MapGraphics,
} from './gasGiantMap';

const TEMPEST_PALETTE: GasGiantPalette = {
  baseColor: 0xc99a6b,
  beltColor: 0x7a5236,
  zoneColor: 0xf0dcc0,
  hazeColor: 0xd8b48a,
};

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

  it('builds contiguous latitude bands spanning [-1, 1] per gas giant', () => {
    const tempest = buildGasGiantStyle('tempest', TEMPEST_PALETTE);
    const aster = buildGasGiantStyle('aster', TEMPEST_PALETTE);
    expect(tempest.bands.length).toBeGreaterThanOrEqual(6);
    expect(tempest.bands[0]!.v0).toBe(-1);
    expect(tempest.bands[tempest.bands.length - 1]!.v1).toBe(1);
    for (let i = 0; i < tempest.bands.length; i += 1) {
      const band = tempest.bands[i]!;
      expect(band.v1).toBeGreaterThan(band.v0);
      if (i > 0) expect(band.v0).toBeCloseTo(tempest.bands[i - 1]!.v1, 12);
    }
    expect(tempest.tiltRad).not.toBe(aster.tiltRad);
  });

  it('keeps every band polygon vertex strictly inside the planet disc', () => {
    const style = buildGasGiantStyle('tempest', TEMPEST_PALETTE);
    const cx = 320;
    const cy = 240;
    const radiusPx = 90;
    for (const band of style.bands) {
      const pts = bandPolygon(cx, cy, radiusPx, style.tiltRad, band);
      expect(pts.length % 2).toBe(0);
      expect(pts.length).toBeGreaterThanOrEqual(6);
      for (let i = 0; i < pts.length; i += 2) {
        const dist = Math.hypot(pts[i]! - cx, pts[i + 1]! - cy);
        expect(dist).toBeLessThanOrEqual(radiusPx + 1e-6);
      }
    }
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

  it('draws gas giant discs and shadowed rings without NaN coordinates', () => {
    const rec = mockGraphics();
    drawGasGiantDisc(rec.g, 'tempest', 100, 120, 60, TEMPEST_PALETTE);
    expect(rec.circles.length).toBeGreaterThanOrEqual(1);
    expect(rec.polys.length).toBeGreaterThanOrEqual(8);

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
