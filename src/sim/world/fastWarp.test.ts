import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { FIXED_DT_S } from '../constants';
import { launchDesign } from '../career/launch';
import { newCareer } from '../career/state';
import { starterRocket } from '../testing/catalog';
import { sounder } from '../testing/designs';
import { warpIndexOf } from '../testing/golden';
import { capsuleOnly, testSim } from '../testing/sim';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { timeToImpact } from './flightPlanning';
import { vesselKinematics } from './kinematics';
import { groundClearanceM } from './rails';
import { findScenario } from './scenarios';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld, warpFactor } from './warp';

/** Milestone 4 step B5: physics warp above 4×. */

const sim = testSim();
const tuning = sim.catalog.tuning;
const cradle = getBody(sim.bodies, 'cradle');
const at = (factor: number) => warpIndexOf(tuning, 'physics', factor);
const FIRST_RAILS = warpIndexOf(tuning, 'rails', 100);

function ticks(world: WorldState, count: number, script: (tick: number, world: WorldState) => Command[] = () => []) {
  const events: SimEvent[] = [];
  let current = world;
  for (let tick = 0; tick < count; tick += 1) {
    const result = tickWorld(current, script(tick, current), sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}
const lowOrbit = (): WorldState => findScenario('low-orbit').build(sim, starterRocket());
const of = (events: readonly SimEvent[], type: SimEvent['type']) => events.filter((event) => event.type === type) as any[];

/** A capsule falling straight down from `heightM` above Cradle's launch site, moving with the ground, no parachute. */
function falling(heightM: number, speedMS = 0): WorldState {
  const radiusM = cradle.radiusM + heightM;
  const omega = cradle.rotationRateRadS;
  return spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: 0, y: radiusM }, v: { x: -omega * radiusM, y: -speedMS } }, Math.PI / 2, sim).world;
}

describe('engines off above 4×', () => {
  it('refuses 16× while the engine burns, at 4× instead', () => {
    const { world, events } = ticks(lowOrbit(), 2, (tick) => (tick === 0 ? [{ type: 'setThrottle', value: 1 }] : tick === 1 ? [{ type: 'setWarp', index: at(16) }] : []));
    expect(warpFactor(world, tuning)).toBe(4);
    expect(of(events, 'warpRefused')).toEqual([expect.objectContaining({ reason: 'thrusting' })]);
  });

  it('drops to 4× when the throttle opens, or Space lights an engine with the throttle already open', () => {
    const coasting = ticks(lowOrbit(), 1, () => [{ type: 'setWarp', index: at(16) }]).world;
    expect(warpFactor(coasting, tuning)).toBe(16);
    const opened = ticks(coasting, 1, () => [{ type: 'setThrottle', value: 1 }]);
    expect(warpFactor(opened.world, tuning)).toBe(4);
    expect(of(opened.events, 'warpStopped')).toEqual([expect.objectContaining({ reason: 'engines', toFactor: 4 })]);
    // An unlit upper stage with the throttle open: the stage key lights it.
    const unlit = { ...coasting, vessels: coasting.vessels.map((vessel) => ({ ...vessel, throttle: 1, nextStage: 0 })) };
    expect(ticks(unlit, 1).world.warpIndex).toBe(at(16));
    const lit = ticks(unlit, 1, () => [{ type: 'stage' }]);
    expect(warpFactor(lit.world, tuning)).toBe(4);
  });

  it('a throttle held open on a dry stage does not knock warp down', () => {
    const dry = lowOrbit();
    const empty = { ...dry, vessels: dry.vessels.map((vessel) => ({ ...vessel, propellant: Object.fromEntries(Object.keys(vessel.propellant).map((id) => [id, 0])) })) };
    const { world, events } = ticks(empty, 30, (tick) => (tick === 0 ? [{ type: 'setWarp', index: at(16) }, { type: 'setThrottle', value: 1 }] : [{ type: 'setThrottle', value: 1 }]));
    expect(warpFactor(world, tuning)).toBe(16);
    expect(of(events, 'warpStopped')).toEqual([]);
  });

  it('a refused rails level falls back to 4× while thrusting, and to the top level in the air without thrust', () => {
    const inAir = falling(20_000);
    const { world, events } = ticks(inAir, 1, () => [{ type: 'setWarp', index: FIRST_RAILS }]);
    expect(of(events, 'warpRefused')).toEqual([expect.objectContaining({ reason: 'atmosphere' })]);
    expect(warpFactor(world, tuning)).toBe(16);
  });
});

