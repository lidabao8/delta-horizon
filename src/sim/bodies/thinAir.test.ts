import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { airAt } from './atmosphere';

/** Thin upper air (2026-12-04): above `thinAirFromM` the air holds at its density there, up to the top. */
describe('thin upper air', () => {
  const sim = testSim();
  const cradle = sim.bodies.bodies[sim.bodies.homeId]!;
  const atmosphere = cradle.atmosphere!;
  const fromM = atmosphere.thinAirFromM!;

  it('is unchanged below the thin layer', () => {
    const altitudeM = fromM - 1000;
    const expected = atmosphere.seaLevelDensityKgM3 * Math.exp(-altitudeM / atmosphere.scaleHeightM);
    expect(airAt(cradle, altitudeM).densityKgM3).toBe(expected);
  });

  it('holds steady from the thin layer to halfway up it', () => {
    const at = airAt(cradle, fromM);
    const halfwayM = (fromM + atmosphere.topAltitudeM) / 2;
    expect(airAt(cradle, halfwayM - 1)).toEqual(at);
    expect(at.densityKgM3).toBeGreaterThan(0);
  });

  it('then fades smoothly to vacuum at the top, with no step (2026-12-17)', () => {
    const at = airAt(cradle, fromM).densityKgM3;
    const halfwayM = (fromM + atmosphere.topAltitudeM) / 2;
    let previous = at;
    for (let h = halfwayM; h <= atmosphere.topAltitudeM; h += 10) {
      const density = airAt(cradle, h).densityKgM3;
      expect(density).toBeLessThanOrEqual(previous);
      // Never more than a small share of the thin-layer density lost in 10 m.
      expect(previous - density).toBeLessThan(at * 0.01);
      previous = density;
    }
    expect(airAt(cradle, atmosphere.topAltitudeM - 1).densityKgM3).toBeLessThan(at * 1e-6);
    expect(airAt(cradle, atmosphere.topAltitudeM).densityKgM3).toBe(0);
  });
});
