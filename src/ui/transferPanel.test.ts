import { describe, expect, it } from 'vitest';
import { transferRefusalText, transferText } from './transferPanel';

describe('the Lumen helper’s words', () => {
  it('say when the window is and what it costs, or why there is none', () => {
    expect(transferText({ kind: 'window', burnAtS: 1750, progradeMS: 865.24, transferS: 20_000 }, 1000)).toBe('Window in 00:12:30 · 865.2 m/s');
    expect(transferRefusalText('eccentric')).toBe('Only from a roughly circular orbit');
    expect(transferText({ kind: 'refused', reason: 'notAroundParent' }, 0)).toBe('Only from an orbit around Cradle');
  });
});
