import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { G0_MS2 } from '../constants';
import { speedOfRapidity } from '../math/relativity';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { staged, vesselStats } from '../vessel/deltaV';
import { fullMassFlowKgS } from '../vessel/engine';
import { feedPlan } from '../vessel/feed';
import { vesselAssembly } from '../vessel/merged';
import { engineStatus } from './advanceVessel';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from './state';
import { tickWorld } from './warp';

/** Milestone A step A6: the Catalyzed Fusion Drive and the Beam-Core Drive in flight. */

const sim = testSim();
const cradle = getBody(sim.bodies, 'cradle');

/** A ship with a trap and a deuterium tank above `engine`, and 14 extended radiators (enough for either drive's waste heat). */
function ship(engine: string, propellant: { tank: number; trap: number }, extra: Partial<VesselState> = {}): WorldState {
  const stack = staged(
    blueprintFromStack('Ship', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'pack', partId: 'battery-pack' },
      { id: 'trap', partId: 'penning-trap-1' },
      { id: 'tank', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 8 } },
      { id: 'engine', partId: engine },
    ]),
    sim.catalog,
  );
  const ids = Array.from({ length: 14 }, (_, index) => `radiator-${index}`);
  const blueprint = {
    ...stack,
    parts: [...stack.parts, ...ids.map((id, index) => ({ id, partId: 'radiator', attachedTo: { instanceId: 'tank', node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: 0.5 + Math.floor(index / 2) } }))],
  };
  const radiusM = cradle.radiusM + 5_000_000;
  const world = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(cradle.mu / radiusM) } }, Math.PI / 2, sim).world;
  const vessel = world.vessels[0]!;
  return {
    ...world,
    vessels: [
      {
        ...vessel,
        propellant: { ...vessel.propellant, ...propellant },
        panels: Object.fromEntries(ids.map((id) => [id, { out: true, atS: -1000 }])),
        fusion: { engine: { status: 'hot', litAtS: -100, share: 1 } },
        ...extra,
      },
    ],
  };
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

const fire = (throttle: number) => (tick: number): Command[] => (tick === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: throttle }] : []);
/** What the tank holds after `ticks` with the engine never lit: the start less what boils off. */
const boiledOff = (world: WorldState, ticks: number): number => activeVessel(run(world, ticks).world)!.propellant['tank']!;
const assemblyOf = (world: WorldState) => vesselAssembly(activeVessel(world)!, sim.catalog);

describe('antimatter engines (Milestone A)', () => {
  it('the feed gives a two-pool engine its fuel pool and its trap pool, the trap pools after every fuel pool', () => {
    const world = ship('beam-core-drive', { tank: 1000, trap: 0.005 });
    const vessel = activeVessel(world)!;
    const plan = feedPlan(assemblyOf(world), vessel.propellant);
    const engine = plan.engines.find((planned) => planned.part.instanceId === 'engine')!;
    expect(engine.pool).toBe(0);
    expect(engine.antimatterPool).toBe(1);
    expect(plan.pools.map((pool) => pool.tanks.map((tank) => tank.instanceId))).toEqual([['tank'], ['trap']]);
    // Either pool empty: the engine has nothing to draw on.
    for (const propellant of [{ tank: 1000, trap: 0 }, { tank: 0, trap: 0.005 }]) {
      const empty = feedPlan(assemblyOf(world), { ...vessel.propellant, ...propellant }).engines.find((planned) => planned.part.instanceId === 'engine')!;
      expect(empty.pool).toBeNull();
      expect(empty.antimatterPool).toBeNull();
    }
    // An engine without antimatter has a plan with no antimatter field at all, as before.
    const plain = ship('fusion-drive', { tank: 1000, trap: 0.005 });
    const plainEngine = feedPlan(assemblyOf(plain), activeVessel(plain)!.propellant).engines.find((planned) => planned.part.instanceId === 'engine')!;
    expect(Object.keys(plainEngine).sort()).toEqual(['part', 'pool', 'tier']);
  });

  it('a beam-core drive burns fuel and antimatter in equal masses, and stops when the traps run dry', () => {
    const start = ship('beam-core-drive', { tank: 1000, trap: 0.005 });
    const flowKgS = fullMassFlowKgS(sim.catalog.parts['beam-core-drive']!.engine!) * 0.5;
    // 5 g at half the antimatter flow lasts this long.
    const lastsS = 0.005 / (flowKgS * 0.5);
    const ticks = Math.ceil(lastsS * 60) + 30;
    const { world, events } = run(start, ticks, fire(0.5));
    const vessel = activeVessel(world)!;
    expect(vessel.propellant['trap']).toBe(0);
    // Less what the cryo tank boils off anyway.
    expect(boiledOff(start, ticks) - vessel.propellant['tank']!).toBeCloseTo(0.005, 9);
    expect(events.filter((event) => event.type === 'engineBurnout')).toHaveLength(1);
    expect(events.some((event) => event.type === 'trapFailed' || event.type === 'destroyed')).toBe(false);
    expect(engineStatus(vessel, assemblyOf(world)).burning).toBe(false);
  });

  it('and stops when the fuel runs dry first, with the antimatter left in the traps', () => {
    const start = ship('beam-core-drive', { tank: 0.002, trap: 0.005 });
    const { world, events } = run(start, 120, fire(0.5));
    const vessel = activeVessel(world)!;
    expect(vessel.propellant['tank']).toBe(0);
    expect(vessel.propellant['trap']).toBeCloseTo(0.003, 10);
    expect(events.filter((event) => event.type === 'engineBurnout')).toHaveLength(1);
    expect(engineStatus(vessel, assemblyOf(world)).burning).toBe(false);
  });

  it('a catalyzed fusion drive burns 10 mg of antimatter per tonne of fuel', () => {
    const start = ship('catalyzed-fusion-drive', { tank: 5000, trap: 0.005 });
    const { world } = run(start, 600, fire(0.1));
    const vessel = activeVessel(world)!;
    const fuelKg = boiledOff(start, 600) - vessel.propellant['tank']!;
    const antimatterKg = 0.005 - vessel.propellant['trap']!;
    expect(fuelKg).toBeGreaterThan(1);
    expect(antimatterKg / fuelKg).toBeCloseTo(1e-8, 14);
  });

  it('the stage readout gives a near-light exhaust its speed from rest, limited by the pool that runs dry first', () => {
    const world = ship('beam-core-drive', { tank: 1000, trap: 0.005 });
    const vessel = activeVessel(world)!;
    const stats = vesselStats(vessel.blueprint, sim.catalog, { gravityMS2: G0_MS2, propellant: vessel.propellant });
    const stage = stats.stages[0]!;
    // Only 5 g of fuel can burn with the 5 g of antimatter.
    expect(stage.propellantKg).toBeCloseTo(0.01, 12);
    const exhaustMS = sim.catalog.parts['beam-core-drive']!.engine!.ispVacS * G0_MS2;
    const expected = speedOfRapidity((exhaustMS / SPEED_OF_LIGHT_MS) * Math.log(stage.startMassKg / stage.endMassKg));
    expect(stage.vacuum.deltaVMS).toBeCloseTo(expected, 6);
    // With a full ship the readout stays under light speed, where v_e·ln(m₀/m₁) would not.
    const full = vesselStats(vessel.blueprint, sim.catalog, { gravityMS2: G0_MS2, propellant: { ...vessel.propellant, tank: 3_000_000, trap: 3_000_000 } });
    expect(full.stages[0]!.vacuum.deltaVMS).toBeLessThan(SPEED_OF_LIGHT_MS);
  });
});
