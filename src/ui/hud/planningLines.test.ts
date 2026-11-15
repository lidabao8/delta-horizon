import { describe, expect, it } from 'vitest';
import { brakingText, descentLinesShown, impactText } from './planningLines';

describe('the HUD’s impact and braking lines', () => {
  const falling = { landed: false, verticalSpeedMS: -50, altitudeM: 5_000 };

  it('show when descending low down, or with the ground minutes away', () => {
    expect(descentLinesShown(falling, { inS: 60, exact: true })).toBe(true);
    // High up but about to hit.
    expect(descentLinesShown({ ...falling, altitudeM: 50_000 }, { inS: 100, exact: true })).toBe(true);
    // High up with the ground far off: hidden.
    expect(descentLinesShown({ ...falling, altitudeM: 50_000 }, { inS: 900, exact: true })).toBe(false);
  });

  it('hide when climbing, landed, or not heading for the ground', () => {
    expect(descentLinesShown({ ...falling, verticalSpeedMS: 3 }, { inS: 60, exact: true })).toBe(false);
    expect(descentLinesShown({ ...falling, landed: true }, { inS: 60, exact: true })).toBe(false);
    expect(descentLinesShown(falling, null)).toBe(false);
  });

  it('say "about" for a time that ignores drag, and warn when it is time to brake', () => {
    expect(impactText({ inS: 83, exact: true })).toBe('00:01:23');
    expect(impactText({ inS: 83, exact: false })).toBe('about 00:01:23');
    expect(brakingText({ inS: 12, altitudeM: 2310, late: false })).toEqual({ text: '00:00:12 · 2.31 km', warning: false });
    expect(brakingText({ inS: 0.4, altitudeM: 900, late: false })).toEqual({ text: 'Now', warning: true });
    expect(brakingText({ inS: 0, altitudeM: 100, late: true })).toEqual({ text: 'Now: too late', warning: true });
    expect(brakingText(null)).toEqual({ text: 'No engine lit', warning: false });
    expect(brakingText({ inS: 0, altitudeM: 100, late: true }, true)).toEqual({ text: 'Slow sideways speed first', warning: false });
  });
});