describe('the automatic drop to 4×', () => {
  it('comes at the step the parachute opens, not at the end of the tick, and 16× is refused while it is open', () => {
    // The upper stage 1,010 m up, coming down slowly (5 m/s), parachute armed: it opens below 1,000 m with the ground still over 10 s away.
    const scenario = findScenario('falling').build(sim, starterRocket());
    const vessel = activeVessel(scenario)!;
    const motion = vessel.motion as { kind: 'physics'; r: { x: number; y: number }; v: { x: number; y: number } };
    const radiusM = Math.hypot(motion.r.x, motion.r.y);
    const up = { x: motion.r.x / radiusM, y: motion.r.y / radiusM };
    const newRadiusM = cradle.radiusM + 1_010;
    const ground = { x: -cradle.rotationRateRadS * up.y * newRadiusM, y: cradle.rotationRateRadS * up.x * newRadiusM };
    const start: WorldState = {
      ...scenario,
      vessels: [{ ...vessel, motion: { kind: 'physics', r: { x: up.x * newRadiusM, y: up.y * newRadiusM }, v: { x: ground.x - 5 * up.x, y: ground.y - 5 * up.y } } }],
    };
    const { world, events } = ticks(start, 2000, (tick) =>
      tick === 0 ? [{ type: 'stage' }, { type: 'stage' }, { type: 'stage' }] : tick === 1 ? [{ type: 'setWarp', index: at(16) }] : [],
    );
    const opened = of(events, 'parachuteDeployed')[0]!;
    const drop = of(events, 'warpStopped').find((event) => event.reason === 'parachute')!;
    expect(drop).toBeDefined();
    // Same step: a step's events carry its start time; the drop is checked at its end.
    expect(drop.timeS).toBeCloseTo(opened.timeS + FIXED_DT_S, 9);
    expect(drop.toFactor).toBe(4);
    // Asking for 16× again under the open parachute is refused.
    const again = ticks(world, 1, () => [{ type: 'setWarp', index: at(16) }]);
    expect(of(again.events, 'warpRefused')).toEqual([expect.objectContaining({ reason: 'parachute' })]);
    expect(warpFactor(again.world, tuning)).toBe(4);
  });

  it('comes at the step the ground gets close, and not one step before', () => {
    const start = falling(3_000, 50);
    const { events } = ticks(start, 400, (tick) => (tick === 0 ? [{ type: 'setWarp', index: at(16) }] : []));
    const drop = of(events, 'warpStopped').find((event) => event.reason === 'ground')!;
    expect(drop).toBeDefined();
    // Replay single steps to the drop and one step before it, and test the rule on each.
    const near = (world: WorldState) => {
      const vessel = activeVessel(world)!;
      const impact = timeToImpact(vessel, world.timeS, sim);
      const { r } = vesselKinematics(vessel, world.timeS, sim);
      const lowestM = Math.hypot(r.x, r.y) - cradle.radiusM - groundClearanceM(vessel, sim);
      return (impact !== null && impact.inS < tuning.fastWarp.dropWithinImpactS) || lowestM < tuning.fastWarp.dropBelowM;
    };
    const steps = Math.round((drop.timeS - start.timeS) / FIXED_DT_S);
    let world = start;
    for (let step = 0; step < steps - 1; step += 1) world = tickWorld(world, [], sim).world;
    expect(near(world)).toBe(false);
    world = tickWorld(world, [], sim).world;
    expect(near(world)).toBe(true);
    expect(world.timeS).toBe(drop.timeS);
  });

  it('does not act at 4× and below (the career-hop record lands at 4×)', () => {
    const start = falling(3_000, 50);
    const { events } = ticks(start, 400, (tick) => (tick === 0 ? [{ type: 'setWarp', index: at(4) }] : []));
    expect(of(events, 'warpStopped')).toEqual([]);
  });
});

