import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../sim/world/events';
import { describeLoss, eventMessage } from './eventMessages';

const bodyName = (id: string): string => (id === 'cradle' ? 'Cradle' : 'Lumen');
const destroyed = (cause: 'vertical speed' | 'horizontal speed' | 'tilt', isDebris = false) =>
  ({
    type: 'destroyed',
    timeS: 10,
    vesselId: 'vessel-1',
    vesselName: isDebris ? 'Hopper debris' : 'Hopper',
    isDebris,
    bodyId: 'cradle',
    longitudeRad: 1.5,
    cause,
    descentSpeedMS: 43.21,
    horizontalSpeedMS: 6.5,
    tiltRad: 0.6,
  }) as const;

describe('describeLoss', () => {
  it('says what went wrong, with the figure that mattered', () => {
    expect(describeLoss(destroyed('vertical speed'), 'Cradle')).toBe('Hopper hit Cradle at 43.2 m/s.');
    expect(describeLoss(destroyed('horizontal speed'), 'Cradle')).toBe(
      'Hopper touched down on Cradle sliding sideways at 6.5 m/s.',
    );
    expect(describeLoss(destroyed('tilt'), 'Cradle')).toBe('Hopper touched down on Cradle tilted 34° from upright.');
  });
});

describe('eventMessage', () => {
  const message = (event: SimEvent, active = true) => eventMessage(event, active, bodyName);

  it('announces the active vessel’s milestones', () => {
    expect(message({ type: 'liftoff', timeS: 0, vesselId: 'v', bodyId: 'cradle' })).toEqual({ text: 'Lift-off', tone: 'info' });
    expect(message({ type: 'stageSeparated', timeS: 0, vesselId: 'v', debrisId: 'd', decouplerId: 'x', debrisIds: ['d'], decouplerIds: ['x'] })?.text).toBe(
      'Stage separated',
    );
    expect(message({ type: 'engineBurnout', timeS: 0, vesselId: 'v', engineId: 'e', engineIds: ['e'] })?.text).toBe('Engine out of propellant');
    expect(message({ type: 'parachuteDeployed', timeS: 0, vesselId: 'v' })).toEqual({ text: 'Parachute deployed', tone: 'good' });
    expect(
      message({ type: 'landed', timeS: 0, vesselId: 'v', bodyId: 'lumen', descentSpeedMS: 2.34, horizontalSpeedMS: 0 }),
    ).toEqual({ text: 'Landed on Lumen at 2.3 m/s', tone: 'good' });
  });

  it('explains a lost parachute with both speeds', () => {
    expect(message({ type: 'parachuteDestroyed', timeS: 0, vesselId: 'v', airspeedMS: 412.3, safeSpeedMS: 350 })).toEqual({
      text: 'Parachute torn off at 412.3 m/s (safe below 350.0 m/s)',
      tone: 'bad',
    });
  });

  it('reports a crash loudly for the active vessel and quietly for debris', () => {
    expect(message(destroyed('vertical speed'))?.tone).toBe('bad');
    expect(message(destroyed('vertical speed', true), false)).toEqual({
      text: 'Hopper debris hit Cradle at 43.2 m/s.',
      tone: 'info',
    });
  });

  it('stays quiet about ignition, removed debris, and what debris does', () => {
    expect(message({ type: 'engineIgnited', timeS: 0, vesselId: 'v', engineId: 'e', engineIds: ['e'] })).toBeNull();
    expect(message({ type: 'debrisRemoved', timeS: 0, vesselId: 'd' }, false)).toBeNull();
    expect(message({ type: 'landed', timeS: 0, vesselId: 'd', bodyId: 'cradle', descentSpeedMS: 1, horizontalSpeedMS: 0 }, false)).toBeNull();
    expect(message({ type: 'liftoff', timeS: 0, vesselId: 'd', bodyId: 'cradle' }, false)).toBeNull();
  });
});
