import { describe, expect, it } from 'vitest';
import { parseBlueprint } from '../data/blueprintSchema';
import { deserializeSave, serializeSave } from '../save/game';
import { approach, type Approach } from '../testing/approach';
import { tug } from '../testing/docking';
import { simWithRootBody } from '../testing/sim';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import { engineLit } from './advanceVessel';
import { applyCommand, type Command } from './commands';
import type { SimEvent } from './events';
import { activeVessel, findVessel, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';

/** Milestone 7b step B5: undocking. */

const sim = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
const BASE_Y = 7.4e6;
const noseToNose = (extra: Partial<Approach> = {}): Approach => ({ host: tug(), partner: tug({ name: 'Visitor' }), hostPort: 'port', partnerPort: 'port', ...extra });

function run(world: WorldState, steps: number, commands: (step: number) => Command[] = () => []) {
  let current = world;
  const events: SimEvent[] = [];
  for (let i = 0; i < steps; i += 1) {
    const result = stepWorld(current, commands(i), sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}
/** Steps until the two have docked. */
function dock(start: WorldState): WorldState {
  let current = start;
  for (let i = 0; i < 600 && current.vessels.length > 1; i += 1) current = stepWorld(current, [], sim).world;
  expect(current.vessels).toHaveLength(1);
  return current;
}
const undock = (world: WorldState, portId = 'port') => applyCommand(world, { type: 'undock', portId }, sim);
const physics = (vessel: VesselState) => vessel.motion as Extract<VesselState['motion'], { kind: 'physics' }>;
/** A vessel's record without where it is and how it moves. */
const record = (vessel: VesselState) => {
  const { motion: _m, angleRad: _a, angularRateRadS: _r, sasHoldAngleRad: _h, ...rest } = vessel;
  return rest;
};
function totals(world: WorldState) {
  let px = 0;
  let py = 0;
  let l = 0;
  for (const vessel of world.vessels) {
    const props = massProps(vesselAssembly(vessel, sim.catalog), vessel.propellant);
    const { r, v } = physics(vessel);
    px += props.massKg * v.x;
    py += props.massKg * v.y;
    l += props.massKg * (r.x * v.y - (r.y - BASE_Y) * v.x) + props.inertiaKgM2 * vessel.angularRateRadS;
  }
  return { px, py, l };
}

describe('undocking', () => {
  it('gives each vessel back exactly what it had when nothing fired, drained or was pumped', () => {
    const start = approach(sim, noseToNose());
    const [visitor, host] = start.vessels as [VesselState, VesselState];
    const docked = dock(start);
    const { world, events } = undock(docked);
    expect(events).toEqual([expect.objectContaining({ type: 'undocked', vesselId: host.id, partnerId: visitor.id, partnerName: 'Visitor' })]);
    expect(world.vessels).toHaveLength(2);
    expect(record(findVessel(world, host.id)!)).toEqual(record(host));
    expect(record(findVessel(world, visitor.id)!)).toEqual(record(visitor));
    // The flown vessel keeps the direction it held.
    expect(findVessel(world, host.id)!.sasHoldAngleRad).toBe(activeVessel(docked)!.sasHoldAngleRad);
    expect(world.activeVesselId).toBe(host.id);
  });

  it('keeps linear and angular momentum, and pushes them apart; the next steps neither dock nor collide', () => {
    const start = approach(sim, { host: tug({ sidePort: true }), partner: tug({ name: 'Visitor', sidePort: true }), hostPort: 'side-port', partnerPort: 'side-port', hostRateRadS: 0.003, partnerRateRadS: -0.002 });
    const docked = dock(start);
    const { world } = undock(docked, 'side-port');
    const before = totals(docked);
    const after = totals(world);
    expect(after.px).toBeCloseTo(before.px, 6);
    expect(after.py).toBeCloseTo(before.py, 6);
    expect(after.l).toBeCloseTo(before.l, 6);
    const gap = (w: WorldState) => {
      const [a, b] = w.vessels as [VesselState, VesselState];
      return Math.hypot(physics(a).r.x - physics(b).r.x, physics(a).r.y - physics(b).r.y);
    };
    const later = run(world, 60);
    expect(later.events.filter((event) => event.type === 'docked')).toEqual([]);
    // About 0.4 m/s apart at the faces: a second later they are about 0.4 m farther.
    expect(gap(later.world) - gap(world)).toBeGreaterThan(0.3);
    expect(gap(later.world) - gap(world)).toBeLessThan(0.5);
  });

  it('is refused while an engine or RCS fires, and for a port that is not docked', () => {
    const docked = dock(approach(sim, noseToNose()));
    const firing = stepWorld(docked, [{ type: 'setTranslate', along: 1, across: 0 }], sim).world;
    expect(undock(firing).world).toBe(firing);
    expect(undock(docked, 'tank').world).toBe(docked);
  });

  it("a partner's stage fired while docked: it comes back with its counter moved on and its engine still lit", () => {
    const docked = dock(approach(sim, noseToNose()));
    // Space: the host's stage (its engine), then the partner's.
    const staged = applyCommand(applyCommand(docked, { type: 'stage' }, sim).world, { type: 'stage' }, sim).world;
    const { world } = undock(staged);
    const visitor = world.vessels.find((vessel) => vessel.id !== world.activeVesselId)!;
    expect(visitor.nextStage).toBe(1);
    const engine = vesselAssembly(visitor, sim.catalog).allParts.find((part) => part.instanceId === 'engine')!;
    expect(engineLit(visitor, engine)).toBe(true);
  });

  it('a partner whose parachute was armed does not come back with it stowed', () => {
    const withChute = parseBlueprint(
      { ...tug({ name: 'Chuted' }), parts: [...tug({ name: 'Chuted' }).parts, { id: 'chute', partId: 'parachute', attachedTo: { instanceId: 'engine', node: 'bottom' } }] },
      'chuted tug',
    );
    const start = approach(sim, noseToNose({ partner: withChute }));
    const armed = { ...start, vessels: start.vessels.map((vessel, index) => (index === 0 ? { ...vessel, nextStage: 99, parachute: { status: 'armed' as const } } : vessel)) };
    const docked = dock(armed);
    expect(activeVessel(docked)!.parachute.status).toBe('stowed');
    const { world } = undock(docked);
    const visitor = world.vessels.find((vessel) => vessel.id !== world.activeVesselId)!;
    expect(visitor.parachute.status).toBe('armed');
    expect(activeVessel(world)!.parachute.status).toBe('stowed');
  });

  it('a save made while docked loads and undocks the same', () => {
    const docked = dock(approach(sim, noseToNose({ partnerRateRadS: 0.004 })));
    const loaded = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world: docked, revertToLaunch: null, revertToBuilder: null }, sim.catalog))), sim.catalog, 'test').world;
    expect(undock(loaded).world).toEqual(undock(docked).world);
  });
});
