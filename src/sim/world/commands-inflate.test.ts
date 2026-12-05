import { describe, expect, it } from 'vitest';
import type { Body } from '../bodies/system';
import { checkInflateEnvironment, INFLATABLE_MAX_DYNAMIC_PRESSURE_PA } from './inflate';

const atmosphericBody = {
  radiusM: 600_000,
  atmosphere: {
    topAltitudeM: 70_000,
    scaleHeightM: 5_000,
    seaLevelDensityKgM3: 1.225,
    seaLevelPressurePa: 101_325,
  },
} as unknown as Body;

const airlessBody = {
  radiusM: 200_000,
  atmosphere: null,
} as unknown as Body;

const gasGiant = {
  radiusM: 6_000_000,
  atmosphere: {
    topAltitudeM: 200_000,
    scaleHeightM: 20_000,
    seaLevelDensityKgM3: 0.4,
    seaLevelPressurePa: 50_000,
  },
  gasGiant: { floorDepthM: 80_000 },
} as unknown as Body;

describe('checkInflateEnvironment', () => {
  it('allows inflation in vacuum above an atmosphere', () => {
    expect(checkInflateEnvironment(atmosphericBody, 70_000, 2_200)).toBeNull();
    expect(checkInflateEnvironment(atmosphericBody, 120_000, 7_800)).toBeNull();
  });

  it('allows inflation anywhere around an airless body', () => {
    expect(checkInflateEnvironment(airlessBody, 0, 0)).toBeNull();
    expect(checkInflateEnvironment(airlessBody, 50_000, 1_500)).toBeNull();
  });

  it('refuses inside an atmosphere when stationary or at or below 50 Pa dynamic pressure', () => {
    const onPad = checkInflateEnvironment(atmosphericBody, 0, 0);
    expect(onPad).toEqual({ reason: 'atmosphere', dynamicPressurePa: 0 });

    // At sea level (rho = 1.225 kg/m^3), q = 50 Pa at v = sqrt(100 / 1.225).
    // Just under the limit (0.1% slower), so floating-point rounding cannot tip it over.
    const boundarySpeedMS = Math.sqrt((2 * INFLATABLE_MAX_DYNAMIC_PRESSURE_PA) / 1.225) * 0.999;
    const atBoundary = checkInflateEnvironment(atmosphericBody, 0, boundarySpeedMS);
    expect(atBoundary?.reason).toBe('atmosphere');
    expect(atBoundary?.dynamicPressurePa).toBeGreaterThan(49.8);
    expect(atBoundary?.dynamicPressurePa).toBeLessThanOrEqual(INFLATABLE_MAX_DYNAMIC_PRESSURE_PA);
  });

  it('refuses with dynamicPressure when airflow exceeds 50 Pa', () => {
    const fast = checkInflateEnvironment(atmosphericBody, 10_000, 100);
    expect(fast?.reason).toBe('dynamicPressure');
    expect(fast!.dynamicPressurePa).toBeGreaterThan(INFLATABLE_MAX_DYNAMIC_PRESSURE_PA);
  });

  it('refuses inside a gas giant atmosphere and allows above its cloud-top boundary', () => {
    expect(checkInflateEnvironment(gasGiant, -10_000, 0)?.reason).toBe('atmosphere');
    expect(checkInflateEnvironment(gasGiant, 150_000, 1_000)?.reason).toBe('dynamicPressure');
    expect(checkInflateEnvironment(gasGiant, 200_000, 4_000)).toBeNull();
  });
});
