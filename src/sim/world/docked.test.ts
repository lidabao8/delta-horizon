import { describe, expect, it } from 'vitest';
import { G0_MS2 } from '../constants';
import { dockedByHand, tanker, tug } from '../testing/docking';
import { warpIndexOf } from '../testing/golden';
import { simWithRootBody, testSim } from '../testing/sim';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import { engineLit, engineStatus } from './advanceVessel';
import type { Command } from './commands';
import type { SimContext } from './context';
import { activeVessel, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld } from './warp';

/** Milestone 7b step B2a: every part of a docked vessel works, a turned partner's included. */

const sim = testSim();
const noGravity = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
const engineL = sim.catalog.parts['engine-l']!.engine!;
const rcs = sim.catalog.parts['rcs-block']!.rcs!;

/** Changes the flown vessel. */
const withVessel = (world: WorldState, change: (vessel: VesselState) => VesselState): WorldState => ({
  ...world,
  vessels: world.vessels.map((vessel) => (vessel.id === world.activeVesselId ? change(vessel) : vessel)),
});
/** Lights the host's engine (its stage 0) and/or the partner's, and turns SAS off. */
const lit = (world: WorldState, host: boolean, partner: boolean): WorldState =>
  withVessel(world, (vessel) => ({
    ...vessel,
    sasMode: 'off',
    nextStage: host ? 1 : 0,
    docked: vessel.docked.map((dock) => ({ ...dock, partner: { ...dock.partner, nextStage: partner ? 1 : 0 } })),
  }));
const run = (world: WorldState, context: SimContext, steps: number, commands: (step: number) => Command[] = () => []) => {
  let current = world;
  for (let step = 0; step < steps; step += 1) current = stepWorld(current, commands(step), context).world;
  return current;
};
const throttleUp = (step: number): Command[] => (step === 0 ? [{ type: 'setThrottle', value: 1 }] : []);
const motionOf = (world: WorldState) => {
  const vessel = activeVessel(world)!;
  if (vessel.motion.kind !== 'physics') throw new Error('not in physics');
  return { v: vessel.motion.v, angleRad: vessel.angleRad, rateRadS: vessel.angularRateRadS, vessel };
};
const along = (world: WorldState, start: WorldState) => {
  const a = motionOf(start);
  const b = motionOf(world);
  return (b.v.x - a.v.x) * Math.cos(a.angleRad) + (b.v.y - a.v.y) * Math.sin(a.angleRad);
};
const massOf = (world: WorldState) => {
  const vessel = activeVessel(world)!;
  return massProps(vesselAssembly(vessel, sim.catalog), vessel.propellant).massKg;
};

