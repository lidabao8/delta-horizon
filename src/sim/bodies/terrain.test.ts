import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import type { Body } from './system';
import { PAD_FLAT_M, maxTerrainM, surfaceRadiusM, terrainHeightM } from './terrain';

describe('terrain (Milestone LF)', () => {
  const sim = testSim();
  const cradle = sim.bodies.bodies[sim.bodies.homeId]!;
  const hilly: Body = { ...cradle, terrain: { amplitudeM: 400, wavelengthM: 12_000, seed: 3 } };

  it('is exactly the radius on a body with no terrain', () => {
    const plain = { ...cradle, terrain: null };
    for (const lon of [0, 1, 2.5, -1]) expect(terrainHeightM(plain, lon)).toBe(0);
    expect(surfaceRadiusM(plain, { x: 1e6, y: 2e5 }, 123)).toBe(plain.radiusM);
    expect(maxTerrainM(plain)).toBe(0);
  });

  it('stays between 0 and its amplitude, flat at the launch site, and closes up round the world', () => {
    let highest = 0;
    for (let i = 0; i < 4000; i += 1) {
      const h = terrainHeightM(hilly, (i / 4000) * 2 * Math.PI);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(400);
      highest = Math.max(highest, h);
    }
    expect(highest).toBeGreaterThan(100);
    const pad = hilly.launchSite!.longitudeRad;
    expect(terrainHeightM(hilly, pad)).toBe(0);
    expect(terrainHeightM(hilly, pad + (PAD_FLAT_M * 0.9) / hilly.radiusM)).toBe(0);
    expect(terrainHeightM(hilly, 0.3)).toBeCloseTo(terrainHeightM(hilly, 0.3 + 2 * Math.PI), 6);
  });

  it('has gentle slopes: never steeper than about 15 degrees', () => {
    const stepM = 5;
    let steepest = 0;
    for (let i = 0; i < 20_000; i += 1) {
      const lon = (i * stepM) / hilly.radiusM;
      const rise = terrainHeightM(hilly, lon + stepM / hilly.radiusM) - terrainHeightM(hilly, lon);
      steepest = Math.max(steepest, Math.abs(rise) / stepM);
    }
    expect(Math.atan(steepest)).toBeLessThan((15 * Math.PI) / 180);
  });
});
