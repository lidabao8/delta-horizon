import { describe, expect, it } from 'vitest';
import { alignmentBand, easeZoom, MAX_ZOOM, MIN_ZOOM, VerticalAlignment, mapFadeIn, northUpBlend, viewRadiusM, worldToScreen, zoomByWheel, type Camera } from './camera';

const camera = (overrides: Partial<Camera> = {}): Camera => ({
  focus: { x: 0, y: 640_000 },
  zoom: 10,
  rotationRad: 0,
  screenWidth: 800,
  screenHeight: 600,
  ...overrides,
});

describe('worldToScreen', () => {
  it('puts the focus at the centre of the screen', () => {
    expect(worldToScreen(camera(), { x: 0, y: 640_000 })).toEqual({ x: 400, y: 300 });
  });

  it('flips y: higher in the world is higher on screen', () => {
    const above = worldToScreen(camera(), { x: 0, y: 640_010 });
    expect(above.x).toBeCloseTo(400, 9);
    expect(above.y).toBeCloseTo(200, 9);
    const right = worldToScreen(camera(), { x: 5, y: 640_000 });
    expect(right.x).toBeCloseTo(450, 9);
    expect(right.y).toBeCloseTo(300, 9);
  });

  it('turns the view so the chosen world direction points up', () => {
    // Rotated a quarter turn: world −x is now up.
    const turned = camera({ focus: { x: 0, y: 0 }, rotationRad: Math.PI / 2 });
    const point = worldToScreen(turned, { x: -10, y: 0 });
    expect(point.x).toBeCloseTo(400, 9);
    expect(point.y).toBeCloseTo(200, 9);
  });

  it('keeps sub-metre precision far from the origin', () => {
    const far = camera({ focus: { x: 11_500_000.25, y: -3_000_000.5 }, zoom: 20 });
    const point = worldToScreen(far, { x: 11_500_001.25, y: -3_000_000.5 });
    expect(point.x).toBeCloseTo(420, 6);
  });
});

describe('view radius and zoom', () => {
  it('measures to the corner of the screen in metres', () => {
    expect(viewRadiusM(camera())).toBeCloseTo(50, 9);
  });

  it('zooms in for a negative wheel delta, out for a positive one, within limits', () => {
    expect(zoomByWheel(10, -100)).toBeGreaterThan(10);
    expect(zoomByWheel(10, 100)).toBeLessThan(10);
    expect(zoomByWheel(10, -1e6)).toBe(MAX_ZOOM);
    expect(zoomByWheel(10, 1e6)).toBe(MIN_ZOOM);
  });
});

describe('VerticalAlignment', () => {
  it('follows local vertical fully near the ground', () => {
    const alignment = new VerticalAlignment();
    expect(alignment.update(Math.PI / 2, 100, 30_000, 60_000)).toBeCloseTo(0, 12);
    expect(alignment.update(Math.PI / 2 - 0.2, 100, 30_000, 60_000)).toBeCloseTo(-0.2, 12);
  });

  it('blends out between the two altitudes and is off above them', () => {
    const alignment = new VerticalAlignment();
    alignment.update(Math.PI / 2 - 0.4, 0, 30_000, 60_000);
    expect(alignment.update(Math.PI / 2 - 0.4, 45_000, 30_000, 60_000)).toBeCloseTo(-0.2, 12);
    expect(alignment.update(Math.PI / 2 - 0.4, 60_000, 30_000, 60_000)).toBeCloseTo(0, 12);
    expect(alignment.update(Math.PI / 2 - 0.4, 500_000, 30_000, 60_000)).toBeCloseTo(0, 12);
  });

  it('does not jump when local vertical crosses ±π', () => {
    const alignment = new VerticalAlignment();
    let last = alignment.update(Math.PI - 0.05, 0, 30_000, 60_000);
    for (const vertical of [Math.PI - 0.01, -Math.PI + 0.03, -Math.PI + 0.08]) {
      const next = alignment.update(vertical, 0, 30_000, 60_000);
      expect(Math.abs(next - last)).toBeLessThan(0.06);
      last = next;
    }
  });

  it('forgets whole revolutions made while unaligned', () => {
    const alignment = new VerticalAlignment();
    alignment.update(Math.PI / 2, 100_000, 30_000, 60_000);
    // Three and a bit orbits, high up.
    let vertical = Math.PI / 2;
    for (let i = 0; i < 400; i += 1) {
      vertical += 0.05;
      alignment.update(vertical, 100_000, 30_000, 60_000);
    }
    const rotation = alignment.update(vertical, 0, 30_000, 60_000);
    expect(Math.abs(rotation)).toBeLessThanOrEqual(Math.PI);
  });
});

describe('northUpBlend', () => {
  it('stays ground-up at and above 40× MIN_ZOOM', () => {
    expect(northUpBlend(MAX_ZOOM)).toBe(0);
    expect(northUpBlend(MIN_ZOOM * 40)).toBe(0);
  });

  it('finishes turning north-up by 21× MIN_ZOOM and stays north-up farther out', () => {
    expect(northUpBlend(MIN_ZOOM * 21)).toBe(1);
    expect(northUpBlend(MIN_ZOOM * 7)).toBe(1);
    expect(northUpBlend(MIN_ZOOM)).toBe(1);
  });

  it('blends smoothly across the shorter zoom range', () => {
    const mid = MIN_ZOOM * Math.sqrt(40 * 21);
    expect(northUpBlend(mid)).toBeCloseTo(0.5, 12);
    expect(northUpBlend(MIN_ZOOM * 35)).toBeGreaterThan(0);
    expect(northUpBlend(MIN_ZOOM * 35)).toBeLessThan(0.5);
    expect(northUpBlend(MIN_ZOOM * 25)).toBeGreaterThan(0.5);
    expect(northUpBlend(MIN_ZOOM * 25)).toBeLessThan(1);
  });

  it('finishes before the map starts fading in', () => {
    expect(mapFadeIn(MIN_ZOOM * 21)).toBe(0);
    expect(northUpBlend(MIN_ZOOM * 6)).toBe(1);
  });
});

describe('easeZoom (2026-12-12)', () => {
  it('glides toward the target in log space without passing it', () => {
    let zoom = 1;
    const seen: number[] = [];
    for (let i = 0; i < 10; i++) {
      zoom = easeZoom(zoom, 8, 1 / 60);
      seen.push(zoom);
    }
    expect(seen[0]).toBeGreaterThan(1);
    expect(seen.every((z, i) => z <= 8 && (i === 0 || z >= seen[i - 1]!))).toBe(true);
    // About 90% of the way (in log terms) in a quarter of a second.
    for (let i = 0; i < 5; i++) zoom = easeZoom(zoom, 8, 1 / 60);
    expect(Math.log(zoom) / Math.log(8)).toBeGreaterThan(0.85);
  });

  it('lands on the target when close, after a long gap, and stays put with no time', () => {
    expect(easeZoom(7.9999, 8, 1 / 60)).toBe(8);
    expect(easeZoom(1, 8, 2)).toBe(8);
    expect(easeZoom(1, 8, 0)).toBe(1);
  });
});

describe('alignmentBand (2026-12-13)', () => {
  it('levels the view as the vessel enters a world\'s air', () => {
    expect(alignmentBand(70_000, 30_000, 60_000)).toEqual({ fullBelowM: 49_000, noneAboveM: 70_000 });
  });
  it('keeps the fixed band on an airless world', () => {
    expect(alignmentBand(undefined, 30_000, 60_000)).toEqual({ fullBelowM: 30_000, noneAboveM: 60_000 });
  });
});
