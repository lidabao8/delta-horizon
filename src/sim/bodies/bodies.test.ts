import { describe, expect, it } from 'vitest';
import type { BodyDef } from '../data/bodySchema';
import { TWO_PI, angleDelta } from '../math/angles';
import { vangle, vcross, vlen, vneg } from '../math/vec2';
import { elementsFromState } from '../orbit/elements';
import { relativeError } from '../testing/orbits';
import { testCatalog } from '../testing/catalog';
import { airAt, altitudeOf, inAtmosphere } from './atmosphere';
import { bodyRotationAt, longitudeAt, rotatingFrameVelocity, surfaceStateAt } from './rotation';
import { soiRadius } from './soi';
import { bodyRootStateAt, bodyStateAt, buildBodySystem, getBody } from './system';

const system = buildBodySystem(testCatalog().bodyList);
const cradle = getBody(system, 'cradle');
const lumen = getBody(system, 'lumen');

describe('the body figures in the Milestone 1 plan', () => {
  it('Cradle: surface gravity 9.81 m/s², six-hour day, about 186 m/s at the equator', () => {
    expect(cradle.mu / cradle.radiusM ** 2).toBeCloseTo(9.81, 2);
    expect(TWO_PI / Math.abs(cradle.rotationRateRadS)).toBeCloseTo(21_600, 6);
    const site = surfaceStateAt(cradle, cradle.launchSite!.longitudeRad, 0);
    expect(vlen(site.v)).toBeCloseTo(186, 0);
  });

  it('low Cradle orbit at 80 km: about 2,360 m/s with a period of about 1,915 s', () => {
    const radius = cradle.radiusM + 80_000;
    const speed = Math.sqrt(cradle.mu / radius);
    expect(relativeError(speed, 2360)).toBeLessThan(0.005);
    const elements = elementsFromState({ r: { x: radius, y: 0 }, v: { x: 0, y: -speed } }, cradle.mu);
    expect(relativeError(elements.periodS, 1915)).toBeLessThan(0.005);
  });

  it('Lumen: surface gravity 1.6 m/s², period about 122,240 s, sphere of influence about 2,020 km', () => {
    expect(lumen.mu / lumen.radiusM ** 2).toBeCloseTo(1.6, 3);
    expect(relativeError(lumen.orbit!.periodS, 122_240)).toBeLessThan(0.001);
    expect(relativeError(lumen.soiRadiusM, 2_020_000)).toBeLessThan(0.005);
    expect(lumen.soiRadiusM).toBe(soiRadius(11_500_000, lumen.mu, cradle.mu));
  });

  it('Halcyon sits fixed in the Neighborhood (Milestone N) with a 2×10¹² m sphere; Cradle is home, orbits it and has a sphere of about 93,000 km', () => {
    const halcyon = getBody(system, 'halcyon');
    expect(halcyon.soiRadiusM).toBe(2e12);
    expect(halcyon.orbit).toBeNull();
    expect(halcyon.fixedPositionM).toEqual({ x: 0, y: 0 });
    expect(halcyon.parentId).toBe('neighborhood');
    expect(halcyon.childIds).toEqual(['ember', 'vesper', 'cradle', 'rust', 'tempest', 'titanus', 'aster']);
    expect(system.rootId).toBe('neighborhood');
    expect(system.homeId).toBe('cradle');
    expect(cradle.childIds).toEqual(['lumen', 'pip']);
    expect(relativeError(cradle.soiRadiusM, 93_000_000)).toBeLessThan(0.01);
    // Lumen's whole orbit, with its own sphere, sits well inside Cradle's.
    expect(11_500_000 + lumen.soiRadiusM).toBeLessThan(cradle.soiRadiusM / 5);
  });

  it('the Cradle year is about 116 days', () => {
    expect(relativeError(cradle.orbit!.periodS / 86_400, 116)).toBeLessThan(0.01);
  });
});

