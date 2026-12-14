import { describe, expect, it } from 'vitest';
import { RADIATOR_FULL_K, RADIATOR_IDLE_K, RadiatorTemperatures, radiatorSettledK, stepRadiatorK } from './radiatorTemperature';

const run = (startK: number, load: number, seconds: number, dtS = 1 / 60): number => {
  let t = startK;
  for (let s = 0; s < seconds; s += dtS) t = stepRadiatorK(t, load, dtS);
  return t;
};

describe('radiator temperature (2026-12-12)', () => {
  it('settles at the idle temperature with no load and the full temperature at full load', () => {
    expect(radiatorSettledK(0)).toBeCloseTo(RADIATOR_IDLE_K, 6);
    expect(radiatorSettledK(1)).toBeCloseTo(RADIATOR_FULL_K, 6);
    expect(radiatorSettledK(2)).toBeCloseTo(RADIATOR_FULL_K, 6);
  });

  it('heats up over a few seconds, not at once', () => {
    expect(run(RADIATOR_IDLE_K, 1, 1)).toBeLessThan(700);
    expect(run(RADIATOR_IDLE_K, 1, 3)).toBeGreaterThan(900);
    expect(run(RADIATOR_IDLE_K, 1, 10)).toBeGreaterThan(1450);
  });

  it('cools gradually, slowing as it cools, and stops glowing after several seconds', () => {
    const after2 = run(RADIATOR_FULL_K, 0, 2);
    const after5 = run(RADIATOR_FULL_K, 0, 5);
    expect(after2).toBeGreaterThan(1000);
    expect(after5).toBeLessThan(after2);
    expect(RADIATOR_FULL_K - after2).toBeGreaterThan(after2 - after5);
    expect(run(RADIATOR_FULL_K, 0, 15)).toBeLessThan(760);
    expect(run(RADIATOR_FULL_K, 0, 600)).toBeGreaterThanOrEqual(RADIATOR_IDLE_K);
  });

  it('gives the same result with long steps as with short ones, and settles over long gaps', () => {
    expect(stepRadiatorK(RADIATOR_IDLE_K, 1, 2)).toBeCloseTo(run(RADIATOR_IDLE_K, 1, 2, 1 / 240), -1);
    expect(stepRadiatorK(RADIATOR_IDLE_K, 0.5, 1e6)).toBeCloseTo(radiatorSettledK(0.5), 6);
  });

  it('keeps each vessel apart, starts a new one settled, and holds still while game time stands still', () => {
    const temps = new RadiatorTemperatures();
    temps.beginFrame();
    expect(temps.sample('a', 1, 10)).toBeCloseTo(RADIATOR_FULL_K, 6);
    expect(temps.sample('b', 0, 10)).toBeCloseTo(RADIATOR_IDLE_K, 6);
    temps.beginFrame();
    const held = temps.sample('a', 0, 10);
    expect(held).toBeCloseTo(RADIATOR_FULL_K, 6);
    temps.beginFrame();
    expect(temps.sample('a', 0, 11)).toBeLessThan(held);
    // 'b' went unseen for a frame, so it starts settled again.
    temps.beginFrame();
    expect(temps.sample('b', 1, 12)).toBeCloseTo(RADIATOR_FULL_K, 6);
  });
});
