import { describe, expect, it } from 'vitest';
import { TOUCHDOWN_PAUSE_S, noTouchdown, touchedDown, waitAfterTouchdown } from './touchdownPause';

const calm = { keyPressed: false, onGround: true, crashed: false };
const tick = 1 / 60;

/** Runs the wait for `seconds` of quiet frames, returning when (if ever) the landing was shown. */
function waitQuietly(seconds: number): number | null {
  let state = touchedDown('landed');
  for (let t = tick; t <= seconds + 1e-9; t += tick) {
    const result = waitAfterTouchdown(state, tick, calm);
    state = result.state;
    if (result.show) return t;
  }
  return null;
}

describe('the touchdown pause', () => {
  it('shows the landed summary after the pause, not before', () => {
    expect(waitQuietly(TOUCHDOWN_PAUSE_S - 0.1)).toBeNull();
    const shownAt = waitQuietly(TOUCHDOWN_PAUSE_S + 0.1)!;
    expect(shownAt).toBeGreaterThanOrEqual(TOUCHDOWN_PAUSE_S - 1e-9);
    expect(shownAt).toBeLessThan(TOUCHDOWN_PAUSE_S + tick + 1e-9);
  });

  it('is cancelled by a key press or a lift-off in that time', () => {
    const halfway = waitAfterTouchdown(touchedDown('landed'), 0.5, calm).state;
    expect(waitAfterTouchdown(halfway, tick, { ...calm, keyPressed: true })).toEqual({ state: noTouchdown(), show: null });
    expect(waitAfterTouchdown(halfway, tick, { ...calm, onGround: false })).toEqual({ state: noTouchdown(), show: null });
  });

  it('gives way to a crash, whose panel is never delayed', () => {
    expect(waitAfterTouchdown(touchedDown('landed'), tick, { ...calm, crashed: true }).show).toBeNull();
  });

  it('does nothing with no landing waiting', () => {
    expect(waitAfterTouchdown(noTouchdown<string>(), 10, calm)).toEqual({ state: noTouchdown(), show: null });
  });
});
