import { describe, expect, it } from 'vitest';
import { padDigits } from './odometer';

describe('the odometer', () => {
  it('pads whole numbers with zeros and never shows a negative', () => {
    expect(padDigits(8685, 6)).toBe('008685');
    expect(padDigits(12.9, 3)).toBe('012');
    expect(padDigits(-5, 3)).toBe('000');
    expect(padDigits(1234567, 3)).toBe('1234567');
  });
});
