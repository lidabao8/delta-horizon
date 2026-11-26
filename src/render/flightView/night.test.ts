import { describe, expect, it } from 'vitest';
import { nightFraction } from './night';

describe('night on the ground (Milestone UX)', () => {
  it('is 0 under the sun, 1 on the far side, and fades with height', () => {
    expect(nightFraction({ x: 1, y: 0 }, { x: 1, y: 0 }, 0, 50_000)).toBe(0);
    expect(nightFraction({ x: -1, y: 0 }, { x: 1, y: 0 }, 0, 50_000)).toBe(1);
    expect(nightFraction({ x: -1, y: 0 }, { x: 1, y: 0 }, 25_000, 50_000)).toBeCloseTo(0.5);
    expect(nightFraction({ x: -1, y: 0 }, null, 0, 50_000)).toBe(0);
  });
});
