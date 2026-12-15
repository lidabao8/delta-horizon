import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../sim/world/events';
import { cuesForEvents } from './eventSounds';
import { airFraction, busGains, continuousLevels, scoopFraction, windFraction, type FlightSoundInput } from './mix';
import { MOODS, composePhrase, midiToHz, scaleNotes, seededRandom, type MusicMood } from './music';

const SEA_LEVEL = 1.225;
const atmosphereAt = (altitudeM: number): number => SEA_LEVEL * Math.exp(-altitudeM / 5600);

const flight = (overrides: Partial<FlightSoundInput> = {}): FlightSoundInput => ({
  thrusting: true,
  thrustN: 400_000,
  airDensityKgM3: SEA_LEVEL,
  dynamicPressurePa: 0,
  ...overrides,
});

describe('bus gains', () => {
  it('are silent at zero and full at one', () => {
    expect(busGains({ master: 0, effects: 0, music: 0 })).toEqual({ master: 0, effects: 0, music: 0 });
    expect(busGains({ master: 1, effects: 1, music: 1 })).toEqual({ master: 1, effects: 1, music: 1 });
  });

  it('rise steadily with each slider, and each slider moves only its own bus', () => {
    const half = busGains({ master: 1, effects: 0.5, music: 1 });
    expect(half.effects).toBeGreaterThan(0);
    expect(half.effects).toBeLessThan(0.5);
    expect(half.music).toBe(1);
    expect(busGains({ master: 0.8, effects: 1, music: 1 }).master).toBeGreaterThan(busGains({ master: 0.4, effects: 1, music: 1 }).master);
  });
});

describe('engine sound', () => {
  it('is silent when no engine is running, and when nothing is being flown', () => {
    expect(continuousLevels(flight({ thrusting: false, thrustN: 0 })).engineGain).toBe(0);
    expect(continuousLevels(null).engineGain).toBe(0);
    expect(continuousLevels(null).windGain).toBe(0);
  });

  it('gets louder with thrust, but a throttled-down engine can still be heard', () => {
    const low = continuousLevels(flight({ thrustN: 20_000 })).engineGain;
    const full = continuousLevels(flight()).engineGain;
    expect(low).toBeGreaterThan(0.2 * full);
    expect(full).toBeGreaterThan(low);
  });

  it('is muffled in vacuum but never silent', () => {
    const pad = continuousLevels(flight());
    const orbit = continuousLevels(flight({ airDensityKgM3: 0 }));
    expect(orbit.engineCutoffHz).toBeLessThan(pad.engineCutoffHz / 4);
    expect(orbit.engineGain).toBeGreaterThan(0.4 * pad.engineGain);
    expect(orbit.engineGain).toBeLessThan(pad.engineGain);
  });

  it('dulls gradually through the climb, not all at once low down', () => {
    // Still clearly brighter than vacuum at 20 km, as the air thins over the whole climb.
    expect(airFraction(atmosphereAt(10_000))).toBeGreaterThan(0.3);
    expect(airFraction(atmosphereAt(20_000))).toBeGreaterThan(0.1);
    expect(airFraction(atmosphereAt(10_000))).toBeLessThan(airFraction(atmosphereAt(1_000)));
    expect(airFraction(0)).toBe(0);
    expect(airFraction(SEA_LEVEL * 2)).toBe(1);
  });
});

describe('engine sound with several engines (Milestone 3b)', () => {
  it('follows the total thrust: three engines are louder than one', () => {
    const one = continuousLevels(flight({ thrustN: 350_000 })).engineGain;
    const three = continuousLevels(flight({ thrustN: 3 * 350_000 })).engineGain;
    expect(three).toBeGreaterThanOrEqual(one);
  });
});

describe('wind sound', () => {
  it('follows dynamic pressure, rising quickly and then levelling off', () => {
    expect(windFraction(0)).toBe(0);
    expect(windFraction(2_000)).toBeGreaterThan(0.15);
    expect(windFraction(40_000)).toBeLessThan(1);
    expect(windFraction(40_000)).toBeGreaterThan(windFraction(10_000));
    const calm = continuousLevels(flight({ dynamicPressurePa: 500 }));
    const gale = continuousLevels(flight({ dynamicPressurePa: 30_000 }));
    expect(gale.windGain).toBeGreaterThan(calm.windGain);
    expect(gale.windCutoffHz).toBeGreaterThan(calm.windCutoffHz);
  });
});