describe('body motion', () => {
  it('the root body stays at the origin', () => {
    expect(bodyStateAt(getBody(system, 'halcyon'), 12_345)).toEqual({ r: { x: 0, y: 0 }, v: { x: 0, y: 0 } });
  });

  it('Lumen starts on the +x axis and orbits clockwise in a circle', () => {
    const start = bodyStateAt(lumen, 0);
    expect(start.r.x).toBeCloseTo(11_500_000, 3);
    expect(start.r.y).toBeCloseTo(0, 3);
    expect(vcross(start.r, start.v)).toBeLessThan(0);
    expect(vlen(start.v)).toBeCloseTo(Math.sqrt(cradle.mu / 11_500_000), 6);

    // A quarter of a clockwise orbit from +x ends at the bottom.
    const quarter = bodyStateAt(lumen, lumen.orbit!.periodS / 4);
    expect(quarter.r.x / 11_500_000).toBeCloseTo(0, 9);
    expect(quarter.r.y / 11_500_000).toBeCloseTo(-1, 9);

    for (const time of [1000, 50_000, 3e6, 4e9]) {
      expect(relativeError(vlen(bodyStateAt(lumen, time).r), 11_500_000)).toBeLessThan(1e-9);
    }
  });

  it('returns to its start after one period', () => {
    const start = bodyStateAt(lumen, 0);
    const later = bodyStateAt(lumen, lumen.orbit!.periodS);
    expect(Math.hypot(later.r.x - start.r.x, later.r.y - start.r.y)).toBeLessThan(1e-3);
  });

  it('gives the state relative to the root by adding up the parents', () => {
    const around = bodyStateAt(cradle, 777);
    const moon = bodyStateAt(lumen, 777);
    const total = bodyRootStateAt(system, 'lumen', 777);
    expect(total.r).toEqual({ x: around.r.x + moon.r.x, y: around.r.y + moon.r.y });
    expect(total.v).toEqual({ x: around.v.x + moon.v.x, y: around.v.y + moon.v.y });
    expect(bodyRootStateAt(system, 'cradle', 777)).toEqual(around);
    expect(bodyRootStateAt(system, 'halcyon', 777)).toEqual({ r: { x: 0, y: 0 }, v: { x: 0, y: 0 } });
  });

  it('places a body from an eccentric orbit and a mean anomaly', () => {
    const defs: BodyDef[] = [
      testCatalog().bodies['neighborhood']!,
      testCatalog().bodies['halcyon']!,
      testCatalog().bodies['cradle']!,
      {
        ...testCatalog().bodies['lumen']!,
        orbit: {
          semiMajorAxisM: 10_000_000,
          eccentricity: 0.2,
          argPeriapsisRad: Math.PI / 2,
          meanAnomalyAtEpochRad: Math.PI,
          direction: 'ccw',
        },
      },
    ];
    const body = getBody(buildBodySystem(defs), 'lumen');
    const start = bodyStateAt(body, 0);
    // Mean anomaly π is apoapsis, opposite the periapsis direction (+y).
    expect(start.r.x / 12_000_000).toBeCloseTo(0, 9);
    expect(start.r.y / 12_000_000).toBeCloseTo(-1, 9);
    expect(vcross(start.r, start.v)).toBeGreaterThan(0);
    // Half a period later it is at periapsis.
    const half = bodyStateAt(body, body.orbit!.periodS / 2);
    expect(half.r.y / 8_000_000).toBeCloseTo(1, 9);
  });

  it('throws a clear error for an unknown body or a child listed before its parent', () => {
    expect(() => getBody(system, 'zephyr')).toThrow('Unknown body "zephyr"');
    const defs = [...testCatalog().bodyList].reverse();
    expect(() => buildBodySystem(defs)).toThrow(/listed before its parent/);
  });
});

