import { describe, expect, it } from 'vitest';
import { closingText, formatDecimalOfC, formatGamma, legsText, relativisticSpeedText } from './flightHud';
import type { RelativityReadouts } from '../../sim/world/interstellarReadouts';

describe('the HUD legs line', () => {
  it('says where the legs are, and warns with the key when they are stowed close above the ground', () => {
    expect(legsText({ legs: 'out', legsWarning: false })).toEqual({ text: 'Out', warning: false });
    expect(legsText({ legs: 'moving', legsWarning: false })).toEqual({ text: 'Moving', warning: false });
    expect(legsText({ legs: 'stowed', legsWarning: false })).toEqual({ text: 'Stowed', warning: false });
    expect(legsText({ legs: 'stowed', legsWarning: true }, 'H')).toEqual({ text: 'Stowed! Press H', warning: true });
  });
});

describe('the HUD target strip', () => {
  it('says whether the target is closing or parting, and how fast', () => {
    expect(closingText(1.234)).toBe('Closing 1.2 m/s');
    expect(closingText(-0.4)).toBe('Parting 0.4 m/s');
    expect(closingText(0.01)).toBe('Steady');
  });
});

describe('the speed above the navball near light speed (2026-12-17)', () => {
  const c = 299_792_458;
  it('stays in m/s below 1% of c', () => {
    expect(relativisticSpeedText(0.0099 * c, null)).toBeNull();
    expect(relativisticSpeedText(2_400, null)).toBeNull();
  });

  it('from 1% of c reads as a decimal of c with γ', () => {
    expect(relativisticSpeedText(0.01 * c, null)).toEqual({ speed: '0.010c', dilation: '1.000' });
    expect(relativisticSpeedText(0.6 * c, null)).toEqual({ speed: '0.600c', dilation: '1.250' });
  });

  it('above the threshold uses the share of c and γ the sim works with', () => {
    const relativity = { gamma: 7.0888, fractionOfC: 0.99, homeDaysPerShipDay: 7.0888 } as RelativityReadouts;
    expect(relativisticSpeedText(123, relativity)).toEqual({ speed: '0.990c', dilation: '7.089' });
  });

  it('never rounds up to c, and shows the nines', () => {
    expect(formatDecimalOfC(0.137)).toBe('0.137c');
    expect(formatDecimalOfC(0.9999)).toBe('0.99990c');
    expect(formatDecimalOfC(0.99999949)).toBe('0.99999949c');
    expect(formatDecimalOfC(0.99999999999)).toBe('0.999999999c');
    expect(formatGamma(22.366)).toBe('22.37');
    expect(formatGamma(70_888.4)).toBe('70,888');
  });
});
