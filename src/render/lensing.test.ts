import { describe, expect, it } from 'vitest';
import { SHADOW_RADII } from './flightView/compactLook';
import { einsteinRadiusM, lensArea, lensShaderAvailable, lensShaderSource, MIN_RING_OVER_SHADOW, OBSERVER_HEIGHT, screenLens } from './lensing';

describe('the Maw lens', () => {
  it('puts the Einstein radius at √(2 r_s H), H the eye height above the view', () => {
    const rs = 2.95e9;
    const half = 7e10;
    expect(einsteinRadiusM(rs, half)).toBeCloseTo(Math.sqrt(2 * rs * OBSERVER_HEIGHT * half), 0);
    // Zoomed out, the ring grows in metres but shrinks against the view.
    expect(einsteinRadiusM(rs, 4 * half)).toBeCloseTo(2 * einsteinRadiusM(rs, half), 0);
    expect(einsteinRadiusM(rs, 4 * half) / (4 * half)).toBeLessThan(einsteinRadiusM(rs, half) / half);
  });

  it('keeps the ring just outside the shadow when zoomed in close', () => {
    const lens = screenLens(500, 400, 100, 10);
    expect(lens.shadowPx).toBeCloseTo(SHADOW_RADII * 100);
    expect(lens.einsteinPx).toBeCloseTo(MIN_RING_OVER_SHADOW * lens.shadowPx);
    expect(screenLens(500, 400, 10, 400).einsteinPx).toBe(400);
  });

  it('filters the screen grown by the Einstein radius while the lens is in view', () => {
    const area = lensArea({ x: 960, y: 540, einsteinPx: 200, shadowPx: 60 }, 1920, 1080);
    expect(area).toEqual({ x: -200, y: -200, width: 2320, height: 1480 });
  });

  it('caps how far the area grows past the screen', () => {
    const area = lensArea({ x: 960, y: 540, einsteinPx: 5000, shadowPx: 60 }, 1920, 1080);
    expect(area!.x).toBe(-1024);
  });

  it('leaves the filter off when the lens moves no star visibly', () => {
    // Far off screen: θE² / distance is far under half a pixel.
    expect(lensArea({ x: 1e6, y: 540, einsteinPx: 20, shadowPx: 5 }, 1920, 1080)).toBeNull();
    // Too small to see.
    expect(lensArea({ x: 960, y: 540, einsteinPx: 0.5, shadowPx: 0.1 }, 1920, 1080)).toBeNull();
    // Still on when off screen but near enough to bend the stars at the edge.
    expect(lensArea({ x: -150, y: 540, einsteinPx: 300, shadowPx: 50 }, 1920, 1080)).not.toBeNull();
  });

  it('leaves the filter off when the whole screen is inside the shadow', () => {
    expect(lensArea({ x: 960, y: 540, einsteinPx: 6000, shadowPx: 5000 }, 1920, 1080)).toBeNull();
  });

  it('says no shader without a document, so tests and the sim never need WebGL', () => {
    expect(lensShaderAvailable()).toBe(false);
  });

  it('uses the point-lens equation and keeps the shadow dark', () => {
    expect(lensShaderSource.fragment).toContain('1.0 - re * re / r2');
    expect(lensShaderSource.fragment).toContain('if (r <= uLens.w) { finalColor = vec4(0.0); return; }');
  });
});
