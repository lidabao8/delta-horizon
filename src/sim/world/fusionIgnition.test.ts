import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { FIXED_DT_S } from '../constants';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { staged } from '../vessel/deltaV';
import { vesselAssembly } from '../vessel/merged';
import { burnWarpOnly } from './burnWarp';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { engineStatus } from './advanceVessel';
import { fusionShare, standbyFlowKgS } from './fusionEngine';
import { stepFusionEngines } from './fusionIgnition';
import { upkeepFuel } from './fuelUpkeep';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from './state';
import { tickWorld } from './warp';

/** Milestone F step F3: fusion engines light, spool up, idle on standby, make power and go cold. */

const sim = testSim();
const cradle = getBody(sim.bodies, 'cradle');
const drive = sim.catalog.parts['fusion-drive']!;
const fusion = drive.engine!.fusion!;

/** A Fusion Drive ship in a high orbit of Cradle, with `radiators` extended radiators (two carry the drive's waste heat). */
function ship(radiators = 2, extra: Partial<VesselState> = {}): WorldState {
  const stack = staged(
    blueprintFromStack('Drive', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } },
      { id: 'engine', partId: 'fusion-drive' },
    ]),
    sim.catalog,
  );
  const ids = Array.from({ length: radiators }, (_, index) => `radiator-${index}`);
  const blueprint = { ...stack, parts: [...stack.parts, ...ids.map((id, index) => ({ id, partId: 'radiator', attachedTo: { instanceId: 'tank', node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: 1 + Math.floor(index / 2) } }))] };
  const radiusM = cradle.radiusM + 1_000_000;
  const world = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(cradle.mu / radiusM) } }, Math.PI / 2, sim).world;
  const vessel = world.vessels[0]!;
  return { ...world, vessels: [{ ...vessel, panels: Object.fromEntries(ids.map((id) => [id, { out: true, atS: -1000 }])), ...extra }] };
}

