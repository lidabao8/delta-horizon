import { describe, expect, it } from 'vitest';
import { surfaceStateAt } from '../bodies/rotation';
import { FIXED_DT_S } from '../constants';
import { vlen } from '../math/vec2';
import { elementsFromState } from '../orbit/elements';
import { propagateKepler } from '../orbit/kepler';
import { starterRocket } from '../testing/catalog';
import { relativeError } from '../testing/orbits';
import { capsuleOnly, singleStageRocket, testSim } from '../testing/sim';
import { LEGS_OUT, legLander, overLumen } from '../testing/landers';
import { applyCommand, type Command } from './commands';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { toPhysics, toRails } from './rails';
import { findScenario } from './scenarios';
import { spawnInFlight, spawnOnPad } from './spawn';
import { activeVessel, emptyWorld, findVessel, type WorldState } from './state';
import { stepWorld } from './step';
import { isRailsWarp, tickWorld, warpFactor, warpLevels, warpToIndex } from './warp';

const sim = testSim();
const tuning = sim.catalog.tuning;
const cradle = sim.bodies.bodies['cradle']!;
const lumen = sim.bodies.bodies['lumen']!;
const TOP = warpToIndex(tuning);
const FIRST_RAILS = tuning.physicsWarpLevels.length;
/** A rails level by its factor, so the tests do not depend on where it sits in the list. */
const railsAt = (factor: number): number => FIRST_RAILS + tuning.railsWarpLevels.indexOf(factor);

