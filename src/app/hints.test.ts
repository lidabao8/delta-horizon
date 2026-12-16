import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../sim/world/events';
import type { FlightReadouts } from '../sim/world/readouts';
import { describeAction, DEFAULT_BINDINGS } from './bindings';
import { HINT_IDS, dueHints, hintText, type HintContext, type HintId } from './hints';

const readouts = (overrides: Partial<FlightReadouts> = {}): FlightReadouts =>
  ({
    bodyId: 'cradle',
    bodyName: 'Cradle',
    landed: false,
    altitudeM: 5_000,
    verticalSpeedMS: 100,
    horizontalSpeedMS: 0,
    apoapsisAltitudeM: 10_000,
    periapsisAltitudeM: -600_000,
    node: null,
    ...overrides,
    // A world with no hills: height above the ground and above sea level are the same (Milestone LF).
    seaLevelAltitudeM: overrides.seaLevelAltitudeM ?? overrides.altitudeM ?? 5_000,
  }) as FlightReadouts;

const context = (overrides: Partial<HintContext> = {}): HintContext => ({
  readouts: readouts(),
  homeBodyId: 'cradle',
  atmosphereTopM: 70_000,
  mapOpen: false,
  encounterBodyId: null,
  events: [],
  activeVesselId: 'v',
  ...overrides,
});

/** Plays a series of moments through the hint system as the game does: each hint shown is remembered. */
function play(moments: HintContext[], seen: string[] = []): { shown: HintId[]; seen: string[] } {
  const shown: HintId[] = [];
  let remembered = [...seen];
  for (const moment of moments) {
    const due = dueHints(moment, remembered, true);
    shown.push(...due);
    remembered = [...remembered, ...due];
  }
  return { shown, seen: remembered };
}

const soiIntoLumen: SimEvent = { type: 'soiChanged', timeS: 1, vesselId: 'v', fromBodyId: 'cradle', toBodyId: 'lumen' };

