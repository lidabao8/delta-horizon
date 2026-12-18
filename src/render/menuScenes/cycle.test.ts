import { describe, expect, it } from 'vitest';
import { SCENE_FADE_S, SCENE_HOLD_S, cycleAt } from './cycle';

describe('menu scene cycle', () => {
  it('holds the first scene, then fades into the next', () => {
    expect(cycleAt(0, 5)).toMatchObject({ current: 0, next: 1, mix: 0 });
    expect(cycleAt(SCENE_HOLD_S - 0.01, 5).mix).toBe(0);
    const half = cycleAt(SCENE_HOLD_S + SCENE_FADE_S / 2, 5);
    expect(half.current).toBe(0);
    expect(half.mix).toBeCloseTo(0.5, 5);
    expect(cycleAt(SCENE_HOLD_S + SCENE_FADE_S + 0.01, 5)).toMatchObject({ current: 1, next: 2, mix: 0 });
  });

  it('wraps from the last scene back to the first', () => {
    const slot = SCENE_HOLD_S + SCENE_FADE_S;
    expect(cycleAt(4 * slot + SCENE_HOLD_S + 1, 5)).toMatchObject({ current: 4, next: 0 });
    expect(cycleAt(5 * slot + 1, 5).current).toBe(0);
  });

  it('counts a scene\'s own time from when it began to fade in', () => {
    const slot = SCENE_HOLD_S + SCENE_FADE_S;
    expect(cycleAt(slot, 5).sceneS).toBeCloseTo(SCENE_FADE_S, 9);
  });

  it('stays on one scene when there is only one', () => {
    expect(cycleAt(100, 1)).toMatchObject({ current: 0, next: 0, mix: 0 });
  });
});
