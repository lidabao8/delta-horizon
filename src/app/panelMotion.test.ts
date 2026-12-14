import { describe, expect, it } from 'vitest';
import { PANELS_MOVE_S, PANEL_STEPS, easeInOut, panelFractions } from './panelMotion';

describe('solar array and radiator motion (drawing only)', () => {
  it('rests fully out or fully folded once the move is over', () => {
    expect(panelFractions({ a: { out: true, atS: 0 }, b: { out: false, atS: 0 } }, PANELS_MOVE_S + 1)).toEqual({ a: 1, b: 0 });
    expect(panelFractions(undefined, 1)).toBeUndefined();
  });

  it('changes in small steps, many times a second, so the animation is smooth (2026-12-12)', () => {
    const frames = Array.from({ length: Math.round(PANELS_MOVE_S * 60) + 1 }, (_, k) => panelFractions({ a: { out: true, atS: 0 }}, k / 60)!['a']!);
    const changes = frames.filter((value, k) => k > 0 && value !== frames[k - 1]).length;
    // Nearly every frame of a 60 fps move draws a new position (the eased ends move slowly, so a few repeat).
    expect(changes).toBeGreaterThan(PANELS_MOVE_S * 50);
    for (let k = 1; k < frames.length; k += 1) {
      expect(frames[k]!).toBeGreaterThanOrEqual(frames[k - 1]!);
      expect(frames[k]! - frames[k - 1]!).toBeLessThan(0.05);
    }
    expect(PANEL_STEPS).toBeGreaterThanOrEqual(PANELS_MOVE_S * 60);
  });

  it('eases in and out', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5, 9);
    expect(easeInOut(0.1)).toBeLessThan(0.1);
    expect(easeInOut(0.9)).toBeGreaterThan(0.9);
  });
});
