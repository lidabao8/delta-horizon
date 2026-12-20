import { describe, expect, it } from 'vitest';
import { G0_MS2 } from '../constants';
import { rcsCraft, simWithInertRcs } from '../testing/rcs';
import { simWithRootBody, testSim } from '../testing/sim';
import { warpIndexOf } from '../testing/golden';
import { assemble } from '../vessel/assemble';
import { feedPlan } from '../vessel/feed';
import { massProps } from '../vessel/massProps';
import { controlTorqueNm, rcsFiring } from './advanceVessel';
import type { Command } from './commands';
import { leaveBlocker } from './fleet';
import type { SimEvent } from './events';
import type { SimContext } from './context';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld } from './warp';
import { findScenario } from './scenarios';
import { starterRocket } from '../testing/catalog';

/** Milestone 7 step A6: RCS blocks. */

const sim = testSim();
const noGravity = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
const rcs = sim.catalog.parts['rcs-block']!.rcs!;

/** The craft at rest in empty space (or in low orbit around Cradle), nose along +x, SAS off. */
function craftAt(context: SimContext, blueprint = rcsCraft(), orbit = false, engineLit = false): WorldState {
  const cradle = context.bodies.bodies['cradle']!;
  const radiusM = cradle.radiusM + 100_000;
  const speed = orbit ? Math.sqrt(cradle.mu / radiusM) * (Math.sign(cradle.rotationRateRadS) || 1) : 0;
  const world = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: 0, y: radiusM }, v: { x: -speed, y: 0 } }, 0, context, engineLit).world;
  return { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, sasMode: orbit ? ('hold' as const) : ('off' as const) })) };
}

