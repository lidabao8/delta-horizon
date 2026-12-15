import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { warpIndexOf } from '../testing/golden';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { catchUpAntimatter, catchUpAntimatterVessel, trapPowerOutAtS } from './antimatterCatchUp';
import { machineOn } from './antimatterUpkeep';
import type { SimEvent } from './events';
import { spawnInFlight } from './spawn';
import { emptyWorld, type VesselState, type WorldState } from './state';
import { tickWorld } from './warp';

/** Milestone A, step A5: production, reactor fuel and trap power across warp, against the closed forms. */
const sim = testSim();
const cradle = getBody(sim.bodies, 'cradle');
const orbitR = cradle.radiusM + 2e5;
const orbitV = Math.sqrt(cradle.mu / orbitR);
const DAY = 86_400;
/** One tick at 10⁸×. */
const DEEP_TICK = 1e8 / 60;
const plantKgS = 2.5e8 * 2.8935e-12;
/** The station's batteries: a probe core and a battery pack. */
const BATTERY_J = 1.6e6;
/** The probe core's own draw (SAS off). */
const CORE_W = 25;

function station(machines: readonly { id: string; partId: string }[], radiators: number, state: { propellant: Record<string, number>; on: readonly string[] }): { world: WorldState; id: string } {
  const parts = [
    { id: 'core', partId: 'probe-core' },
    { id: 'pack', partId: 'battery-pack' },
    { id: 'trap', partId: 'penning-trap-2' },
    { id: 'fuel', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
    ...machines,
    ...Array.from({ length: radiators }, (_, index) => ({ id: `rad${index}`, partId: 'radiator' })),
  ];
  const spawned = spawnInFlight(emptyWorld(), blueprintFromStack('Station', parts), 'cradle', { r: { x: 0, y: orbitR }, v: { x: -orbitV, y: 0 } }, 0, sim);
  const panels = Object.fromEntries(Array.from({ length: radiators }, (_, index) => [`rad${index}`, { out: true, atS: 0 }]));
  const vessels = spawned.world.vessels.map((vessel) => ({
    ...vessel,
    panels,
    sasMode: 'off' as const,
    propellant: { ...vessel.propellant, ...state.propellant },
    machines: Object.fromEntries(state.on.map((id) => [id, true as const])),
  }));
  return { world: { ...spawned.world, vessels }, id: spawned.vesselId };
}

const only = (world: WorldState): VesselState => world.vessels[0]!;
const plantAndRing = (fuelKg: number, trapKg = 0) =>
  station([{ id: 'plant', partId: 'fusion-power-plant' }, { id: 'ring', partId: 'accelerator-ring-4' }], 9, { propellant: { fuel: fuelKg, trap: trapKg }, on: ['plant', 'ring'] });

describe('antimatter across warp (Milestone A)', () => {
  it('over one 10⁸× tick a station makes 1 g a day and burns its deuterium at full rate', () => {
    const vessel = only(plantAndRing(10_000).world);
    const caught = catchUpAntimatterVessel(vessel, 0, DEEP_TICK, 1, sim);
    expect(caught.powerOutAtS).toBeNull();
    expect(caught.vessel.propellant.trap! / ((1e-3 * DEEP_TICK) / DAY)).toBeCloseTo(1, 9);
    expect(caught.vessel.propellant.fuel).toBeCloseTo(10_000 - plantKgS * DEEP_TICK, 6);
    expect(caught.vessel.chargeJ).toBeUndefined();
  });

  it('a plant that runs out mid-tick stops the ring, then the trap loses power when the batteries run empty', () => {
    const fuelKg = 500;
    const vessel = only(plantAndRing(fuelKg).world);
    const caught = catchUpAntimatterVessel(vessel, 0, DEEP_TICK, 1, sim);
    const outS = fuelKg / plantKgS;
    expect(caught.vessel.propellant.fuel).toBe(0);
    // Made until the plant stopped.
    expect(caught.vessel.propellant.trap! / ((1e-3 * outS) / DAY)).toBeCloseTo(1, 6);
    // Then 1.6 MJ over trap II's 1 kW and the core's 25 W.
    expect(Math.abs(caught.powerOutAtS! - (outS + BATTERY_J / (1000 + CORE_W)))).toBeLessThan(0.01);
    const reasons = caught.events.map((event) => (event as Extract<SimEvent, { type: 'productionStopped' }>).reason);
    expect(reasons).toEqual(['noFuel', 'noPower']);
    expect(machineOn(caught.vessel, 'plant') || machineOn(caught.vessel, 'ring')).toBe(false);
  });

  it('an antimatter reactor burns its antimatter on time; with the traps empty they draw nothing and nothing fails', () => {
    const { world } = station([{ id: 'amr', partId: 'antimatter-reactor' }], 1, { propellant: { trap: 1e-3 }, on: ['amr'] });
    const caught = catchUpAntimatterVessel(only(world), 0, DEEP_TICK, 1, sim);
    const kgS = 5e6 / sim.catalog.tuning.antimatter!.reactorJPerKg;
    const outS = 1e-3 / kgS;
    expect(caught.vessel.propellant.trap).toBe(0);
    expect(machineOn(caught.vessel, 'amr')).toBe(false);
    expect(caught.powerOutAtS).toBeNull();
    // After the reactor stopped the core ran the batteries down at 25 W: empty long before the tick ended, which a probe survives.
    expect(caught.events.map((event) => event.type)).toEqual(['productionStopped']);
    expect(outS).toBeLessThan(DEEP_TICK);
  });

  it('gives the same answer whether a span is one tick, ten or ten thousand', () => {
    const vessel = only(plantAndRing(500).world);
    const spanS = 500 / plantKgS + 1000;
    const run = (ticks: number): VesselState => {
      let current = vessel;
      for (let index = 0; index < ticks; index += 1) current = catchUpAntimatterVessel(current, (spanS * index) / ticks, (spanS * (index + 1)) / ticks, 1, sim).vessel;
      return current;
    };
    const one = run(1);
    for (const ticks of [10, 10_000]) {
      const many = run(ticks);
      expect(many.propellant.trap! / one.propellant.trap!).toBeCloseTo(1, 9);
      expect(many.propellant.fuel).toBeCloseTo(one.propellant.fuel!, 6);
      expect(many.chargeJ! / one.chargeJ!).toBeCloseTo(1, 6);
    }
  });

  it('runs on the ship clock: at half rate half as much is made', () => {
    const vessel = only(plantAndRing(10_000).world);
    const full = catchUpAntimatterVessel(vessel, 0, DAY, 1, sim);
    const half = catchUpAntimatterVessel(vessel, 0, DAY, 0.5, sim);
    expect(half.vessel.propellant.trap! / full.vessel.propellant.trap!).toBeCloseTo(0.5, 9);
  });

  it('a background vessel whose traps lose power during a tick blows up at its end', () => {
    const { world, id } = station([], 0, { propellant: { trap: 1e-3 }, on: [] });
    const before: WorldState = { ...world, activeVesselId: null };
    const after: WorldState = { ...before, timeS: DEEP_TICK };
    const caught = catchUpAntimatter(before, after, sim);
    expect(caught.events.find((event) => event.type === 'trapFailed')).toMatchObject({ cause: 'power', vesselId: id });
    expect(caught.world.vessels).toHaveLength(0);
  });

  it('the flown vessel: warp stops ten seconds before its traps would lose power, and they do not fail', () => {
    const { world, id } = station([], 0, { propellant: { trap: 1e-3 }, on: [] });
    expect(trapPowerOutAtS(only(world), 0, DEEP_TICK, 1, sim)).toBeCloseTo(BATTERY_J / (1000 + CORE_W), 2);
    let current: WorldState = { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, motion: { kind: 'physics' as const, r: { x: 0, y: orbitR }, v: { x: -orbitV, y: 0 } } })) };
    const events: SimEvent[] = [];
    const warped = tickWorld(current, [{ type: 'setWarp', index: warpIndexOf(sim.catalog.tuning, 'rails', 1000) }], sim);
    current = warped.world;
    events.push(...warped.events);
    for (let index = 0; index < 200 && !events.some((event) => event.type === 'warpStopped'); index += 1) {
      const result = tickWorld(current, [], sim);
      current = result.world;
      events.push(...result.events);
    }
    const stopped = events.find((event) => event.type === 'warpStopped');
    expect(stopped).toMatchObject({ reason: 'trapPower', vesselId: id });
    expect(Math.abs(stopped!.timeS - (BATTERY_J / (1000 + CORE_W) - 10))).toBeLessThan(1);
    expect(events.some((event) => event.type === 'trapFailed')).toBe(false);
    expect(current.vessels.some((vessel) => vessel.id === id)).toBe(true);
  });
});