describe('faster warp changes how long things take, not what happens', () => {
  it('a coast from engine cut-off to the top of the climb takes the same game time at every level, in fewer ticks', () => {
    const climbing = falling(10_000, -300);
    const reachTop = (factor: number) => {
      let world = ticks(climbing, 1, () => [{ type: 'setWarp', index: at(factor) }]).world;
      let tickCount = 1;
      while (vesselKinematics(activeVessel(world)!, world.timeS, sim).v.y > 0 && tickCount < 10_000) {
        world = tickWorld(world, [], sim).world;
        tickCount += 1;
      }
      return { timeS: world.timeS, tickCount };
    };
    const slow = reachTop(1);
    const fast = reachTop(16);
    expect(Math.abs(fast.timeS - slow.timeS)).toBeLessThanOrEqual(16 * FIXED_DT_S);
    expect(fast.tickCount).toBeLessThan(slow.tickCount / 10);
  });

  it('a held steering key turns the vessel the same in game time at every level', () => {
    const inSpace = { ...lowOrbit(), vessels: lowOrbit().vessels.map((vessel) => ({ ...vessel, sasMode: 'off' as const })) };
    const turn = (factor: number) =>
      ticks(inSpace, Math.round(240 / factor), (tick) => (tick === 0 ? [{ type: 'setSteer', value: 1 }, { type: 'setWarp', index: at(factor) }] : [])).world;
    const one = activeVessel(turn(1))!;
    for (const factor of [4, 8, 16]) {
      const other = activeVessel(turn(factor))!;
      expect(other.angleRad).toBe(one.angleRad);
      expect(other.angularRateRadS).toBe(one.angularRateRadS);
    }
  });

  it('at the top level, a career still records every band on a climb and on a parachute descent', () => {
    /** A sounder: burn at 1× until the engine is out, then everything else at 16× (refused or dropped where the rules say). */
    const flight = (fastFactor: number) => {
      let world = launchDesign({ ...emptyWorld(), career: newCareer(sim.catalog) }, sounder, 'cradle', sim);
      world = ticks(world, 1, () => [{ type: 'stage' }, { type: 'setThrottle', value: 1 }]).world;
      for (let i = 0; i < 60 * 300 && activeVessel(world)!.throttle > 0 && vesselBurning(world); i += 1) world = tickWorld(world, [], sim).world;
      world = ticks(world, 1, () => [{ type: 'setThrottle', value: 0 }, { type: 'setWarp', index: at(fastFactor) }]).world;
      for (let i = 0; i < 60 * 600 && activeVessel(world) && activeVessel(world)!.motion.kind !== 'landed'; i += 1) {
        const v = vesselKinematics(activeVessel(world)!, world.timeS, sim);
        const descending = v.r.x * v.v.x + v.r.y * v.v.y < 0;
        const armChute = descending && activeVessel(world)!.parachute.status === 'stowed';
        world = tickWorld(world, armChute ? [{ type: 'stage' }, { type: 'setWarp', index: at(fastFactor) }] : [{ type: 'setWarp', index: at(fastFactor) }], sim).world;
      }
      return world.career!.recorded;
    };
    const vesselBurning = (world: WorldState) => Object.values(activeVessel(world)!.propellant).some((kg) => kg > 0);
    const recordedSlow = flight(1);
    const recordedFast = flight(16);
    expect(recordedFast).toEqual(recordedSlow);
    expect(recordedSlow.length).toBeGreaterThanOrEqual(2);
  });
});