function run(world: WorldState, context: SimContext, steps: number, commands: (step: number) => Command[] = () => []) {
  let current = world;
  const events: SimEvent[] = [];
  for (let step = 0; step < steps; step += 1) {
    const result = stepWorld(current, commands(step), context);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

const motion = (world: WorldState) => {
  const vessel = activeVessel(world)!;
  if (vessel.motion.kind !== 'physics') throw new Error('not in physics');
  return { ...vessel.motion, angleRad: vessel.angleRad, rateRadS: vessel.angularRateRadS, propellant: vessel.propellant };
};
const totalPropellant = (world: WorldState) => Object.values(activeVessel(world)!.propellant).reduce((sum, kg) => sum + kg, 0);

describe('RCS translation', () => {
  it('pushes along the axis by the rocket equation, without turning the vessel', () => {
    const start = craftAt(noGravity);
    const { world } = run(start, noGravity, 120, (step) => (step === 0 ? [{ type: 'setTranslate', along: 1, across: 0 }] : []));
    const before = motion(start);
    const after = motion(world);
    const m0 = massProps(assemble(activeVessel(start)!.blueprint, sim.catalog), before.propellant).massKg;
    const m1 = massProps(assemble(activeVessel(world)!.blueprint, sim.catalog), after.propellant).massKg;
    const expected = rcs.ispVacS * G0_MS2 * Math.log(m0 / m1);
    // The nose points along +x: all the change is along x.
    expect(after.v.x - before.v.x).toBeCloseTo(expected, 6);
    expect(Math.abs(after.v.y - before.v.y)).toBeLessThan(1e-9);
    expect(after.angleRad).toBe(before.angleRad);
    expect(after.rateRadS).toBe(0);
    // Two blocks, each at full flow for two seconds.
    expect(totalPropellant(start) - totalPropellant(world)).toBeCloseTo((2 * 2 * rcs.thrustN) / (rcs.ispVacS * G0_MS2), 6);
  });

  it("pushes to the vessel's left across the axis, and both ways at once", () => {
    const start = craftAt(noGravity);
    const left = motion(run(start, noGravity, 60, (step) => (step === 0 ? [{ type: 'setTranslate', along: 0, across: 1 }] : [])).world);
    // Nose along +x: the vessel's left is +y.
    expect(left.v.y).toBeGreaterThan(0);
    expect(Math.abs(left.v.x)).toBeLessThan(1e-9);
    const both = motion(run(start, noGravity, 60, (step) => (step === 0 ? [{ type: 'setTranslate', along: -1, across: -1 }] : [])).world);
    expect(both.v.x).toBeLessThan(0);
    expect(both.v.y).toBeLessThan(0);
    expect(both.v.x).toBeCloseTo(both.v.y, 9);
  });

  it('sets each axis to −1, 0 or 1, and never to −0', () => {
    const world = run(craftAt(noGravity), noGravity, 1, () => [{ type: 'setTranslate', along: -0.4, across: -0 }]).world;
    expect(activeVessel(world)!.translate.along).toBe(-1);
    expect(Object.is(activeVessel(world)!.translate.across, 0)).toBe(true);
  });

  it('draws on the same pool as the engine where they share a tank, and only while in use', () => {
    const assembly = assemble(rcsCraft(), sim.catalog);
    const full = activeVessel(craftAt(sim))!.propellant;
    expect(feedPlan(assembly, full).thrusters).toEqual([]);
    const live = feedPlan(assembly, full, true);
    expect(live.pools).toHaveLength(1);
    expect(live.thrusters.map((thruster) => thruster.pool)).toEqual([0, 0]);
    expect(live.engines[0]!.pool).toBe(0);
    // An engine and RCS firing together drain the one tank at their summed flow.
    const start = craftAt(noGravity, rcsCraft(), false, true);
    const { world } = run(start, noGravity, 60, (step) => (step === 0 ? [{ type: 'setThrottle', value: 1 }, { type: 'setTranslate', along: 1, across: 0 }] : []));
    const engine = sim.catalog.parts['engine-l']!.engine!;
    const flow = engine.thrustVacN / (engine.ispVacS * G0_MS2) + (2 * rcs.thrustN) / (rcs.ispVacS * G0_MS2);
    expect(totalPropellant(start) - totalPropellant(world)).toBeCloseTo(flow, 6);
  });

  it('never fires on debris, a landed vessel or a vessel on rails', () => {
    const world = run(craftAt(noGravity), noGravity, 1, () => [{ type: 'setTranslate', along: 1, across: 0 }]).world;
    const vessel = activeVessel(world)!;
    const assembly = assemble(vessel.blueprint, sim.catalog);
    expect(rcsFiring(vessel, assembly, sim.catalog.tuning)).toBe(true);
    expect(rcsFiring({ ...vessel, isDebris: true }, assembly, sim.catalog.tuning)).toBe(false);
    expect(rcsFiring({ ...vessel, motion: { kind: 'landed', longitudeRad: 0 } }, assembly, sim.catalog.tuning)).toBe(false);
    // With empty tanks nothing fires.
    const dry = Object.fromEntries(Object.keys(vessel.propellant).map((id) => [id, 0]));
    expect(rcsFiring({ ...vessel, propellant: dry }, assembly, sim.catalog.tuning)).toBe(false);
  });
});

describe('RCS turning', () => {
  it('adds torque when steering a heavy vessel by hand, and burns for it', () => {
    // A long tank: the wheels alone give the floor of the turn range.
    const blueprint = rcsCraft({ tankLengthM: 8, tankDiameterM: 2 });
    const world = craftAt(noGravity, blueprint);
    const vessel = activeVessel(world)!;
    const assembly = assemble(vessel.blueprint, sim.catalog);
    const inertia = massProps(assembly, vessel.propellant).inertiaKgM2;
    const wheelRadS2 = controlTorqueNm(assembly, inertia, sim.catalog.tuning) / inertia;
    const steer = (step: number): Command[] => (step === 0 ? [{ type: 'setSteer', value: 1 }] : []);
    const withRcs = run(world, noGravity, 60, steer).world;
    const inert = simWithInertRcs(noGravity);
    const without = run(craftAt(inert, blueprint), inert, 60, steer).world;
    expect(motion(without).rateRadS).toBeCloseTo(wheelRadS2, 6);
    const expectedRadS2 = Math.min(wheelRadS2 + (2 * rcs.torqueNm) / inertia, sim.catalog.tuning.turnAcceleration.maxRadS2);
    expect(motion(withRcs).rateRadS).toBeCloseTo(expectedRadS2, 4);
    expect(totalPropellant(withRcs)).toBeLessThan(totalPropellant(without));
  });

  it('a light vessel already turning as fast as allowed never fires RCS to turn', () => {
    const blueprint = rcsCraft({ tankLengthM: 0.5 });
    const inert = simWithInertRcs(noGravity);
    const steer = (step: number): Command[] => (step === 0 ? [{ type: 'setSteer', value: 1 }] : step === 90 ? [{ type: 'setSteer', value: 0 }] : []);
    const real = run(craftAt(noGravity, blueprint), noGravity, 180, steer).world;
    const inertWorld = run(craftAt(inert, blueprint), inert, 180, steer).world;
    expect(activeVessel(real)).toEqual(activeVessel(inertWorld));
  });

  it('SAS never uses RCS', () => {
    const blueprint = rcsCraft({ tankLengthM: 8, tankDiameterM: 2 });
    const turn = (world: WorldState): WorldState => ({ ...world, vessels: world.vessels.map((v) => ({ ...v, sasMode: 'hold' as const, sasHoldAngleRad: 1 })) });
    const inert = simWithInertRcs(noGravity);
    const real = run(turn(craftAt(noGravity, blueprint)), noGravity, 300).world;
    const inertWorld = run(turn(craftAt(inert, blueprint)), inert, 300).world;
    expect(activeVessel(real)).toEqual(activeVessel(inertWorld));
  });
});

describe('a vessel with RCS blocks and no RCS input', () => {
  it('flies exactly as the same vessel with inert blocks: burn, coast and an SAS turn in orbit', () => {
    const inert = simWithInertRcs(sim);
    const script = (step: number): Command[] =>
      step === 0 ? [{ type: 'setThrottle', value: 1 }] : step === 300 ? [{ type: 'setThrottle', value: 0 }, { type: 'setSasMode', mode: 'prograde' }] : [];
    const real = run(craftAt(sim, rcsCraft(), true, true), sim, 900, script);
    const inertRun = run(craftAt(inert, rcsCraft(), true, true), inert, 900, script);
    expect(real.world).toEqual(inertRun.world);
    expect(real.events).toEqual(inertRun.events);
  });
});

describe('RCS counts as thrusting', () => {
  const tuning = sim.catalog.tuning;
  const ticks = (world: WorldState, count: number, script: (tick: number) => Command[]) => {
    let current = world;
    const events: SimEvent[] = [];
    for (let tick = 0; tick < count; tick += 1) {
      const result = tickWorld(current, script(tick), sim);
      current = result.world;
      events.push(...result.events);
    }
    return { world: current, events };
  };

  it('refuses rails warp and physics warp above 4× while firing, giving 4× as for an engine', () => {
    const orbit = craftAt(sim, rcsCraft(), true);
    const given = warpIndexOf(tuning, 'physics', 4);
    for (const index of [warpIndexOf(tuning, 'rails', 100), warpIndexOf(tuning, 'physics', 16)]) {
      const { world, events } = ticks(orbit, 2, (tick) => (tick === 0 ? [{ type: 'setTranslate', along: 1, across: 0 }] : tick === 1 ? [{ type: 'setWarp', index }] : []));
      expect(events.filter((event) => event.type === 'warpRefused')).toEqual([expect.objectContaining({ reason: 'thrusting' })]);
      expect(world.warpIndex).toBe(given);
    }
  });

  it('firing RCS at 16× physics warp drops it to 4×, as an engine does', () => {
    const orbit = craftAt(sim, rcsCraft(), true);
    const fast = ticks(orbit, 1, () => [{ type: 'setWarp', index: warpIndexOf(tuning, 'physics', 16) }]).world;
    expect(fast.warpIndex).toBe(warpIndexOf(tuning, 'physics', 16));
    const { world, events } = ticks(fast, 1, () => [{ type: 'setTranslate', along: 1, across: 0 }]);
    expect(world.warpIndex).toBe(warpIndexOf(tuning, 'physics', 4));
    expect(events.filter((event) => event.type === 'warpStopped')).toEqual([expect.objectContaining({ toFactor: 4 })]);
  });

  it('firing RCS ends rails warp, as opening the throttle does', () => {
    const orbit = craftAt(sim, rcsCraft(), true);
    const railing = ticks(orbit, 1, () => [{ type: 'setWarp', index: warpIndexOf(tuning, 'rails', 100) }]).world;
    expect(railing.warpIndex).toBe(warpIndexOf(tuning, 'rails', 100));
    const { world } = ticks(railing, 1, () => [{ type: 'setTranslate', along: 0, across: 1 }]);
    expect(world.warpIndex).toBe(0);
    expect(activeVessel(world)!.translate).toEqual({ along: 0, across: 1 });
  });

  it('an arrow key on a vessel without RCS blocks changes no warp', () => {
    const orbit = findScenario('low-orbit').build(sim, starterRocket());
    const railing = ticks(orbit, 1, () => [{ type: 'setWarp', index: warpIndexOf(tuning, 'rails', 100) }]).world;
    const aimed = { ...railing, warpTarget: { vesselId: railing.activeVesselId!, kind: 'point' as const, timeS: railing.timeS + 1e5 } };
    const { world } = ticks(aimed, 1, () => [{ type: 'setTranslate', along: 1, across: 0 }]);
    expect(world.warpIndex).toBe(warpIndexOf(tuning, 'rails', 100));
    expect(world.warpTarget).toEqual(aimed.warpTarget);
  });

  it('refuses leaving the vessel while firing', () => {
    const firing = run(craftAt(sim, rcsCraft(), true), sim, 1, () => [{ type: 'setTranslate', along: 1, across: 0 }]).world;
    expect(leaveBlocker(firing, sim)).toBe('thrusting');
    expect(leaveBlocker(craftAt(sim, rcsCraft(), true), sim)).toBeNull();
  });
});

describe('the RCS Block part', () => {
  it('has a specific impulse below every liquid engine, in vacuum and at sea level', () => {
    for (const part of sim.catalog.partList) {
      // Solid motors sit below it since the 2026-12-19 KSP-style rebalance (210 s in vacuum against the block's 220), as in KSP.
      if (!part.engine || part.engine.solid) continue;
      expect(rcs.ispVacS, part.id).toBeLessThan(part.engine.ispVacS);
      // The Vacuum Engine is nearly useless in the lower air by design (Isp 90 at sea level, 2026-11-30).
      if (part.id === 'engine-v') continue;
      expect(rcs.ispSlS, part.id).toBeLessThan(part.engine.ispSlS);
    }
  });
});
