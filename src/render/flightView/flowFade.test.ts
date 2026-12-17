import { describe, expect, it } from 'vitest';
import { FLOW_CUTOFF, FLOW_FADE_OUT_S, FlowFadeTracker, type FlowStrengths } from './flowFade';

const ZERO: FlowStrengths = { reentry: 0, vapor: 0, shock: 0, streaks: 0 };

describe('FlowFadeTracker', () => {
  it('fades effects out over about a second after leaving the atmosphere and retains flow direction', () => {
    const tracker = new FlowFadeTracker();
    const flow = { x: 0, y: -1 };

    const initial = tracker.sample('v1', { reentry: 0.9, vapor: 0.6, shock: 0.8, streaks: 0.7 }, 10.0, flow);
    expect(initial.reentry).toBeCloseTo(0.9);
    expect(initial.active).toBe(true);
    expect(initial.flow).toEqual(flow);

    // Halfway through the fade (~0.4 s in vacuum), effects are still visible and decaying smoothly.
    const mid = tracker.sample('v1', ZERO, 10.4, null);
    expect(mid.active).toBe(true);
    expect(mid.reentry).toBeGreaterThan(0.05);
    expect(mid.reentry).toBeLessThan(0.4);
    expect(mid.shock).toBeGreaterThan(0.05);
    expect(mid.flow).toEqual(flow);

    // Around 1 s, effects are nearly gone; shortly after they snap cleanly to 0.
    const oneSec = tracker.sample('v1', ZERO, 10.0 + FLOW_FADE_OUT_S, null);
    expect(oneSec.reentry).toBeLessThan(0.02);

    const done = tracker.sample('v1', ZERO, 11.4, null);
    expect(done.active).toBe(false);
    expect(done.reentry).toBe(0);
    expect(done.vapor).toBe(0);
    expect(done.shock).toBe(0);
    expect(done.streaks).toBe(0);
  });

  it('eases rising targets smoothly instead of jumping in one frame', () => {
    const tracker = new FlowFadeTracker();
    tracker.sample('v1', ZERO, 0, { x: 1, y: 0 });

    const step = tracker.sample('v1', { reentry: 1, vapor: 0, shock: 0.8, streaks: 0 }, 0.05, { x: 1, y: 0 });
    expect(step.reentry).toBeGreaterThan(0.2);
    expect(step.reentry).toBeLessThan(0.6);
    expect(step.shock).toBeGreaterThan(0.15);
    expect(step.shock).toBeLessThan(0.5);
  });

  it('holds steady when paused (dt = 0) and tracks vessels independently', () => {
    const tracker = new FlowFadeTracker();
    tracker.sample('a', { reentry: 0.8, vapor: 0, shock: 0, streaks: 0 }, 5.0, { x: 0, y: 1 });
    tracker.sample('b', { reentry: 0.2, vapor: 0.5, shock: 0, streaks: 0 }, 5.0, { x: 1, y: 0 });

    const paused = tracker.sample('a', ZERO, 5.0, null);
    expect(paused.reentry).toBeCloseTo(0.8);

    const bNext = tracker.sample('b', ZERO, 5.2, null);
    expect(bNext.reentry).toBeLessThan(0.2);
    expect(bNext.vapor).toBeGreaterThan(FLOW_CUTOFF);
  });

  it('supports seed, prune, and clear', () => {
    const tracker = new FlowFadeTracker();
    tracker.seed('a', { reentry: 0.5, vapor: 0, shock: 0, streaks: 0 }, 1.0, { x: 0, y: -1 });
    tracker.seed('b', { reentry: 0.5, vapor: 0, shock: 0, streaks: 0 }, 1.0, { x: 0, y: -1 });

    tracker.prune(new Set(['a']));
    // 'b' was pruned, so sampling it with ZERO starts fresh at 0 instead of decaying from 0.5.
    const b = tracker.sample('b', ZERO, 1.1, null);
    expect(b.reentry).toBe(0);
    expect(b.active).toBe(false);

    // 'a' is still tracked and decays from 0.5.
    const a = tracker.sample('a', ZERO, 1.1, null);
    expect(a.reentry).toBeGreaterThan(0.2);

    tracker.clear();
    const aAfterClear = tracker.sample('a', ZERO, 1.2, null);
    expect(aAfterClear.reentry).toBe(0);
  });
});

describe('flow direction (2026-12-17)', () => {
  it('turns toward a new airflow over about 0.1 s instead of jumping, the shorter way round', () => {
    const tracker = new FlowFadeTracker();
    const target = { reentry: 0.5, vapor: 0, shock: 0, streaks: 0 };
    tracker.sample('v', target, 0, { x: 1, y: 0 });
    const oneFrame = tracker.sample('v', target, 1 / 60, { x: 0, y: 1 }).flow!;
    const angle = Math.atan2(oneFrame.y, oneFrame.x);
    expect(angle).toBeGreaterThan(0.05);
    expect(angle).toBeLessThan(0.4);
    expect(Math.hypot(oneFrame.x, oneFrame.y)).toBeCloseTo(1, 9);
    const later = tracker.sample('v', target, 0.6, { x: 0, y: 1 }).flow!;
    expect(Math.atan2(later.y, later.x)).toBeCloseTo(Math.PI / 2, 2);
    // Across the ±180° seam it goes the short way.
    tracker.seed('w', target, 0, { x: -1, y: 0.01 });
    const seam = tracker.sample('w', target, 1 / 60, { x: -1, y: -0.01 }).flow!;
    expect(seam.x).toBeLessThan(-0.99);
  });
});