describe('body rotation', () => {
  it('Cradle spins clockwise, so the launch site at the top moves right (east)', () => {
    expect(cradle.rotationRateRadS).toBeLessThan(0);
    const site = surfaceStateAt(cradle, cradle.launchSite!.longitudeRad, 0);
    expect(site.r.x / cradle.radiusM).toBeCloseTo(0, 12);
    expect(site.r.y / cradle.radiusM).toBeCloseTo(1, 12);
    expect(site.v.x).toBeGreaterThan(185);
    expect(site.v.y).toBeCloseTo(0, 6);
  });

  it('a surface point keeps its longitude and comes back after one day', () => {
    const longitude = cradle.launchSite!.longitudeRad;
    for (const time of [0, 1234, 10_800, 99_999]) {
      const point = surfaceStateAt(cradle, longitude, time);
      expect(longitudeAt(cradle, point.r, time)).toBeCloseTo(longitude, 9);
      expect(altitudeOf(cradle, point.r)).toBeCloseTo(0, 6);
    }
    expect(bodyRotationAt(cradle, 21_600)).toBeCloseTo(0, 9);
    expect(bodyRotationAt(cradle, 5400)).toBeCloseTo(-Math.PI / 2, 9);
  });

  it('puts a surface point at an altitude when asked', () => {
    const point = surfaceStateAt(cradle, 0.3, 500, 2500);
    expect(altitudeOf(cradle, point.r)).toBeCloseTo(2500, 6);
  });

  it('the rotating frame moves at ω × r', () => {
    const velocity = rotatingFrameVelocity(cradle, { x: 700_000, y: 0 });
    expect(velocity.x).toBeCloseTo(0, 9);
    expect(velocity.y).toBeCloseTo(cradle.rotationRateRadS * 700_000, 9);
  });

  it('Lumen is tidally locked: the same longitude always faces Cradle', () => {
    expect(TWO_PI / Math.abs(lumen.rotationRateRadS)).toBeCloseTo(lumen.orbit!.periodS, 6);
    expect(Math.sign(lumen.rotationRateRadS)).toBe(-1);
    for (const time of [0, 10_000, 61_120, 100_000, 5_000_000]) {
      const towardCradle = vneg(bodyStateAt(lumen, time).r);
      expect(longitudeAt(lumen, towardCradle, time)).toBeCloseTo(0, 7);
      // Compared as a turn between the two, since ±π are the same direction.
      expect(angleDelta(bodyRotationAt(lumen, time), vangle(towardCradle))).toBeCloseTo(0, 7);
    }
  });
});

describe('atmosphere', () => {
  it('has sea-level values at the surface and falls by e per scale height', () => {
    expect(airAt(cradle, 0)).toEqual({ densityKgM3: 1.225, pressurePa: 101_325 });
    const oneScaleHeight = airAt(cradle, 5600);
    expect(oneScaleHeight.densityKgM3).toBeCloseTo(1.225 / Math.E, 12);
    expect(oneScaleHeight.pressurePa).toBeCloseTo(101_325 / Math.E, 8);
  });

  it('ends abruptly at the top', () => {
    expect(airAt(cradle, 69_999).densityKgM3).toBeGreaterThan(0);
    expect(airAt(cradle, 70_000)).toEqual({ densityKgM3: 0, pressurePa: 0 });
    expect(airAt(cradle, 500_000)).toEqual({ densityKgM3: 0, pressurePa: 0 });
    expect(inAtmosphere(cradle, 69_999)).toBe(true);
    expect(inAtmosphere(cradle, 70_000)).toBe(false);
  });

  it('does not exceed sea-level values below the surface', () => {
    expect(airAt(cradle, -50)).toEqual(airAt(cradle, 0));
  });

  it('is a vacuum everywhere around Lumen', () => {
    expect(airAt(lumen, 0)).toEqual({ densityKgM3: 0, pressurePa: 0 });
    expect(inAtmosphere(lumen, 0)).toBe(false);
  });
});
