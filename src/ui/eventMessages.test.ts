import { describe, expect, it } from 'vitest';
import type { WarpRefusedReason, WarpStoppedReason } from '../sim/world/events';
import { warpStoppedCue } from '../audio/eventSounds';
import { warpRefusedText, warpStoppedText } from './eventMessages';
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

describe('messages for boosters (Milestone 3b)', () => {
  const boosterParts = new Set(['rd-l', 'rd-r', 'be-l', 'be-r']);
  const onBooster = (_vessels: readonly string[], id: string) => boosterParts.has(id);
  const message = (event: SimEvent) => eventMessage(event, true, bodyName, () => true, onBooster);
  const separation = (decouplerIds: string[]): SimEvent => ({
    type: 'stageSeparated',
    timeS: 0,
    vesselId: 'v',
    debrisId: 'd1',
    decouplerId: decouplerIds[0]!,
    debrisIds: decouplerIds.map((_, i) => `d${i + 1}`),
    decouplerIds,
  });
  const burnout = (engineIds: string[]): SimEvent => ({ type: 'engineBurnout', timeS: 0, vesselId: 'v', engineId: engineIds[0]!, engineIds });

  it('says boosters separated, once, for a pair dropped by one press', () => {
    expect(message(separation(['rd-l', 'rd-r']))?.text).toBe('Boosters separated');
    expect(message(separation(['rd-l']))?.text).toBe('Booster separated');
    expect(message(separation(['dec']))?.text).toBe('Stage separated');
    expect(message(separation(['dec', 'rd-l', 'rd-r']))?.text).toBe('Stage and boosters separated');
  });

  it('says which engines ran dry: boosters while the core burns on, or engines', () => {
    expect(message(burnout(['be-l', 'be-r']))?.text).toBe('Boosters out of propellant');
    expect(message(burnout(['be-l']))?.text).toBe('Booster out of propellant');
    expect(message(burnout(['engine']))?.text).toBe('Engine out of propellant');
    expect(message(burnout(['engine', 'be-l', 'be-r']))?.text).toBe('3 engines out of propellant');
  });

  it('keeps the stack wording when nothing is a booster', () => {
    expect(eventMessage(separation(['rd-l', 'rd-r']), true, bodyName)?.text).toBe('2 stages separated');
    expect(eventMessage(burnout(['e']), true, bodyName)?.text).toBe('Engine out of propellant');
  });

  it('stays quiet about the boosters of vessels not being flown', () => {
    expect(eventMessage(separation(['rd-l', 'rd-r']), false, bodyName, () => true, onBooster)).toBeNull();
  });
});

describe('warp messages and sounds, one per reason (Milestone 4 step B3)', () => {
  // Records keyed by every reason: a reason added to the sim without wording here fails to compile.
  const REFUSED: Record<WarpRefusedReason, true> = {
    thrusting: true, atmosphere: true, noNode: true, nodeBeyondSphere: true, noApoapsis: true, noPeriapsis: true, noSoiChange: true, notAhead: true, burnNow: true, landed: true, ground: true, parachute: true, lostFirst: true, flying: true,
  };
  const STOPPED: Record<WarpStoppedReason, true> = { atmosphere: true, impact: true, maneuver: true, target: true, soiChanged: true, engines: true, ground: true, parachute: true, heat: true, program: true, flip: true, starSystem: true, trapPower: true, dust: true, partLost: true };

  it('gives every refusal its own words, keeping the old ones', () => {
    const texts = (Object.keys(REFUSED) as WarpRefusedReason[]).map((reason) => warpRefusedText(reason));
    expect(new Set(texts).size).toBe(texts.length);
    expect(warpRefusedText('thrusting')).toBe('Faster timewarp is not possible while the engine is running or RCS is firing');
    expect(warpRefusedText('atmosphere')).toBe('Faster timewarp is not possible inside an atmosphere');
  });

  it('says what stopped warp, and where a "warp to" arrived', () => {
    expect(warpStoppedText('atmosphere')).toBe('Timewarp stopped: entering the atmosphere');
    expect(warpStoppedText('impact')).toBe('Timewarp stopped: the ground is close');
    expect(warpStoppedText('maneuver')).toBe('Timewarp stopped: time to burn');
    expect(warpStoppedText('target', 'apoapsis')).toBe('Timewarp stopped: at apoapsis');
    expect(warpStoppedText('target', 'soi')).toBe('Timewarp stopped: at the new sphere of influence');
    expect(warpStoppedText('target', 'node')).toBe('Timewarp stopped: time to burn');
    expect(warpStoppedText('soiChanged', 'periapsis')).toBe('Timewarp stopped: a new sphere of influence before periapsis');
    expect(warpStoppedText('engines', undefined, 4)).toBe('Timewarp slowed to 4×: engines run only up to 4×');
    expect(warpStoppedText('ground', undefined, 4)).toBe('Timewarp slowed to 4×: the ground is close');
    expect(warpStoppedText('parachute', undefined, 4)).toBe('Timewarp slowed to 4×: the parachute is open');
  });

  it('warns for the air, the ground and failing trap power (Milestone A), chimes for an arrival', () => {
    for (const reason of Object.keys(STOPPED) as WarpStoppedReason[]) {
      const sound = warpStoppedCue(reason).id;
      expect(sound).toBe(reason === 'atmosphere' || reason === 'impact' || reason === 'ground' || reason === 'heat' || reason === 'trapPower' || reason === 'dust' || reason === 'partLost' ? 'warning' : 'chime');
    }
  });
});

describe('changes of sphere between the stars (Milestone N)', () => {
  const names = (id: string): string => ({ halcyon: 'Halcyon', cinder: 'Cinder', neighborhood: 'the Neighborhood' })[id] ?? id;
  const isSpace = (id: string): boolean => id === 'neighborhood';
  const change = (fromBodyId: string, toBodyId: string): SimEvent => ({ type: 'soiChanged', timeS: 1, vesselId: 'v', fromBodyId, toBodyId });
  it('reads as leaving and entering a star system', () => {
    expect(eventMessage(change('halcyon', 'neighborhood'), true, names, () => false, () => false, isSpace)?.text).toBe("Left Halcyon's system");
    expect(eventMessage(change('neighborhood', 'cinder'), true, names, () => true, () => false, isSpace)?.text).toBe("Entered Cinder's system");
  });
});