describe('one-time hints', () => {
  it('fire for the right moments, in the order of a flight to Lumen', () => {
    const flight = [
      context({ readouts: readouts({ landed: true, altitudeM: 0, apoapsisAltitudeM: null, periapsisAltitudeM: null }) }),
      context(), // climbing through the air
      context({ readouts: readouts({ altitudeM: 75_000, apoapsisAltitudeM: 90_000, periapsisAltitudeM: 20_000 }) }),
      context({ readouts: readouts({ altitudeM: 90_000, apoapsisAltitudeM: 92_000, periapsisAltitudeM: 75_000 }) }),
      context({ readouts: readouts({ altitudeM: 90_000, apoapsisAltitudeM: 92_000, periapsisAltitudeM: 75_000 }), mapOpen: true }),
      context({
        readouts: readouts({ altitudeM: 90_000, node: {} as FlightReadouts['node'] }),
        mapOpen: true,
        encounterBodyId: 'lumen',
      }),
      context({ readouts: readouts({ bodyId: 'lumen', bodyName: 'Lumen', altitudeM: 400_000, verticalSpeedMS: -300 }), atmosphereTopM: null }),
      context({ readouts: readouts({ bodyId: 'lumen', bodyName: 'Lumen', altitudeM: 9_000, verticalSpeedMS: -40 }), atmosphereTopM: null }),
    ];
    expect(play(flight).shown).toEqual(['aboveAtmosphere', 'stableOrbit', 'mapOpened', 'firstNode', 'encounter', 'approach']);
  });

  it('fire only once each, however often their moment comes round', () => {
    const inOrbit = context({ readouts: readouts({ altitudeM: 90_000, apoapsisAltitudeM: 92_000, periapsisAltitudeM: 75_000 }), mapOpen: true });
    const { shown } = play([inOrbit, inOrbit, inOrbit, context({ mapOpen: true })]);
    expect(shown).toEqual(['aboveAtmosphere', 'stableOrbit', 'mapOpened']);
  });

  it('fire again after a reset', () => {
    const inOrbit = context({ readouts: readouts({ altitudeM: 90_000, apoapsisAltitudeM: 92_000, periapsisAltitudeM: 75_000 }) });
    const first = play([inOrbit]);
    expect(play([inOrbit], first.seen).shown).toEqual([]);
    // The settings screen's "Show all hints again" empties the list of hints seen.
    expect(play([inOrbit], []).shown).toEqual(['aboveAtmosphere', 'stableOrbit']);
  });

  it('do not fire while hints are turned off', () => {
    expect(dueHints(context({ mapOpen: true }), [], false)).toEqual([]);
  });

  it('do not fire for things that are not happening', () => {
    // On the pad with nothing to show: nothing is due.
    expect(dueHints(context({ readouts: readouts({ landed: true, altitudeM: 0 }) }), [], true)).toEqual([]);
    // Nothing is flown (menus, builder): nothing is due, even with the map flag set.
    expect(dueHints(context({ readouts: null, mapOpen: true }), [], true)).toEqual([]);
    // A suborbital hop above the atmosphere is not an orbit.
    expect(dueHints(context({ readouts: readouts({ altitudeM: 80_000, periapsisAltitudeM: -100_000 }) }), [], true)).toEqual([
      'aboveAtmosphere',
    ]);
    // Climbing away from Lumen is not an approach; neither is being landed on it.
    const onLumen = { bodyId: 'lumen', bodyName: 'Lumen' };
    expect(dueHints(context({ readouts: readouts({ ...onLumen, altitudeM: 5_000, verticalSpeedMS: 20 }), atmosphereTopM: null }), ['stableOrbit'], true)).toEqual([]);
    expect(dueHints(context({ readouts: readouts({ ...onLumen, landed: true, altitudeM: 0, verticalSpeedMS: 0 }), atmosphereTopM: null }), ['stableOrbit'], true)).toEqual([]);
  });

  it('count arriving in another sphere of influence as the encounter, but not coming home', () => {
    expect(dueHints(context({ events: [soiIntoLumen] }), [], true)).toContain('encounter');
    const home: SimEvent = { ...soiIntoLumen, fromBodyId: 'lumen', toBodyId: 'cradle' };
    expect(dueHints(context({ events: [home] }), [], true)).not.toContain('encounter');
    expect(dueHints(context({ events: [{ ...soiIntoLumen, vesselId: 'debris' }] }), [], true)).not.toContain('encounter');
  });

  it('warn once, in the builder, about a design whose thrust misses its centre of mass', () => {
    const builder = context({ readouts: null, offCentreThrust: true });
    expect(dueHints(builder, [], true)).toEqual(['offCentreThrust']);
    expect(dueHints(context({ readouts: null, offCentreThrust: false }), [], true)).toEqual([]);
    expect(dueHints(builder, ['offCentreThrust'], true)).toEqual([]);
    expect(dueHints(builder, [], false)).toEqual([]);
    // A flight never makes it due.
    expect(dueHints(context(), [], true)).not.toContain('offCentreThrust');
    const key = (action: Parameters<typeof describeAction>[1]) => describeAction(DEFAULT_BINDINGS, action);
    expect(hintText('offCentreThrust', key, () => '', builder).body).toContain('R');
  });

  it('do not tell a career without the research to place maneuver nodes', () => {
    const key = (action: Parameters<typeof describeAction>[1]) => describeAction(DEFAULT_BINDINGS, action);
    expect(hintText('mapOpened', key, () => 'Cradle', context({ maneuverNodes: false })).body).toMatch(/Orbital navigation/);
    expect(hintText('mapOpened', key, () => 'Cradle', context()).body).toMatch(/place a maneuver node/);
    expect(hintText('aboveAtmosphere', key, () => 'Cradle', context({ sasFollowsVelocity: false })).body).toMatch(/Stability system/);
    expect(hintText('aboveAtmosphere', key, () => 'Cradle', context()).body).toMatch(/point prograde/);
    // Milestone 4: the SAS menu beside the dial, and the braking line on the way down.
    expect(hintText('aboveAtmosphere', key, () => 'Cradle', context()).body).toMatch(/SAS menu/);
    expect(hintText('firstNode', key, () => 'Cradle', context()).body).toMatch(/SAS menu/);
    expect(hintText('approach', key, () => 'Lumen', context()).body).toMatch(/SAS menu.*Brake in/s);
    // Milestone 4b: faster warp and why it refuses, warp to a point, the node panel, the Lumen helper.
    expect(hintText('aboveAtmosphere', key, () => 'Cradle', context()).body).toMatch(/16×.*only up to 4× while an engine runs/s);
    expect(hintText('stableOrbit', key, () => 'Cradle', context()).body).toMatch(/Ap and Pe buttons/);
    expect(hintText('mapOpened', key, () => 'Cradle', context()).body).toMatch(/warp there.*panel.*dragging a handle.*Lumen transfer/s);
    expect(hintText('mapOpened', key, () => 'Cradle', context({ maneuverNodes: false })).body).toMatch(/warp to that point/);
    expect(hintText('firstNode', key, () => 'Cradle', context()).body).toMatch(/Warp to node/);
    expect(hintText('encounter', key, () => 'Lumen', context()).body).toMatch(/SOI under the clock/);
  });

  it('name the keys the player has bound', () => {
    const key = (action: Parameters<typeof describeAction>[1]) => describeAction(DEFAULT_BINDINGS, action);
    for (const id of HINT_IDS) {
      const text = hintText(id, key, (bodyId) => (bodyId === 'lumen' ? 'Lumen' : 'Cradle'), context({ encounterBodyId: 'lumen' }));
      expect(text.title.length).toBeGreaterThan(3);
      expect(text.body).not.toMatch(/undefined|\[object/);
    }
    expect(hintText('stableOrbit', key, () => '', context()).body).toContain('M');
  });
});

describe('the Milestone 7 hints', () => {
  const key = (action: string) => `[${action}]`;
  const name = (id: string) => id;

  it('are due once a target is set, when flying a vessel with RCS blocks, and with tanks to pump between', () => {
    expect(dueHints(context({ hasTarget: true }), [], true)).toContain('target');
    expect(dueHints(context({ hasRcs: true }), [], true)).toContain('rcs');
    expect(dueHints(context({ canPump: true }), [], true)).toContain('pump');
    expect(dueHints(context({ docked: true }), [], true)).toContain('docked');
    expect(dueHints(context(), [], true)).not.toEqual(expect.arrayContaining(['target']));
    expect(dueHints(context({ hasRcs: true, readouts: readouts({ landed: true }) }), [], true)).not.toContain('rcs');
  });

  it('name the keys bound to the actions', () => {
    expect(hintText('target', key as never, name, context()).body).toContain('[cycleTarget]');
    expect(hintText('rcs', key as never, name, context()).body).toContain('[rcsLeft]');
    expect(hintText('pump', key as never, name, context()).body).toContain('[togglePumpPanel]');
  });
});

describe('the inner system’s hints (Milestone 11d)', () => {
  it.each([
    ['halcyon', 'leftCradle'],
    ['ember', 'emberHeat'],
    ['vesper', 'vesperAir'],
    ['rust', 'rustAir'],
  ] as const)('at %s the %s hint is due, once', (bodyId, hint) => {
    const here = context({ readouts: readouts({ bodyId }) });
    expect(dueHints(here, [], true)).toContain(hint);
    expect(dueHints(here, [hint], true)).not.toContain(hint);
    expect(dueHints(context(), [], true)).not.toContain(hint);
  });

  it('warn about heat once a part passes 40% of its limit, and show the part menu after the first stage drops (Milestone 18)', () => {
    expect(dueHints(context({ readouts: readouts({ heatFraction: 0.3 }) }), [], true)).not.toContain('heating');
    expect(dueHints(context({ readouts: readouts({ heatFraction: 0.5 }) }), [], true)).toContain('heating');
    const separated: SimEvent = { type: 'stageSeparated', timeS: 1, vesselId: 'v' } as SimEvent;
    expect(dueHints(context(), [], true)).not.toContain('partMenu');
    expect(dueHints(context({ events: [separated] }), [], true)).toContain('partMenu');
    const key = () => '[K]';
    expect(hintText('partMenu', key, (id) => id, context()).body).toMatch(/Center view here/);
    expect(hintText('heating', key, (id) => id, context()).body).toMatch(/Heat Shield/);
  });
});

describe('the Fusion milestone hints', () => {
  const key = () => '[K]';
  const name = (id: string) => id;

  it('fire once when reaching a gas giant, and do not fire the landing approach hint there', () => {
    const atTempest = context({
      readouts: readouts({ bodyId: 'tempest', bodyName: 'Tempest', altitudeM: 10_000, verticalSpeedMS: -50 }),
      atmosphereTopM: 350_000,
      gasGiant: true,
      gasGiantFuel: 'deuterium',
    });
    expect(dueHints(atTempest, [], true)).toContain('gasGiant');
    expect(dueHints(atTempest, [], true)).not.toContain('approach');
    expect(dueHints(atTempest, ['gasGiant'], true)).not.toContain('gasGiant');
    expect(dueHints(context({ readouts: null, gasGiant: true }), [], true)).toEqual([]);
    expect(dueHints(context(), [], true)).not.toContain('gasGiant');

    const tempestText = hintText('gasGiant', key, name, atTempest);
    expect(tempestText.title).toContain('Tempest');
    expect(tempestText.body).toMatch(/Atmospheric Scoop/);
    expect(tempestText.body).toMatch(/Magnetic Scoop/);
    expect(tempestText.body).toContain('deuterium');

    const atAster = context({
      readouts: readouts({ bodyId: 'aster', bodyName: 'Aster' }),
      atmosphereTopM: 450_000,
      gasGiant: true,
      gasGiantFuel: 'helium3',
    });
    expect(hintText('gasGiant', key, name, atAster).body).toContain('helium-3');
  });

  it('fire once when fusion fuel boils off', () => {
    const boiling = context({ fusionBoilOff: true });
    expect(dueHints(boiling, [], true)).toContain('fusionBoilOff');
    expect(dueHints(boiling, ['fusionBoilOff'], true)).not.toContain('fusionBoilOff');
    expect(dueHints(context({ fusionBoilOff: false }), [], true)).not.toContain('fusionBoilOff');
    expect(dueHints(context({ readouts: null, fusionBoilOff: true }), [], true)).toEqual([]);

    const text = hintText('fusionBoilOff', key, name, boiling);
    expect(text.title).toMatch(/boil/i);
    expect(text.body).toMatch(/Cryo-Cooler/);
  });
});
