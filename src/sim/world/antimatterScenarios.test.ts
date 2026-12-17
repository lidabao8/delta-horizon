import { describe, expect, it } from 'vitest';
import { getBody, starOf } from '../bodies/system';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import { machineOn, machineRates } from './antimatterUpkeep';
import { applyCommand } from './commands';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { REL_ARRIVAL_SHARE } from './relPlanner';
import { findScenario } from './scenarios';
import { activeVessel, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

/** Milestone A step A11: the "Antimatter" dev scenarios build and do what their descriptions say. */
const sim = testSim();
const TOP = warpLevels(sim.catalog.tuning).length - 1;
const DAY = 86_400;
const build = (id: string): WorldState => findScenario(id).build(sim, starterRocket());

/** Ticks at the top warp level (asked again a while after warp stops) until `done`, the program ends or `most` ticks. */
function fly(start: WorldState, done: (world: WorldState) => boolean, most: number, warpIndex = TOP): { world: WorldState; events: SimEvent[] } {
  let world = start;
  const events: SimEvent[] = [];
  let waitTicks = 0;
  for (let tick = 0; tick < most && !done(world); tick += 1) {
    const result = tickWorld(world, world.warpIndex < warpIndex && waitTicks <= 0 ? [{ type: 'setWarp', index: warpIndex }] : [], sim);
    events.push(...result.events);
    waitTicks = result.events.some((event) => event.type === 'warpStopped') ? 600 : waitTicks - 1;
    world = result.world;
  }
  return { world, events };
}

describe('the Antimatter dev scenarios', () => {
  it('Production station: everything off and the traps empty; a plant and the ring switched on make 1 g a day', () => {
    const world = build('antimatter-station');
    const vessel = activeVessel(world)!;
    expect(vessel.propellant['trap-0']).toBe(0);
    expect(vessel.propellant['trap-1']).toBe(0);
    expect(['ring', 'plant-0', 'plant-1'].some((id) => machineOn(vessel, id))).toBe(false);
    let on = applyCommand(world, { type: 'toggleMachine', partId: 'plant-0' }, sim).world;
    on = applyCommand(on, { type: 'toggleMachine', partId: 'ring' }, sim).world;
    const running = activeVessel(on)!;
    expect(machineOn(running, 'ring') && machineOn(running, 'plant-0')).toBe(true);
    const rates = machineRates(running, vesselAssembly(running, sim.catalog), sim);
    expect(rates.madeKgS * DAY).toBeCloseTo(1e-3, 12);
    expect(rates.deuteriumKgS).toBeGreaterThan(0);
  });

  it('Beam-core to Cinder: the reference ship on real propellant, shielded against the dust, reaches Cinder’s system and then an orbit of Gloam', () => {
    const world = build('antimatter-beam-core');
    const start = activeVessel(world)!;
    expect(world.rules.infinitePropellant).not.toBe(true);
    expect(start.burnProgram?.kind).toBe('flipBurn');
    const props = massProps(vesselAssembly(start, sim.catalog), start.propellant);
    expect(props.comAcrossM).toBe(0);
    const reachM = REL_ARRIVAL_SHARE * getBody(sim.bodies, 'cinder').soiRadiusM;
    const arrived = (at: WorldState): boolean => {
      const flown = activeVessel(at);
      if (!flown || starOf(sim.bodies, flown.bodyId)?.id !== 'cinder') return false;
      if (flown.bodyId !== 'cinder') return true;
      const { r } = vesselKinematics(flown, at.timeS, sim);
      return Math.hypot(r.x, r.y) <= reachM;
    };
    const out = fly(world, (at) => arrived(at) || !activeVessel(at)?.burnProgram, 40_000);
    expect(arrived(out.world)).toBe(true);
    const bad = (events: readonly { type: string }[]) => events.filter((event) => event.type === 'trapFailed' || event.type === 'destroyed' || event.type === 'partLost');
    expect(bad(out.events)).toEqual([]);
    // Milestone I: the dust wore the Whipple Shield on the way out (the nose leads while it speeds up), and never wore it through.
    const there = activeVessel(out.world)!;
    expect(there.dust?.usedKg['whipple'] ?? 0).toBeGreaterThan(0);
    expect(there.dust?.usedKg['whipple'] ?? 0).toBeLessThan(sim.catalog.parts['whipple-shield']!.whipple!.ablatorKg);
    // Then on into Gloam's orbit, wherever Gloam is (the staging point waits for it to come round).
    const atGloam = fly(out.world, (at) => !activeVessel(at)?.burnProgram, 200_000);
    expect(bad(atGloam.events)).toEqual([]);
    expect(atGloam.events.filter((event) => event.type === 'burnProgramEnded')).toMatchObject([{ kind: 'circularize', reason: 'done' }]);
    expect(activeVessel(atGloam.world)!.bodyId).toBe('gloam');
  }, 60_000);

  it('Catalyzed fusion to Rust: the 0.1 g flip and burn reaches Rust on real propellant, and the trap stays powered', () => {
    const world = build('antimatter-catalyzed-rust');
    const start = activeVessel(world)!;
    expect(start.burnProgram?.kind).toBe('flipBurn');
    const out = fly(world, (at) => activeVessel(at)?.bodyId === 'rust' || !activeVessel(at)?.burnProgram, 40_000);
    expect(out.events.filter((event) => event.type === 'trapFailed' || event.type === 'destroyed')).toEqual([]);
    expect(activeVessel(out.world)!.bodyId).toBe('rust');
    expect(out.world.timeS - world.timeS).toBeLessThan(4 * DAY);
  }, 30_000);

  it('Trap losing power: the trap fails a few minutes in, a 1 km blast', () => {
    const world = build('antimatter-trap-power');
    const out = fly(world, (at) => at.timeS - world.timeS > 600 || !activeVessel(at), 20_000, 3);
    const failed = out.events.find((event) => event.type === 'trapFailed');
    expect(failed).toBeDefined();
    if (failed?.type !== 'trapFailed') return;
    expect(failed.cause).toBe('power');
    expect(failed.timeS - world.timeS).toBeGreaterThan(180);
    expect(failed.timeS - world.timeS).toBeLessThan(300);
    expect(failed.radiusM).toBeCloseTo(1000, 6);
  });
});