describe('fusion hum', () => {
  it('is silent when no fusion engine is running, or when nothing is flown', () => {
    expect(continuousLevels(flight()).fusionGain).toBe(0);
    expect(continuousLevels(flight({ thrusting: false, thrustN: 100_000, fusionThrustN: 100_000 })).fusionGain).toBe(0);
    expect(continuousLevels(null).fusionGain).toBe(0);
  });

  it('replaces the chemical roar when only fusion engines are burning', () => {
    const pureFusion = continuousLevels(flight({ thrustN: 120_000, fusionThrustN: 120_000, airDensityKgM3: 0 }));
    expect(pureFusion.engineGain).toBe(0);
    expect(pureFusion.fusionGain).toBeGreaterThan(0);
  });

  it('mixes with chemical engines when both burn together', () => {
    const mixed = continuousLevels(flight({ thrustN: 400_000, fusionThrustN: 100_000 }));
    expect(mixed.engineGain).toBeGreaterThan(0);
    expect(mixed.fusionGain).toBeGreaterThan(0);
  });

  it('rises in loudness and pitch with fusion thrust, and stays clear in vacuum', () => {
    const low = continuousLevels(flight({ thrustN: 20_000, fusionThrustN: 20_000, airDensityKgM3: 0 }));
    const high = continuousLevels(flight({ thrustN: 200_000, fusionThrustN: 200_000, airDensityKgM3: 0 }));
    const inAir = continuousLevels(flight({ thrustN: 200_000, fusionThrustN: 200_000, airDensityKgM3: SEA_LEVEL }));
    expect(low.fusionGain).toBeGreaterThan(0.25 * high.fusionGain);
    expect(high.fusionGain).toBeGreaterThan(low.fusionGain);
    expect(high.fusionFreqHz).toBeGreaterThan(low.fusionFreqHz);
    expect(high.fusionGain).toBe(inAir.fusionGain);
  });
});

describe('scoop rumble', () => {
  it('is silent when not scooping, and grows louder and brighter with intake', () => {
    expect(scoopFraction(0)).toBe(0);
    expect(scoopFraction(-2)).toBe(0);
    expect(scoopFraction(0.5)).toBeGreaterThan(0.2);
    expect(scoopFraction(100)).toBeLessThan(1);
    expect(scoopFraction(20)).toBeGreaterThan(scoopFraction(2));
    expect(continuousLevels(null).scoopGain).toBe(0);
    expect(continuousLevels(flight()).scoopGain).toBe(0);
    const skim = continuousLevels(flight({ scoopIntakeKgS: 0.5 }));
    const deep = continuousLevels(flight({ scoopIntakeKgS: 20 }));
    expect(deep.scoopGain).toBeGreaterThan(skim.scoopGain);
    expect(deep.scoopCutoffHz).toBeGreaterThan(skim.scoopCutoffHz);
  });
});

