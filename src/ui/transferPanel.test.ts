import { describe, expect, it } from 'vitest';
import { arrivalText, transferRefusalText, windowText } from './transferPanel';

describe('the transfer planner’s words', () => {
  const plan = { kind: 'window', route: 'moon', plannedId: 'lumen', burnAtS: 1750, progradeMS: 865.24, arriveAtS: 21_750, captureMS: 612 } as const;

  it('say when the window is, what it costs and when it arrives', () => {
    expect(windowText(plan, 1000)).toBe('Window in 00:12:30 · 865.2 m/s');
    expect(arrivalText(plan)).toBe('Arrives 05:33:20 after the burn · capture ≈ 612.0 m/s');
  });

  it('say why there is no window, naming the bodies', () => {
    expect(transferRefusalText('eccentric', 'Lumen', 'Cradle')).toBe('Only from a roughly circular orbit: circularize first');
    expect(transferRefusalText('notAroundParent', 'Lumen', 'Cradle')).toBe('Orbit Cradle first');
    expect(transferRefusalText('sameBody', 'Rust', 'Halcyon')).toBe('You are already orbiting Rust');
  });
});
