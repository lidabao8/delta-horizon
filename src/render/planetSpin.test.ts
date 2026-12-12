import { describe, expect, it } from 'vitest';
import { advanceSpin, FACE_SPIN_RAD_S, SPIN_FULL_PX, SPIN_STILL_PX, spinShare } from './planetSpin';

describe('planetSpin', () => {
  it('turns at full speed while small on screen and stops when the world fills the view', () => {
    expect(spinShare(10)).toBe(1);
    expect(spinShare(SPIN_FULL_PX)).toBe(1);
    expect(spinShare((SPIN_FULL_PX + SPIN_STILL_PX) / 2)).toBeCloseTo(0.5, 6);
    expect(spinShare(SPIN_STILL_PX)).toBe(0);
    expect(spinShare(50_000)).toBe(0);
  });

  it('turns the way the world turns, holds its angle when close up, and caps long gaps', () => {
    let s = advanceSpin(undefined, 0, 1, 100);
    expect(s.angleRad).toBe(0);
    // The sim turns the world clockwise (angle falling): the face turns that way too.
    s = advanceSpin(s, 0.1, 0.999, 100);
    expect(s.angleRad).toBeCloseTo(-FACE_SPIN_RAD_S * 0.1, 9);
    const held = advanceSpin(s, 0.2, 0.998, 5000);
    expect(held.angleRad).toBe(s.angleRad);
    // Paused (no sim turn): keeps the last direction. A 10 s gap counts as 0.25 s.
    const after = advanceSpin(held, 10.2, 0.998, 100);
    expect(after.angleRad).toBeCloseTo(held.angleRad - FACE_SPIN_RAD_S * 0.25, 9);
  });
});
