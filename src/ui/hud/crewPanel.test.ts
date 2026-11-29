import { describe, expect, it } from 'vitest';
import { crewName, hashString } from './crewPanel';

describe('derived crew (Milestone LF)', () => {
  it('names the same capsule the same way every time, and different capsules usually differently', () => {
    expect(crewName('v1', 'capsule')).toBe(crewName('v1', 'capsule'));
    const names = new Set(Array.from({ length: 40 }, (_, i) => crewName(`v${i}`, 'capsule')));
    expect(names.size).toBeGreaterThan(25);
    expect(hashString('abc')).toBe(hashString('abc'));
  });
});
