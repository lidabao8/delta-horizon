import { describe, expect, it } from 'vitest';
import { legsText } from './flightHud';

describe('the HUD legs line', () => {
  it('says where the legs are, and warns with the key when they are stowed close above the ground', () => {
    expect(legsText({ legs: 'out', legsWarning: false })).toEqual({ text: 'Out', warning: false });
    expect(legsText({ legs: 'moving', legsWarning: false })).toEqual({ text: 'Moving', warning: false });
    expect(legsText({ legs: 'stowed', legsWarning: false })).toEqual({ text: 'Stowed', warning: false });
    expect(legsText({ legs: 'stowed', legsWarning: true }, 'H')).toEqual({ text: 'Stowed! Press H', warning: true });
  });
});