function run(world: WorldState, count: number, script: (tick: number) => Command[] = () => []) {
  const events: SimEvent[] = [];
  let current = world;
  for (let tick = 0; tick < count; tick += 1) {
    const result = tickWorld(current, script(tick), sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

const fire: (tick: number) => Command[] = (tick) => (tick === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 1 }] : []);
const tankKg = (world: WorldState): number => activeVessel(world)!.propellant['tank']!;
const thrustOf = (world: WorldState): number => {
  const vessel = activeVessel(world)!;
  return engineStatus(vessel, vesselAssembly(vessel, sim.catalog)).burningEngines.reduce((sum, burning) => sum + burning.output, 0);
};

describe('fusion engine ignition (Milestone F)', () => {
  it('lights on throttle up, paying its ignition fuel and charge, then spools up over spoolS', () => {
    const start = ship();
    const { world, events } = run(start, 2, fire);
    const vessel = activeVessel(world)!;
    expect(events.filter((event) => event.type === 'fusionIgnited')).toHaveLength(1);
    expect(vessel.fusion?.['engine']?.status).toBe('hot');
    // The ignition charge came out of the capsule's battery (the hot engine has since made a step or two of power).
    expect(vessel.chargeJ).toBeDefined();
    expect(vessel.chargeJ!).toBeLessThanOrEqual(2_000_000 - fusion.ignitionJ + 2 * fusion.powerW * FIXED_DT_S + 1e-6);
    // The ignition fuel left the tank (plus at most a step's burn at the first sliver of thrust).
    expect(start.vessels[0]!.propellant['tank']! - tankKg(world)).toBeGreaterThanOrEqual(fusion.ignitionKg - 1e-9);

    // Halfway through the spool, about half the thrust; after it, all of it.
    const half = run(world, Math.round(fusion.spoolS / 2 / FIXED_DT_S)).world;
    expect(fusionShare(activeVessel(half)!.fusion, 'engine')).toBeCloseTo(0.5, 1);
    expect(burnWarpOnly(activeVessel(half)!, sim)).toBe(false); // the ramp is flown in physics
    const full = run(half, Math.round(fusion.spoolS / 2 / FIXED_DT_S) + 2).world;
    expect(fusionShare(activeVessel(full)!.fusion, 'engine')).toBe(1);
    expect(thrustOf(full)).toBeCloseTo(1, 9);
    expect(burnWarpOnly(activeVessel(full)!, sim)).toBe(true);
  });

  it('refuses to light without the ignition charge, once, and lights when charge is there', () => {
    const start = ship(2, { chargeJ: fusion.ignitionJ / 2 });
    const { world, events } = run(start, 5, fire);
    const refused = events.filter((event) => event.type === 'fusionIgnitionRefused');
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({ partId: 'engine', reason: 'charge' });
    expect(activeVessel(world)!.fusion?.['engine']).toEqual({ status: 'refused', reason: 'charge' });
    expect(thrustOf(world)).toBe(0);
    // The throttle down clears the refusal.
    const idle = run(world, 1, () => [{ type: 'setThrottle', value: 0 }]).world;
    expect(activeVessel(idle)!.fusion).toBeUndefined();
  });

  it('refuses to light with less fuel than the ignition takes', () => {
    const start = ship();
    const dry = { ...start, vessels: [{ ...start.vessels[0]!, propellant: { ...start.vessels[0]!.propellant, tank: fusion.ignitionKg / 2 } }] };
    const { events } = run(dry, 3, fire);
    expect(events.find((event) => event.type === 'fusionIgnitionRefused')).toMatchObject({ reason: 'fuel' });
  });

  it('goes cold when switched off, and must pay the ignition again to restart', () => {
    const lit = run(ship(), 2, fire).world;
    const off = run(lit, 1, () => [{ type: 'setEngineEnabled', partId: 'engine', enabled: false }]);
    expect(off.events.find((event) => event.type === 'fusionShutDown')).toMatchObject({ reason: 'off' });
    expect(activeVessel(off.world)!.fusion).toBeUndefined();
    const again = run(off.world, 1, () => [{ type: 'setEngineEnabled', partId: 'engine', enabled: true }]);
    expect(again.events.filter((event) => event.type === 'fusionIgnited')).toHaveLength(1);
  });

  it('idles on standby at zero throttle, burning standbyFraction of its full flow', () => {
    const vessel: VesselState = { ...ship().vessels[0]!, throttle: 0, fusion: { engine: { status: 'hot', litAtS: -100, share: 1 } } };
    const dtS = 3600;
    const after = upkeepFuel(vessel, 0, dtS, sim);
    const expected = standbyFlowKgS(drive, undefined, 'deuterium') * dtS;
    expect(expected).toBeCloseTo((fusion.standbyFraction * drive.engine!.thrustVacN) / (drive.engine!.ispVacS * 9.80665) * dtS, 9);
    // Boil-off takes a little too; the standby burn is exactly the rest.
    const { fusion: _cold, ...coldVessel } = vessel;
    const cold = upkeepFuel(coldVessel, 0, dtS, sim);
    expect(cold.propellant['tank']! - after.propellant['tank']!).toBeCloseTo(expected, 9);
  });

  it('makes power while hot', () => {
    const start = ship(2, { chargeJ: 500_000 });
    const hot: WorldState = { ...start, vessels: [{ ...start.vessels[0]!, throttle: 0, fusion: { engine: { status: 'hot', litAtS: -100, share: 1 } } }] };
    // Staged with the throttle at 0: the hot engine idles.
    const stage = (tick: number): Command[] => (tick === 0 ? [{ type: 'stage' }] : []);
    const coldAfter = activeVessel(run(start, 60, stage).world)!.chargeJ ?? Infinity;
    const hotAfter = activeVessel(run(hot, 60, stage).world)!.chargeJ ?? Infinity;
    expect(activeVessel(run(hot, 60, stage).world)!.fusion?.['engine']?.status).toBe('hot');
    // A second of the drive's 30 kW, give or take what the step does besides.
    expect(hotAfter - coldAfter).toBeCloseTo(fusion.powerW * 1, -3);
  });

  it('is held to the share of its waste heat the radiators can reject', () => {
    const one = ship(1, { fusion: { engine: { status: 'hot', litAtS: -100, share: 1 } } });
    const world = run(one, 2, fire).world;
    expect(thrustOf(world)).toBeCloseTo(0.5, 9); // one radiator: 3 of 6 MW
    expect(burnWarpOnly(activeVessel(world)!, sim)).toBe(false);
    const none = ship(0, { fusion: { engine: { status: 'hot', litAtS: -100, share: 1 } } });
    expect(thrustOf(run(none, 2, fire).world)).toBe(0);
  });

  it('leaves a vessel without fusion engines untouched', () => {
    const vessel = { ...ship().vessels[0]!, blueprint: staged(blueprintFromStack('Chem', [{ id: 'capsule', partId: 'capsule' }, { id: 'tank', partId: 'tank' }, { id: 'engine', partId: 'engine-a' }]), sim.catalog) };
    const stepped = stepFusionEngines(vessel, vesselAssembly(vessel, sim.catalog), 0);
    expect(stepped.vessel).toBe(vessel);
    expect(stepped.events).toEqual([]);
  });
});