describe('event sounds', () => {
  const base = { timeS: 1, vesselId: 'a' } as const;
  const ids = (events: SimEvent[], active: string | null = 'a', inFlightView = true): string[] =>
    cuesForEvents(events, active, inFlightView).map((cue) => cue.id);

  it('plays each listed sound for its event on the vessel being flown', () => {
    expect(ids([{ ...base, type: 'stageSeparated', debrisId: 'b', decouplerId: 'd', debrisIds: ['b'], decouplerIds: ['d'] }])).toEqual(['stage']);
    expect(ids([{ ...base, type: 'parachuteDeployed' }])).toEqual(['parachute']);
    expect(ids([{ ...base, type: 'parachuteDestroyed', airspeedMS: 400, safeSpeedMS: 350 }])).toEqual(['parachuteTorn', 'warning']);
    expect(
      ids([{ ...base, type: 'landed', bodyId: 'cradle', descentSpeedMS: 5, horizontalSpeedMS: 0 }]),
    ).toEqual(['touchdown']);
    expect(
      ids([
        {
          ...base,
          type: 'destroyed',
          vesselName: 'X',
          isDebris: false,
          bodyId: 'cradle',
          longitudeRad: 0,
          cause: 'vertical speed',
          descentSpeedMS: 50,
          horizontalSpeedMS: 0,
          tiltRad: 0,
        },
      ]),
    ).toEqual(['explosion']);
    expect(ids([{ ...base, type: 'warpStopped', reason: 'impact' }])).toEqual(['warning']);
    expect(ids([{ ...base, type: 'warpStopped', reason: 'maneuver' }])).toEqual(['chime']);
    expect(ids([{ ...base, type: 'warpRefused', reason: 'atmosphere' }])).toEqual(['denied']);
  });

  it('is silent when a vessel merely settles onto the ground', () => {
    expect(ids([{ ...base, type: 'landed', bodyId: 'cradle', descentSpeedMS: 0.1, horizontalSpeedMS: 0 }])).toEqual([]);
  });

  it('thuds harder for a harder touchdown', () => {
    const thud = (speed: number): number =>
      cuesForEvents([{ ...base, type: 'landed', bodyId: 'cradle', descentSpeedMS: speed, horizontalSpeedMS: 0 }], 'a', true)[0]!.intensity;
    expect(thud(8)).toBeGreaterThan(thud(2));
    expect(thud(100)).toBe(1);
  });

  it('plays debris explosions quietly, and only in the flight view', () => {
    const debrisLoss: SimEvent = {
      ...base,
      vesselId: 'b',
      type: 'destroyed',
      vesselName: 'Debris',
      isDebris: true,
      bodyId: 'cradle',
      longitudeRad: 0,
      cause: 'vertical speed',
      descentSpeedMS: 80,
      horizontalSpeedMS: 0,
      tiltRad: 0,
    };
    expect(ids([debrisLoss])).toEqual(['distantExplosion']);
    expect(ids([debrisLoss], 'a', false)).toEqual([]);
  });

  it('plays its own sound for a trap blast, louder for a bigger one (Milestone A, A10)', () => {
    const blast = (radiusM: number): SimEvent => ({
      ...base,
      type: 'trapFailed',
      vesselName: 'X',
      partId: 'trap',
      partName: 'Penning trap',
      kg: 1e-3,
      radiusM,
      cause: 'power',
      bodyId: 'cradle',
      r: { x: 0, y: 7e5 },
    });
    expect(ids([blast(1000)])).toEqual(['annihilation']);
    const loud = (radiusM: number) => cuesForEvents([blast(radiusM)], 'a', true)[0]!.intensity;
    expect(loud(20_000)).toBe(1);
    expect(loud(1000)).toBeLessThan(loud(10_000));
    expect(ids([{ ...blast(1000), vesselId: 'other' }], 'a', false)).toEqual([]);
  });

  it('plays each sound once per step, and the stage bang covers the next engine lighting', () => {
    const events: SimEvent[] = [
      { ...base, type: 'stageSeparated', debrisId: 'b', decouplerId: 'd', debrisIds: ['b'], decouplerIds: ['d'] },
      { ...base, type: 'engineIgnited', engineId: 'e2', engineIds: ['e2'] },
      { ...base, type: 'stageSeparated', debrisId: 'c', decouplerId: 'd2', debrisIds: ['c'], decouplerIds: ['d2'] },
    ];
    expect(ids(events)).toEqual(['stage']);
  });

  it('gives a booster pair, or engines lighting or burning out together, one sound each (Milestone 3b)', () => {
    expect(ids([{ ...base, type: 'stageSeparated', debrisId: 'b1', decouplerId: 'rd-l', debrisIds: ['b1', 'b2'], decouplerIds: ['rd-l', 'rd-r'] }])).toEqual(['stage']);
    expect(ids([{ ...base, type: 'engineIgnited', engineId: 'e', engineIds: ['e', 'be-l', 'be-r'] }])).toEqual(['ignition']);
    expect(cuesForEvents([{ ...base, type: 'engineBurnout', engineId: 'be-l', engineIds: ['be-l', 'be-r'] }], 'a', true)).toEqual([{ id: 'warning', intensity: 0.6 }]);
    expect(ids([{ ...base, type: 'legsMoving', deploying: true }])).toEqual(['click']);
    expect(ids([{ ...base, type: 'legsRefused' }])).toEqual(['denied']);
  });

  it('ignores another vessel’s staging and parachute', () => {
    expect(ids([{ ...base, vesselId: 'b', type: 'parachuteDeployed' }])).toEqual([]);
  });

  it('plays the inflation sound once per step for the flown vessel, and ignores others', () => {
    expect(ids([{ ...base, type: 'tankInflated', partId: 'inf-1' }])).toEqual(['inflate']);
    expect(
      ids([
        { ...base, type: 'tankInflated', partId: 'inf-1' },
        { ...base, type: 'tankInflated', partId: 'inf-2' },
      ]),
    ).toEqual(['inflate']);
    expect(
      ids([
        { ...base, type: 'stageSeparated', debrisId: 'b', decouplerId: 'd', debrisIds: ['b'], decouplerIds: ['d'] },
        { ...base, type: 'tankInflated', partId: 'inf-1' },
      ]),
    ).toEqual(['stage', 'inflate']);
    expect(ids([{ ...base, vesselId: 'b', type: 'tankInflated', partId: 'inf-1' }])).toEqual([]);
  });
});

describe('music', () => {
  const moods: MusicMood[] = ['menu', 'builder', 'flight'];

  it('composes the same phrase from the same seed', () => {
    expect(composePhrase('menu', seededRandom(7))).toEqual(composePhrase('menu', seededRandom(7)));
  });

  it('keeps every note in its mood’s scale and inside its phrase', () => {
    for (const mood of moods) {
      const allowed = new Set(scaleNotes(mood, 0, 4).map((midi) => midiToHz(midi).toFixed(6)));
      const random = seededRandom(42);
      for (let i = 0; i < 50; i += 1) {
        const phrase = composePhrase(mood, random);
        const [shortest, longest] = MOODS[mood].phraseS;
        expect(phrase.lengthS).toBeGreaterThanOrEqual(shortest);
        expect(phrase.lengthS).toBeLessThanOrEqual(longest);
        expect(phrase.notes.filter((note) => note.voice === 'pad')).toHaveLength(3);
        for (const note of phrase.notes) {
          expect(allowed.has(note.frequencyHz.toFixed(6))).toBe(true);
          expect(note.startS).toBeGreaterThanOrEqual(0);
          expect(note.startS + note.durationS).toBeLessThanOrEqual(phrase.lengthS + 1e-9);
          expect(note.gain).toBeGreaterThan(0);
          expect(note.gain).toBeLessThan(0.2);
        }
      }
    }
  });

  it('gives each mood its own sound', () => {
    const roots = new Set(moods.map((mood) => MOODS[mood].rootMidi));
    expect(roots.size).toBe(3);
  });
});
