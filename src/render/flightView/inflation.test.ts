import { describe, expect, it } from 'vitest';
import type { Assembly, StackPart } from '../../sim/vessel/assemble';
import {
  INFLATION_DURATION_S,
  InflationTracker,
  inflationScale,
  inflationSize,
  inflationUnfold,
} from './inflation';

function fakeAssembly(parts: Array<{ id: string; inflated: boolean }>): Assembly {
  const allParts = parts.map(
    ({ id, inflated }) =>
      ({
        instanceId: id,
        diameterM: inflated ? 4.0 : 1.25,
        heightM: inflated ? 4.0 : 0.9,
        def: {
          diameterM: 1.25,
          heightM: 0.9,
          tank: { inflatable: true },
        },
      }) as unknown as StackPart,
  );
  return { allParts } as unknown as Assembly;
}

describe('inflationScale', () => {
  it('starts at 0 for non-positive elapsed times', () => {
    expect(inflationScale(-0.5)).toBe(0);
    expect(inflationScale(0)).toBe(0);
  });

  it('settles at 1 once duration elapses', () => {
    expect(inflationScale(INFLATION_DURATION_S)).toBe(1);
    expect(inflationScale(INFLATION_DURATION_S + 2)).toBe(1);
  });

  it('grows from 0 with a slight overshoot before settling to 1', () => {
    let peak = 0;
    for (let i = 1; i < 150; i += 1) {
      const s = inflationScale((i / 150) * INFLATION_DURATION_S);
      expect(s).toBeGreaterThan(0);
      if (s > peak) peak = s;
    }
    expect(peak).toBeGreaterThan(1.02);
    expect(peak).toBeLessThan(1.12);
  });
});

describe('inflationUnfold', () => {
  it('unfolds monotonically from 0 to 1 early in the animation', () => {
    expect(inflationUnfold(0)).toBe(0);
    const mid = inflationUnfold(0.25);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(inflationUnfold(0.6)).toBe(1);
    expect(inflationUnfold(INFLATION_DURATION_S)).toBe(1);
  });
});

describe('inflationSize', () => {
  it('interpolates from packed to inflated dimensions with overshoot and settle', () => {
    const start = inflationSize(0, 1.25, 0.9, 4.0, 4.0);
    expect(start.diameterM).toBeCloseTo(1.25);
    expect(start.heightM).toBeCloseTo(0.9);
    expect(start.unfold).toBe(0);
    expect(start.done).toBe(false);

    const mid = inflationSize(0.5, 1.25, 0.9, 4.0, 4.0);
    expect(mid.diameterM).toBeGreaterThan(1.25);
    expect(mid.diameterM).toBeLessThan(4.0);
    expect(mid.heightM).toBeGreaterThan(0.9);
    expect(mid.heightM).toBeLessThan(4.0);
    expect(mid.done).toBe(false);

    const overshoot = inflationSize(1.1, 1.25, 0.9, 4.0, 4.0);
    expect(overshoot.diameterM).toBeGreaterThan(4.0);
    expect(overshoot.heightM).toBeGreaterThan(4.0);
    expect(overshoot.done).toBe(false);

    const end = inflationSize(INFLATION_DURATION_S, 1.25, 0.9, 4.0, 4.0);
    expect(end.diameterM).toBeCloseTo(4.0);
    expect(end.heightM).toBeCloseTo(4.0);
    expect(end.unfold).toBe(1);
    expect(end.done).toBe(true);
  });
});

describe('InflationTracker', () => {
  it('records when a part is first seen inflated and animates over the duration', () => {
    const tracker = new InflationTracker();
    const packed = fakeAssembly([{ id: 'sphere-1', inflated: false }]);
    const inflated = fakeAssembly([{ id: 'sphere-1', inflated: true }]);

    expect(tracker.sample(packed, 10)).toEqual({ inflations: {}, animating: false });
    expect(tracker.sample(inflated, 10.5)).toEqual({ inflations: { 'sphere-1': 0 }, animating: true });
    expect(tracker.sample(inflated, 11.25)).toEqual({ inflations: { 'sphere-1': 0.75 }, animating: true });
    expect(tracker.sample(inflated, 12.0)).toEqual({ inflations: { 'sphere-1': 1.5 }, animating: false });

    // Returning to packed (e.g. revert to launch) resets tracking for the next inflation.
    expect(tracker.sample(packed, 13.0)).toEqual({ inflations: {}, animating: false });
    expect(tracker.sample(inflated, 14.0)).toEqual({ inflations: { 'sphere-1': 0 }, animating: true });
  });

  it('can seed already-inflated parts as settled', () => {
    const tracker = new InflationTracker();
    const inflated = fakeAssembly([{ id: 'sphere-2', inflated: true }]);
    tracker.seedSettled(inflated, 5.0);
    expect(tracker.sample(inflated, 5.0)).toEqual({ inflations: { 'sphere-2': INFLATION_DURATION_S }, animating: false });
  });
});
