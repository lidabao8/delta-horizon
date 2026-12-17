import { describe, expect, it } from 'vitest';
import { OutlineEase } from './outlineEase';

describe('OutlineEase', () => {
  it('follows a turned outline over about 0.1 s, starts fresh on a new shape and catches up after a pause', () => {
    const ease = new OutlineEase();
    const a = [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }];
    const b = [{ x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }];
    expect(ease.sample('v', a, 0)).toEqual(a);
    const step = ease.sample('v', b, 1 / 60)[0]!;
    expect(step.x).toBeGreaterThan(0.1);
    expect(step.x).toBeLessThan(0.25);
    expect(ease.sample('v', b, 0.6)[0]!.x).toBeCloseTo(1, 1);
    expect(ease.sample('v', [{ x: 5, y: 5 }, { x: 6, y: 6 }, { x: 7, y: 5 }, { x: 6, y: 4 }], 0.62)[0]).toEqual({ x: 5, y: 5 });
    expect(ease.sample('v', [{ x: 9, y: 9 }, { x: 6, y: 6 }, { x: 7, y: 5 }, { x: 6, y: 4 }], 2)[0]).toEqual({ x: 9, y: 9 });
  });
});
