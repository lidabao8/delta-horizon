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
import { fusionShare } from './fusionEngine';
import { stepFusionEngines } from './fusionIgnition';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from './state';
import { tickWorld } from './warp';

/** Milestone F step F3: fusion engines light, spool up, make power and go cold (at zero throttle too: no idling, 2026-12-04). */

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
  it('lights on throttle up, paying its ignition fuel but no charge (2026-12-12), then spools up over spoolS', () => {
    const start = ship();
    const { world, events } = run(start, 2, fire);
    const vessel = activeVessel(world)!;
    expect(events.filter((event) => event.type === 'fusionIgnited')).toHaveLength(1);
    expect(vessel.fusion?.['engine']?.status).toBe('hot');
    // The shipped fusion engines need no ignition charge.
    expect(fusion.ignitionJ).toBe(0);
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

  it('lights with flat batteries: no ignition charge is needed (2026-12-12)', () => {
    const start = ship(2, { chargeJ: 0 });
    const { world, events } = run(start, 5, fire);
    expect(events.filter((event) => event.type === 'fusionIgnitionRefused')).toHaveLength(0);
    expect(events.filter((event) => event.type === 'fusionIgnited')).toHaveLength(1);
    expect(activeVessel(world)!.fusion?.['engine']?.status).toBe('hot');
    expect(thrustOf(world)).toBeGreaterThan(0);
  });

  it('still refuses a part that asks for an ignition charge it cannot pay, and clears the refusal at zero throttle', () => {
    const { fusion: _lit, ...vessel } = activeVessel(run(ship(2, { chargeJ: 0 }), 1, fire).world)!;
    const assembly = vesselAssembly(vessel, sim.catalog);
    const charged = {
      ...assembly,
      allParts: assembly.allParts.map((part) =>
        part.instanceId === 'engine' ? { ...part, def: { ...part.def, engine: { ...part.def.engine!, fusion: { ...fusion, ignitionJ: 1_000_000 } } } } : part,
      ),
    };
    const first = stepFusionEngines({ ...vessel, chargeJ: 0 }, charged, 0);
    expect(first.events).toMatchObject([{ type: 'fusionIgnitionRefused', partId: 'engine', reason: 'charge' }]);
    expect(first.vessel.fusion?.['engine']).toEqual({ status: 'refused', reason: 'charge' });
    expect(stepFusionEngines({ ...first.vessel, throttle: 0 }, charged, FIXED_DT_S).vessel.fusion).toBeUndefined();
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

  it('goes cold at zero throttle, as if switched off: no idling fuel and no power', () => {
    const start = ship(2, { chargeJ: 500_000 });
    const hot: WorldState = { ...start, vessels: [{ ...start.vessels[0]!, throttle: 0, fusion: { engine: { status: 'hot', litAtS: -100, share: 1 } } }] };
    const stage = (tick: number): Command[] => (tick === 0 ? [{ type: 'stage' }] : []);
    const cold = run(start, 60, stage);
    const idle = run(hot, 60, stage);
    expect(idle.events.find((event) => event.type === 'fusionShutDown')).toMatchObject({ reason: 'throttle' });
    expect(activeVessel(idle.world)!.fusion).toBeUndefined();
    expect(activeVessel(idle.world)!.propellant).toEqual(activeVessel(cold.world)!.propellant);
    expect(activeVessel(idle.world)!.chargeJ).toBeCloseTo(activeVessel(cold.world)!.chargeJ!, 6);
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