describe('a docked vessel flies as one, every part working', () => {
  it("a partner's engine is lit by the partner's own stage counter", () => {
    const world = lit(dockedByHand(noGravity, tug(), tug({ name: 'Other tug' })), false, true);
    const vessel = activeVessel(world)!;
    const assembly = vesselAssembly(vessel, sim.catalog);
    const engine = (id: string) => assembly.allParts.find((part) => part.instanceId === id)!;
    expect(engineLit(vessel, engine('engine'))).toBe(false);
    expect(engineLit(vessel, engine('d1/engine'))).toBe(true);
    expect(engineStatus({ ...vessel, throttle: 1 }, assembly).burningEngines.map(({ engine: e }) => e.part.instanceId)).toEqual(['d1/engine']);
  });

  it('a partner docked nose to nose pushes the pair toward the tail, by the rocket equation', () => {
    const start = lit(dockedByHand(noGravity, tug(), tug({ name: 'Other tug' })), false, true);
    const world = run(start, noGravity, 120, throttleUp);
    const gained = along(world, start);
    expect(gained).toBeLessThan(0);
    expect(-gained).toBeCloseTo(engineL.ispVacS * G0_MS2 * Math.log(massOf(start) / massOf(world)), 6);
    // On the axis: no turn.
    expect(Math.abs(motionOf(world).rateRadS)).toBeLessThan(1e-12);
  });

  it('two equal engines facing each other give no push, and both drain', () => {
    const start = lit(dockedByHand(noGravity, tug(), tug({ name: 'Other tug' })), true, true);
    const world = run(start, noGravity, 120, throttleUp);
    expect(along(world, start)).toBe(0);
    const before = activeVessel(start)!.propellant;
    const after = activeVessel(world)!.propellant;
    expect(after['tank']).toBeLessThan(before['tank']!);
    expect(after['d1/tank']).toBeLessThan(before['d1/tank']!);
    expect(after['tank']).toBe(after['d1/tank']);
  });

  it('a partner docked nose to tail pushes the same way as the host', () => {
    const tankerWithEngine = tanker();
    const start = lit(dockedByHand(noGravity, tug(), tankerWithEngine), true, false);
    const world = run(start, noGravity, 60, throttleUp);
    expect(along(world, start)).toBeGreaterThan(0);
  });

  it('a turned engine beside the center of mass turns the vessel the way its push says', () => {
    const start = lit(
      dockedByHand(noGravity, tug({ sidePort: true }), tug({ name: 'Other tug', sidePort: true }), { hostPortId: 'side-port', portId: 'side-port' }),
      false,
      true,
    );
    const vessel = activeVessel(start)!;
    const assembly = vesselAssembly(vessel, sim.catalog);
    const props = massProps(assembly, vessel.propellant);
    const engine = assembly.allParts.find((part) => part.instanceId === 'd1/engine')!;
    expect(engine.reversed).toBe(true);
    // Pushing toward the tail from the vessel's left (positive across) turns it counter-clockwise (positive).
    const offsetM = engine.acrossM - props.comAcrossM;
    expect(offsetM).toBeGreaterThan(0);
    const world = run(start, noGravity, 10, throttleUp);
    expect(motionOf(world).rateRadS).toBeGreaterThan(0);
    // And the other way round: the host's own engine, on the right of the pair's center of mass, pushing nose-ward,
    // turns it counter-clockwise too (−offset × thrust with a negative offset).
    const hostOnly = run(lit(start, true, false), noGravity, 10, throttleUp);
    expect(motionOf(hostOnly).rateRadS).toBeGreaterThan(0);
  });

  it("RCS translates the whole vessel with every fed block, the turned partner's included", () => {
    const start = lit(dockedByHand(noGravity, tug(), tug({ name: 'Other tug' })), false, false);
    const world = run(start, noGravity, 60, (step) => (step === 0 ? [{ type: 'setTranslate', along: 1, across: 0 }] : []));
    const gained = along(world, start);
    // Four blocks of 1 kN for a second, on the pair's mass.
    expect(gained).toBeCloseTo(rcs.ispVacS * G0_MS2 * Math.log(massOf(start) / massOf(world)), 6);
    const flowKgS = (4 * rcs.thrustN) / (rcs.ispVacS * G0_MS2);
    const used = Object.values(activeVessel(start)!.propellant).reduce((a, b) => a + b, 0) - Object.values(activeVessel(world)!.propellant).reduce((a, b) => a + b, 0);
    expect(used).toBeCloseTo(flowKgS, 6);
  });

  it("a partner's lit engine with the throttle open refuses rails warp", () => {
    const tuning = sim.catalog.tuning;
    let world = lit(dockedByHand(sim, tug(), tug({ name: 'Other tug' })), false, true);
    world = tickWorld(world, [{ type: 'setThrottle', value: 1 }], sim).world;
    const result = tickWorld(world, [{ type: 'setWarp', index: warpIndexOf(tuning, 'rails', 100) }], sim);
    expect(result.events.filter((event) => event.type === 'warpRefused')).toEqual([expect.objectContaining({ reason: 'thrusting' })]);
  });
});
