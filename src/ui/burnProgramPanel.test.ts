import { describe, expect, it } from 'vitest';
import { G0_MS2 } from '../sim/constants';
import { SPEED_OF_LIGHT_MS } from '../sim/math/units';
import { relTrip } from '../sim/world/relPlanner';
import { programFromChoice, programName, tripWords } from './burnProgramPanel';

/** Milestone R step R7: the flip and burn window's choices for a planet of another star. */
describe('the burn program window, to another star', () => {
  it('builds a flip and burn with the push and the cruise as a share of light speed', () => {
    expect(programFromChoice('flipBurn', 0.5, false, false, { bodyId: 'gloam', noCoast: false, interstellar: { accelG: 1 } })).toEqual({
      kind: 'flipBurn',
      bodyId: 'gloam',
      accelMS2: G0_MS2,
      cruiseMS: 0.5 * SPEED_OF_LIGHT_MS,
    });
    expect(programFromChoice('flipBurn', 0.5, false, false, { bodyId: 'gloam', noCoast: true, interstellar: { accelG: 2 } })).toEqual({ kind: 'flipBurn', bodyId: 'gloam', accelMS2: 2 * G0_MS2 });
  });

  it('asks again for a cruise of light speed or more, and for a push of nothing', () => {
    expect(typeof programFromChoice('flipBurn', 1, false, false, { bodyId: 'gloam', noCoast: false, interstellar: { accelG: 1 } })).toBe('string');
    expect(typeof programFromChoice('flipBurn', 0.5, false, false, { bodyId: 'gloam', noCoast: false, interstellar: { accelG: 0 } })).toBe('string');
  });

  it('inside one system it is the window of today: the cruise in km/s', () => {
    expect(programFromChoice('flipBurn', 20, false, false, { bodyId: 'rust', noCoast: false })).toEqual({ kind: 'flipBurn', bodyId: 'rust', cruiseMS: 20_000 });
  });

  it('names the program and words the planner’s numbers', () => {
    expect(programName({ kind: 'flipBurn', bodyId: 'gloam', accelMS2: G0_MS2, cruiseMS: 0.3 * SPEED_OF_LIGHT_MS })).toBe('Flip and burn at 1.00 g, cruise 0.300 c');
    const words = tripWords({ ...relTrip(4e15, G0_MS2, null), maxAccelMS2: 0.5 * G0_MS2, exhaustMS: 1e5, propellant: { kind: 'infinite' } }, G0_MS2);
    expect(words).toContain('the engines give only 0.50 g');
    expect(words).toContain('Propellant: none needed');
    expect(words).toContain('Top speed 0.546 c');
  });
});