function ticks(world: WorldState, count: number, script: (tick: number) => Command[] = () => []) {
  const events: SimEvent[] = [];
  let current = world;
  for (let tick = 0; tick < count; tick += 1) {
    const result = tickWorld(current, script(tick), sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

const lowOrbit = (): WorldState => findScenario('low-orbit').build(sim, starterRocket());
const warpTo = (index: number) => (tick: number): Command[] => (tick === 0 ? [{ type: 'setWarp', index }] : []);

/** A capsule coasting around a body from a given state. */
const coasting = (bodyId: string, r: { x: number; y: number }, v: { x: number; y: number }): WorldState =>
  spawnInFlight(emptyWorld(), capsuleOnly(), bodyId, { r, v }, 0, sim).world;

describe('warp levels', () => {
  it('are the physics levels followed by the rails levels, then the deep levels of Milestone N', () => {
    expect(warpLevels(tuning)).toEqual([1, 2, 3, 4, 8, 16, 100, 1000, 10000, 100000, 1000000, 10000000, 100000000]);
    expect(warpFactor(lowOrbit(), tuning)).toBe(1);
    expect(isRailsWarp(lowOrbit(), tuning)).toBe(false);
  });

  it('one step up from 16× physics is 100× rails: the warp-up key never slows time', () => {
    const levels = warpLevels(tuning);
    expect(levels.every((level, index) => index === 0 || level > levels[index - 1]!)).toBe(true);
    const at16 = ticks(lowOrbit(), 1, warpTo(tuning.physicsWarpLevels.indexOf(16))).world;
    expect(warpFactor(at16, tuning)).toBe(16);
    const up = ticks(at16, 1, warpTo(at16.warpIndex + 1)).world;
    expect(warpFactor(up, tuning)).toBe(100);
    expect(isRailsWarp(up, tuning)).toBe(true);
  });

  it('are clamped to the list, which at home ends at the top rails level (the deep levels are offered only between the stars)', () => {
    expect(ticks(lowOrbit(), 1, warpTo(99)).world.warpIndex).toBe(warpLevels(tuning).length - 1 - tuning.deepSpaceWarpLevels.length);
    expect(ticks(lowOrbit(), 1, warpTo(-5)).world.warpIndex).toBe(0);
  });
});

describe('physics warp', () => {
  it('runs that many fixed steps per tick and gives the same world as stepping', () => {
    const warped = ticks(lowOrbit(), 50, warpTo(3)).world;
    let stepped = stepWorld(lowOrbit(), [{ type: 'setWarp', index: 3 }], sim).world;
    for (let step = 1; step < 200; step += 1) stepped = stepWorld(stepped, [], sim).world;
    expect(warped.timeS).toBeCloseTo(200 / 60, 9);
    expect(warped).toEqual(stepped);
  });

  /**
   * Milestone 4 step B0: for every physics level offered, N ticks at that
   * level fly the vessels exactly as N × level single steps, through the air,
   * burning, under a parachute and touching down on legs. B5 adds its levels
   * to this list by adding them to the tuning. Only the vessels and events
   * are compared, not the warp level itself.
   */
  describe('equals stepping, bit for bit, at every physics level', () => {
    const situations: { name: string; world: () => WorldState; first: Command[]; seconds: number }[] = [
      {
        name: 'a burning ascent through the air',
        world: () => spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world,
        first: [{ type: 'stage' }, { type: 'setThrottle', value: 1 }],
        seconds: 40,
      },
      {
        name: 'a parachute descent',
        world: () => findScenario('falling').build(sim, starterRocket()),
        first: [{ type: 'stage' }, { type: 'stage' }, { type: 'stage' }],
        seconds: 60,
      },
      {
        name: 'a touchdown on legs',
        world: () => overLumen(legLander(true), LEGS_OUT, { gapM: 30, descentMS: 4 }),
        first: [],
        seconds: 16,
      },
    ];
    // Compared by the number of steps actually flown: above 4× a level may be refused or dropped (engines,
    // ground, parachute), and a drop ends that tick's stepping. Warp events themselves are left out.
    const notWarp = (events: readonly SimEvent[]) => events.filter((event) => event.type !== 'warpRefused' && event.type !== 'warpStopped');
    for (const situation of situations) {
      for (const [level, factor] of tuning.physicsWarpLevels.entries()) {
        it(`${situation.name}, at ${factor}×`, () => {
          const start = situation.world();
          const tickCount = Math.round((situation.seconds * 60) / factor);
          const warped = ticks(start, tickCount, (tick) => (tick === 0 ? [...situation.first, { type: 'setWarp', index: level }] : []));
          const steps = Math.round((warped.world.timeS - start.timeS) / FIXED_DT_S);
          let stepped = start;
          const steppedEvents: SimEvent[] = [];
          for (let step = 0; step < steps; step += 1) {
            const result = stepWorld(stepped, step === 0 ? situation.first : [], sim);
            stepped = result.world;
            steppedEvents.push(...result.events);
          }
          expect(warped.world.timeS).toBe(stepped.timeS);
          expect(warped.world.vessels).toEqual(stepped.vessels);
          expect(notWarp(warped.events)).toEqual(notWarp(steppedEvents));
        });
      }
    }

    it('the situations do what their names say', () => {
      const chute = ticks(findScenario('falling').build(sim, starterRocket()), 3600, (tick) =>
        tick === 0 ? [{ type: 'stage' }, { type: 'stage' }, { type: 'stage' }] : [],
      );
      expect(chute.events.some((event) => event.type === 'parachuteDeployed')).toBe(true);
      const legs = ticks(overLumen(legLander(true), LEGS_OUT, { gapM: 30, descentMS: 4 }), 960);
      expect(legs.events.some((event) => event.type === 'landed')).toBe(true);
    });
  });

  it('is allowed while thrusting and in the atmosphere', () => {
    const world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    const { world: after, events } = ticks(world, 60, (tick) =>
      tick === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 1 }, { type: 'setWarp', index: 3 }] : [],
    );
    expect(after.warpIndex).toBe(3);
    expect(after.timeS).toBeCloseTo(4, 9);
    expect(events.some((event) => event.type === 'warpRefused')).toBe(false);
  });
});

describe('switching between physics and rails', () => {
  it('physics → rails keeps position and velocity bit for bit', () => {
    const vessel = activeVessel(lowOrbit())!;
    const onRails = toRails(vessel, 123.456);
    if (vessel.motion.kind !== 'physics' || onRails.motion.kind !== 'rails') throw new Error('unexpected motion');
    expect(onRails.motion.r0).toBe(vessel.motion.r);
    expect(onRails.motion.v0).toBe(vessel.motion.v);
    expect(onRails.motion.t0).toBe(123.456);
    // At the epoch it is exactly where it was.
    const at = vesselKinematics(onRails, 123.456, sim);
    expect(at.r).toEqual(vessel.motion.r);
    expect(at.v).toEqual(vessel.motion.v);
  });

  it('rails → physics matches the analytic state to 1 part in 10⁹', () => {
    const vessel = activeVessel(lowOrbit())!;
    if (vessel.motion.kind !== 'physics') throw new Error('unexpected motion');
    const back = toPhysics(toRails(vessel, 0), 5000, sim);
    if (back.motion.kind !== 'physics') throw new Error('unexpected motion');
    const analytic = propagateKepler({ r: vessel.motion.r, v: vessel.motion.v }, cradle.mu, 5000);
    expect(Math.hypot(back.motion.r.x - analytic.r.x, back.motion.r.y - analytic.r.y) / vlen(analytic.r)).toBeLessThan(1e-9);
    expect(Math.hypot(back.motion.v.x - analytic.v.x, back.motion.v.y - analytic.v.y) / vlen(analytic.v)).toBeLessThan(1e-9);
  });

  it('rails agrees with physics over the same coast', () => {
    const flown = ticks(lowOrbit(), 60 * 60).world;
    const railed = ticks(lowOrbit(), 36, warpTo(railsAt(100))).world; // 36 ticks at 100× = 60 s
    expect(railed.timeS).toBeCloseTo(flown.timeS, 6);
    const a = vesselKinematics(activeVessel(flown)!, flown.timeS, sim);
    const b = vesselKinematics(activeVessel(railed)!, railed.timeS, sim);
    expect(Math.hypot(a.r.x - b.r.x, a.r.y - b.r.y) / vlen(a.r)).toBeLessThan(1e-8);
  });

  it('entering rails warp puts the vessel on rails; leaving it brings it back', () => {
    // One tick at 100×, the slowest rails level (it was ten ticks at 10× until Milestone 7 step A1).
    const warped = ticks(lowOrbit(), 1, warpTo(FIRST_RAILS)).world;
    expect(activeVessel(warped)!.motion.kind).toBe('rails');
    expect(warped.timeS).toBeCloseTo(100 / 60, 9);
    const back = ticks(warped, 1, warpTo(0)).world;
    expect(activeVessel(back)!.motion.kind).toBe('physics');
    expect(back.warpIndex).toBe(0);
  });

  it('freezes the attitude on rails', () => {
    const turning = { ...lowOrbit() };
    const vessel = { ...activeVessel(turning)!, angularRateRadS: 0.2, sasMode: 'off' as const };
    const warped = ticks({ ...turning, vessels: [vessel] }, 100, warpTo(FIRST_RAILS)).world;
    expect(activeVessel(warped)!.angleRad).toBe(vessel.angleRad);
  });
});

describe('rails warp rules', () => {
  it('is refused while thrusting, falling back to the fastest physics warp engines may run at (4×)', () => {
    const { world, events } = ticks(lowOrbit(), 2, (tick) =>
      tick === 0 ? [{ type: 'setThrottle', value: 1 }] : [{ type: 'setWarp', index: TOP }],
    );
    expect(warpFactor(world, tuning)).toBe(4);
    expect(events).toContainEqual(expect.objectContaining({ type: 'warpRefused', reason: 'thrusting' }));
    expect(activeVessel(world)!.motion.kind).toBe('physics');
  });

  it('is refused inside an atmosphere', () => {
    const state = surfaceStateAt(cradle, Math.PI / 2, 0, 20_000);
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', state, Math.PI / 2, sim).world;
    const { world: after, events } = ticks(world, 1, warpTo(TOP));
    expect(isRailsWarp(after, tuning)).toBe(false);
    expect(events).toContainEqual(expect.objectContaining({ type: 'warpRefused', reason: 'atmosphere' }));
  });

  it('is allowed while landed, and the vessel stays on its surface point', () => {
    const world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    const { world: after, events } = ticks(world, 60, warpTo(TOP - 1));
    expect(events).toEqual([]);
    expect(after.timeS).toBeCloseTo(10_000, 6);
    const vessel = activeVessel(after)!;
    expect(vessel.motion).toEqual({ kind: 'landed', longitudeRad: Math.PI / 2 });
    const { r } = vesselKinematics(vessel, after.timeS, sim);
    const expected = surfaceStateAt(cradle, Math.PI / 2, after.timeS, vlen(r) - cradle.radiusM);
    expect(Math.hypot(r.x - expected.r.x, r.y - expected.r.y)).toBeLessThan(1e-6);
  });

  it('ends when the throttle is opened or the stage key is pressed', () => {
    const warped = ticks(lowOrbit(), 5, warpTo(TOP - 2)).world;
    const throttled = ticks(warped, 1, () => [{ type: 'setThrottle', value: 0.5 }]).world;
    expect(throttled.warpIndex).toBe(0);
    expect(activeVessel(throttled)!.motion.kind).toBe('physics');
    expect(activeVessel(throttled)!.throttle).toBe(0.5);

    const staged = ticks(warped, 1, () => [{ type: 'stage' }]);
    expect(staged.world.warpIndex).toBe(0);
    expect(staged.events.map((event) => event.type)).toContain('stageSeparated');
  });

  it('a long warp leaves the orbit’s elements unchanged', () => {
    // An eccentric orbit that stays above the atmosphere.
    const world = coasting('cradle', { x: 0, y: 760_000 }, { x: 2700, y: 0 });
    const before = elementsFromState(vesselKinematics(activeVessel(world)!, 0, sim), cradle.mu);
    const { world: after, events } = ticks(world, 600, warpTo(TOP));
    expect(events).toEqual([]);
    expect(after.timeS).toBeCloseTo(1e6, 3);
    const later = elementsFromState(vesselKinematics(activeVessel(after)!, after.timeS, sim), cradle.mu);
    expect(relativeError(later.semiMajorAxisM, before.semiMajorAxisM)).toBeLessThan(1e-10);
    expect(Math.abs(later.eccentricity - before.eccentricity)).toBeLessThan(1e-10);
    expect(Math.abs(later.argPeriapsisRad - before.argPeriapsisRad)).toBeLessThan(1e-9);
  });
});

describe('warp stops at events', () => {
  it('at the top level, stops exactly at atmosphere entry', () => {
    // Apoapsis 300 km, periapsis inside the atmosphere: entry is about 15 minutes away.
    const world = coasting('cradle', { x: 0, y: 940_000 }, { x: 1700, y: 0 });
    const { world: after, events } = ticks(world, 5, warpTo(TOP));
    expect(events.map((event) => event.type)).toEqual(['warpStopped']);
    expect(events[0]).toMatchObject({ reason: 'atmosphere' });
    expect(after.warpIndex).toBe(0);

    const vessel = activeVessel(after)!;
    expect(vessel.motion.kind).toBe('physics');
    const { r } = vesselKinematics(vessel, after.timeS, sim);
    // It is at the top of the atmosphere, not somewhere past it.
    // (Four more ticks at normal speed have carried it some tens of metres further down.)
    expect(vlen(r) - cradle.radiusM).toBeLessThan(70_000);
    expect(vlen(r) - cradle.radiusM).toBeGreaterThan(69_900);
    // The clock stopped there too, and stays stopped at normal speed.
    const entryS = events[0]!.timeS;
    expect(after.timeS).toBeCloseTo(entryS + 4 / 60, 6);
    expect(entryS).toBeGreaterThan(300);
    expect(entryS).toBeLessThan(2000);
  });

  it('stops before the ground on an airless body, leaving time to react', () => {
    const world = coasting('lumen', { x: 0, y: 260_000 }, { x: 250, y: 0 });
    const { world: after, events } = ticks(world, 5, warpTo(TOP));
    expect(events.map((event) => event.type)).toEqual(['warpStopped']);
    expect(events[0]).toMatchObject({ reason: 'impact' });
    expect(after.warpIndex).toBe(0);
    const { r, v } = vesselKinematics(activeVessel(after)!, after.timeS, sim);
    const altitudeM = vlen(r) - lumen.radiusM;
    expect(altitudeM).toBeGreaterThan(0);
    // About 30 s from the ground at its present speed, give or take its acceleration.
    expect(altitudeM / vlen(v)).toBeGreaterThan(5);
    expect(altitudeM / vlen(v)).toBeLessThan(40);
  });

  it('an unattended vessel on a path into the atmosphere is lost at that moment, and warp carries on', () => {
    // The active vessel is safe in orbit; a second vessel is on its way down.
    let world = coasting('cradle', { x: 0, y: 940_000 }, { x: 1700, y: 0 });
    world = spawnInFlight(world, singleStageRocket(), 'cradle', { r: { x: 0, y: -760_000 }, v: { x: -Math.sqrt(cradle.mu / 760_000), y: 0 } }, 0, sim).world;
    expect(world.activeVesselId).toBe('vessel-2');

    const { world: after, events } = ticks(world, 120, warpTo(railsAt(1000)));
    const lost = events.find((event) => event.type === 'lostUnattended');
    expect(lost).toMatchObject({ vesselId: 'vessel-1', cause: 'atmosphere', bodyId: 'cradle' });
    expect(events.filter((event) => event.type === 'warpStopped')).toEqual([]);
    expect(findVessel(after, 'vessel-1')).toBeUndefined();
    expect(after.warpIndex).toBe(railsAt(1000));
    expect(after.timeS).toBeGreaterThan(lost!.timeS);
  });
});

describe('vessels far from the active one', () => {
  it('go on rails above the atmosphere and come back into physics when near again', () => {
    // Two capsules in the same orbit, 20 km apart: out of physics range of each other.
    const radius = cradle.radiusM + 100_000;
    const speed = Math.sqrt(cradle.mu / radius);
    const angle = 20_000 / radius;
    let world = coasting('cradle', { x: radius * Math.sin(angle), y: radius * Math.cos(angle) }, { x: speed * Math.cos(angle), y: -speed * Math.sin(angle) });
    world = spawnInFlight(world, capsuleOnly(), 'cradle', { r: { x: 0, y: radius }, v: { x: speed, y: 0 } }, 0, sim).world;

    const after = ticks(world, 10).world;
    expect(findVessel(after, 'vessel-1')!.motion.kind).toBe('rails');
    expect(activeVessel(after)!.motion.kind).toBe('physics');

    // Put the active vessel right next to it: within range, so it is simulated again.
    const other = vesselKinematics(findVessel(after, 'vessel-1')!, after.timeS, sim);
    const moved: WorldState = {
      ...after,
      vessels: after.vessels.map((vessel) =>
        vessel.id === 'vessel-2' ? { ...vessel, motion: { kind: 'physics', r: { x: other.r.x + 100, y: other.r.y }, v: other.v } } : vessel,
      ),
    };
    expect(findVessel(ticks(moved, 1).world, 'vessel-1')!.motion.kind).toBe('physics');
  });
});

describe('physics warp with nothing flown (the tracking station)', () => {
  const at16 = tuning.physicsWarpLevels.indexOf(16);
  const unflown = (): WorldState => applyCommand(lowOrbit(), { type: 'leaveFlight' }, sim).world;

  it('runs every step of the level, so 16× is sixteen steps a tick', () => {
    const world = unflown();
    expect(world.activeVesselId).toBeNull();
    const after = ticks(world, 1, warpTo(at16)).world;
    expect(warpFactor(after, tuning)).toBe(16);
    expect(after.timeS).toBeCloseTo(world.timeS + 16 / 60, 9);
    // The same as sixteen single ticks at 1×.
    expect(after.vessels).toEqual(ticks(world, 16).world.vessels);
  });

  it('loses an unattended vessel that dips into the air, at 16× as at 1×', () => {
    // On rails just above the air and going down: it enters within a few seconds.
    const dipping: WorldState = {
      ...unflown(),
      vessels: unflown().vessels.map((vessel) => ({
        ...vessel,
        motion: { kind: 'rails' as const, r0: { x: 0, y: cradle.radiusM + 70_500 }, v0: { x: 2000, y: -200 }, t0: 0 },
      })),
    };
    const { world: after, events } = ticks(dipping, 60, warpTo(at16));
    expect(events.filter((event) => event.type === 'lostUnattended')).toHaveLength(1);
    expect(after.vessels).toHaveLength(0);
  });

  it('stops stepping in the tick the flown vessel is destroyed', () => {
    // Falling fast from just above the ground, at 4×: the crash ends that tick's stepping.
    const body = cradle;
    const start = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: 0, y: body.radiusM + 3 }, v: { x: -body.rotationRateRadS * (body.radiusM + 3), y: -100 } }, Math.PI / 2, sim).world;
    const { world: after, events } = ticks(start, 1, warpTo(tuning.physicsWarpLevels.indexOf(4)));
    expect(events.filter((event) => event.type === 'destroyed')).toHaveLength(1);
    expect(after.activeVesselId).toBeNull();
    expect(after.timeS).toBeLessThan(start.timeS + 4 / 60 - 1e-9);
  });
});
