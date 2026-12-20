import { describe, expect, it } from 'vitest';
import { deserializeSave, serializeSave } from '../save/game';
import { approach, type Approach } from '../testing/approach';
import { tanker, tug } from '../testing/docking';
import { simWithRootBody } from '../testing/sim';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { activeVessel, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';
import { splitVessel } from './split';
import { joinRecords } from './dock';

/** Milestone 7b step B4: two ports meeting slowly and straight dock. */

const sim = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
/**
 * The same without the soft pull between ports (2026-11-30), which nudges only the flown vessel and so adds momentum on purpose:
 * with it out, the step that docks shows the dock's own momentum balance.
 */
const { attractDistanceM: _range, attractAccelMS2: _pull, ...dockingWithoutPull } = sim.catalog.tuning.docking ?? {};
const noPull = { ...sim, catalog: { ...sim.catalog, tuning: { ...sim.catalog.tuning, docking: dockingWithoutPull } } } as typeof sim;
const BASE_Y = 7.4e6;
const noseToNose = (extra: Partial<Approach> = {}): Approach => ({ host: tug(), partner: tug({ name: 'Visitor' }), hostPort: 'port', partnerPort: 'port', ...extra });

function run(world: WorldState, steps: number, commands: (step: number) => Command[] = () => [], context = sim) {
  let current = world;
  const events: SimEvent[] = [];
  for (let i = 0; i < steps; i += 1) {
    const result = stepWorld(current, commands(i), context);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}
const docked = (events: readonly SimEvent[]) => events.filter((event) => event.type === 'docked');

/** Total linear momentum, and angular momentum about a fixed point beside the vessels. */
function totals(world: WorldState) {
  let px = 0;
  let py = 0;
  let l = 0;
  for (const vessel of world.vessels) {
    const props = massProps(vesselAssembly(vessel, sim.catalog), vessel.propellant);
    const { r, v } = vessel.motion as Extract<VesselState['motion'], { kind: 'physics' }>;
    px += props.massKg * v.x;
    py += props.massKg * v.y;
    l += props.massKg * (r.x * v.y - (r.y - BASE_Y) * v.x) + props.inertiaKgM2 * vessel.angularRateRadS;
  }
  return { px, py, l };
}

describe('capture', () => {
  it('two ports meeting at 0.3 m/s dock: one vessel, the flown one, momentum kept', () => {
    const start = approach(noPull, noseToNose({ hostRateRadS: 0.004, partnerRateRadS: -0.006 }));
    const { world, events } = run(start, 90, () => [], noPull);
    expect(docked(events)).toHaveLength(1);
    expect(world.vessels).toHaveLength(1);
    const vessel = activeVessel(world)!;
    expect(vessel.id).toBe(start.activeVesselId);
    expect(vessel.docked).toHaveLength(1);
    // Momentum just before and just after the dock.
    const at = docked(events)[0]!.timeS;
    const before = run(start, Math.round(at * 60) - 1, () => [], noPull).world;
    const after = run(before, 1, () => [], noPull).world;
    expect(after.vessels).toHaveLength(1);
    const b = totals(before);
    const a = totals(after);
    expect(a.px).toBeCloseTo(b.px, 6);
    expect(a.py).toBeCloseTo(b.py, 6);
    expect(a.l).toBeCloseTo(b.l, 6);
  });

  it('nose to nose joins the partner turned end for end; nose to tail the same way up', () => {
    const noseNose = activeVessel(run(approach(sim, noseToNose()), 90).world)!;
    expect(vesselAssembly(noseNose, sim.catalog).allParts.find((part) => part.instanceId === 'd1/capsule')!.reversed).toBe(true);
    const noseTail = activeVessel(run(approach(sim, { host: tug(), partner: tanker(), hostPort: 'port', partnerPort: 'port' }), 90).world)!;
    expect(noseTail.docked).toHaveLength(1);
    expect(vesselAssembly(noseTail, sim.catalog).allParts.find((part) => part.instanceId === 'd1/capsule')!.reversed).toBeUndefined();
  });

  it('side ports dock side by side', () => {
    const { world } = run(approach(sim, { host: tug({ sidePort: true }), partner: tug({ name: 'Visitor', sidePort: true }), hostPort: 'side-port', partnerPort: 'side-port' }), 90);
    expect(world.vessels).toHaveLength(1);
    expect(activeVessel(world)!.docked[0]).toMatchObject({ hostPortId: 'side-port', portId: 'side-port' });
  });

  it('at 0.8 m/s they do not dock: they meet and stop, and stay undocked for seconds', () => {
    const { world, events } = run(approach(sim, noseToNose({ closingMS: 0.8 })), 300);
    expect(docked(events)).toEqual([]);
    expect(world.vessels).toHaveLength(2);
  });

  it('stopped port on port, they dock once pushed together on RCS', () => {
    const stopped = run(approach(sim, noseToNose({ closingMS: 0.8 })), 120).world;
    expect(stopped.vessels).toHaveLength(2);
    const { events } = run(stopped, 120, (step) => (step === 0 ? [{ type: 'setTranslate', along: 1, across: 0 }] : []));
    expect(docked(events)).toHaveLength(1);
  });

  it('20° askew, or sliding sideways too fast, they do not dock', () => {
    expect(docked(run(approach(sim, noseToNose({ askewRad: (20 * Math.PI) / 180 })), 120).events)).toEqual([]);
    expect(docked(run(approach(sim, noseToNose({ closingMS: 0.1, slipMS: 0.6, gapM: 0.05 })), 30).events)).toEqual([]);
  });

  it('a stack port against a side port never docks: they collide', () => {
    const { world, events } = run(approach(sim, { host: tug({ sidePort: true }), partner: tug({ name: 'Visitor' }), hostPort: 'side-port', partnerPort: 'port' }), 120);
    expect(docked(events)).toEqual([]);
    expect(world.vessels).toHaveLength(2);
  });

  it('debris never docks, and with nothing flown nothing docks', () => {
    const start = approach(sim, noseToNose());
    const debris = { ...start, vessels: start.vessels.map((vessel, index) => (index === 0 ? { ...vessel, isDebris: true } : vessel)) };
    expect(docked(run(debris, 90).events)).toEqual([]);
    expect(docked(run({ ...start, activeVesselId: null }, 90).events)).toEqual([]);
  });

  it('is deterministic', () => {
    expect(run(approach(sim, noseToNose({ partnerRateRadS: 0.003 })), 90).world).toEqual(run(approach(sim, noseToNose({ partnerRateRadS: 0.003 })), 90).world);
  });

  it("a docked pair captured at its partner's port: assembles, saves, and undoing that dock gives back the vessel it arrived as", () => {
    // Two tugs dock side by side (the host flown); a newcomer then docks to the visitor's nose port, `d1/port`.
    const pair = run(approach(sim, { host: tug({ sidePort: true }), partner: tug({ name: 'Visitor', sidePort: true }), hostPort: 'side-port', partnerPort: 'side-port' }), 90).world;
    const pairVessel = { ...activeVessel(pair)!, id: 'vessel-77' };
    expect(pairVessel.docked).toHaveLength(1);
    const newcomerWorld = approach(sim, noseToNose({ host: tug({ name: 'Newcomer' }) }));
    const newcomer = activeVessel(newcomerWorld)!;
    const merged = joinRecords(newcomer, pairVessel, 'port', 'd1/port');
    expect(() => vesselAssembly(merged, sim.catalog)).not.toThrow();
    // Everything that arrived with the pair arrived under its lead, the pair's own id.
    expect(merged.docked.map((dock) => dock.lead)).toEqual(['vessel-77', 'vessel-77']);
    const world: WorldState = { ...newcomerWorld, vessels: [merged], activeVesselId: newcomer.id };
    const saved = JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, sim.catalog)));
    expect(deserializeSave(saved, sim.catalog, 'test').world).toEqual(world);
    // Undo the newcomer's dock: the group that leaves is the pair, under the pair's own id and name, still docked together.
    const dock = merged.docked.find((candidate) => candidate.hostPortId === 'port')!;
    const split = splitVessel(world, merged, { decouplerIds: [], undock: { hostPortId: 'port', portId: `${dock.dockId}/${dock.portId}` } }, [], sim);
    const leaving = split.pieces[1]!;
    expect(leaving.id).toBe('vessel-77');
    expect(leaving.name).toBe(pairVessel.name);
    expect(leaving.docked).toHaveLength(1);
  });
});
