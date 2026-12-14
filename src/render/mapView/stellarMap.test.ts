import { describe, expect, it } from 'vitest';
import { LIGHT_YEAR_M } from '../../sim/math/units';
import { GALACTIC_BELOW_ZOOM, MIN_MAP_ZOOM, SYSTEM_FLOOR_ZOOM, mapScaleAt, scaleLabel } from './mapScale';
import { galacticDisk, neighborhoodBackdrop, GALACTIC_CENTRE_M, GALACTIC_RADIUS_M } from './starfield';
import { lightYears } from './stellarLayer';

describe('the stellar map (Milestone N)', () => {
  it('has three scales by zoom', () => {
    expect(mapScaleAt(SYSTEM_FLOOR_ZOOM)).toBe('system');
    expect(mapScaleAt(1e-3)).toBe('system');
    expect(mapScaleAt(SYSTEM_FLOOR_ZOOM / 2)).toBe('neighborhood');
    expect(mapScaleAt(GALACTIC_BELOW_ZOOM)).toBe('neighborhood');
    expect(mapScaleAt(MIN_MAP_ZOOM)).toBe('galactic');
    expect(scaleLabel('system', 'Cinder')).toBe('Cinder system');
    expect(scaleLabel('system', null)).toBe('Interstellar space');
    expect(scaleLabel('neighborhood', 'Halcyon')).toBe('Neighborhood');
    expect(scaleLabel('galactic', null)).toBe('Galactic disk');
  });

  it('fits the whole disk on the screen at the zoom floor', () => {
    const farthestM = Math.hypot(GALACTIC_CENTRE_M.x, GALACTIC_CENTRE_M.y) + GALACTIC_RADIUS_M;
    expect(farthestM * MIN_MAP_ZOOM).toBeLessThan(1_000);
  });

  it('makes the same backdrop every time, clear of the real stars', () => {
    const cinder = { x: 3.2e15, y: 2.4e15 };
    const a = neighborhoodBackdrop([cinder]);
    expect(a).toEqual(neighborhoodBackdrop([cinder]));
    expect(a.length).toBe(320);
    for (const star of a) {
      expect(Math.hypot(star.position.x, star.position.y)).toBeGreaterThanOrEqual(LIGHT_YEAR_M);
      expect(Math.hypot(star.position.x - cinder.x, star.position.y - cinder.y)).toBeGreaterThanOrEqual(LIGHT_YEAR_M);
    }
    expect(galacticDisk()).toEqual(galacticDisk());
  });

  it('writes star distances in light-years', () => {
    expect(lightYears(4e15)).toBe('0.42 ly');
    expect(lightYears(LIGHT_YEAR_M * 12.34)).toBe('12.3 ly');
  });
});

import { farStarLook, starLightTint } from '../flightView/farStars';

describe('the other stars in the flight view (Milestone N)', () => {
  it('leaves Halcyon\'s light exactly white and warms a cooler star\'s', () => {
    expect(starLightTint(5_800)).toEqual([1, 1, 1]);
    const [r, g, b] = starLightTint(3_000);
    expect(r).toBe(1);
    expect(g).toBeLessThan(0.85);
    expect(b).toBeLessThan(g);
  });

  it('shows Halcyon from Gloam far brighter than Cinder from Cradle', () => {
    const halcyonFromGloam = farStarLook(1, 4e15);
    const cinderFromCradle = farStarLook(0.0017, 4e15);
    expect(halcyonFromGloam.radiusPx).toBeGreaterThan(cinderFromCradle.radiusPx);
    expect(halcyonFromGloam.alpha).toBeGreaterThan(cinderFromCradle.alpha);
  });
});
