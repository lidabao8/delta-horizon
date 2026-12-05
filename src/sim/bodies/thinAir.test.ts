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

  it('holds steady from the thin layer to the top, then is vacuum', () => {
    const at = airAt(cradle, fromM);
    expect(airAt(cradle, atmosphere.topAltitudeM - 1)).toEqual(at);
    expect(at.densityKgM3).toBeGreaterThan(0);
    expect(airAt(cradle, atmosphere.topAltitudeM).densityKgM3).toBe(0);
  });
});
