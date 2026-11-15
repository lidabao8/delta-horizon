import { describe, expect, it } from 'vitest';
import { atmosphereBarPosition } from './atmosphereBar';

describe('the atmosphere bar', () => {
  it('puts the arrow at 0 on the surface, 1 at the top and above it, linearly between', () => {
    expect(atmosphereBarPosition(0, 70_000)).toBe(0);
    expect(atmosphereBarPosition(35_000, 70_000)).toBe(0.5);
    expect(atmosphereBarPosition(70_000, 70_000)).toBe(1);
    expect(atmosphereBarPosition(500_000, 70_000)).toBe(1);
  });

  it('is hidden around a body without air', () => {
    expect(atmosphereBarPosition(1_000, null)).toBeNull();
  });
});
