import { describe, expect, it } from 'vitest';
import { plumeVisible, stepPlumeEase, type PlumeEase } from './plumeEase';

const run = (start: PlumeEase | undefined, output: number, seconds: number): PlumeEase => {
  let ease = start ?? stepPlumeEase(undefined, output, 0);
  for (let t = 0; t < seconds; t += 1 / 60) ease = stepPlumeEase(ease, output, 1 / 60);
  return ease;
};

describe('plume easing (2026-12-13)', () => {
  it('grows from nothing to full over a fraction of a second, not at once', () => {
    const first = stepPlumeEase(stepPlumeEase(undefined, 1, 0), 1, 1 / 60);
    expect(first.shown).toBeLessThan(0.3);
    expect(run(undefined, 1, 0.35).shown).toBeGreaterThan(0.95);
  });

  it('shrinks toward a lower throttle without letting go of the nozzle', () => {
    const lowered = run(run(undefined, 1, 1), 0.3, 0.05);
    expect(lowered.shown).toBeGreaterThan(0.3);
    expect(lowered.shown).toBeLessThan(1);
    expect(lowered.detach).toBe(0);
  });

  it('after a cut, drifts off the nozzle and is gone within a third of a second', () => {
    const full = run(undefined, 1, 1);
    const mid = run(full, 0, 0.1);
    expect(mid.detach).toBeGreaterThan(0.2);
    expect(plumeVisible(mid)).toBe(true);
    expect(plumeVisible(run(full, 0, 0.35))).toBe(false);
  });

  it('relit during a cut, attaches to the nozzle again', () => {
    const cut = run(run(undefined, 1, 1), 0, 0.1);
    expect(stepPlumeEase(cut, 1, 1 / 60).detach).toBe(0);
  });
});
