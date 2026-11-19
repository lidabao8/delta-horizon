import { describe, expect, it } from 'vitest';
import { parseBlueprint, type Blueprint } from '../data/blueprintSchema';
import { deserializeSave, serializeSave } from '../save/game';
import { LOW_ORBIT, tug } from '../testing/docking';
import { simWithRootBody } from '../testing/sim';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import { applyCommand } from './commands';
import type { SimContext } from './context';
import { joinRecords } from './dock';
import { vesselKinematics } from './kinematics';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, findVessel, type VesselState, type WorldState } from './state';
import { decouplerPushes, splitVessel } from './split';

/** Milestone 7b step B2b: the splitter, and staging a docked vessel. */

const sim: SimContext = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });

/** A middle craft: a port on top of its capsule, a tank, a decoupler, a second tank and a port at the bottom. */
const middle = (): Blueprint =>
  parseBlueprint(
    {
      formatVersion: 4,
      name: 'Middle',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'top-port', partId: 'docking-port', attachedTo: { instanceId: 'capsule', node: 'top' } },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'decoupler', partId: 'decoupler', attachedTo: { instanceId: 'tank', node: 'bottom' } },
        { id: 'tank2', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 }, attachedTo: { instanceId: 'decoupler', node: 'bottom' } },
        { id: 'bottom-port', partId: 'docking-port', attachedTo: { instanceId: 'tank2', node: 'bottom' } },
      ],
    },
    'middle',
  );

/** A tug whose engine hangs below a decoupler. */
const tugWithDecoupler = (): Blueprint =>
  parseBlueprint(
    {
      formatVersion: 4,
      name: 'Split tug',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'port', partId: 'docking-port', attachedTo: { instanceId: 'capsule', node: 'top' } },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'decoupler', partId: 'decoupler', attachedTo: { instanceId: 'tank', node: 'bottom' } },
        { id: 'engine', partId: 'engine-l', attachedTo: { instanceId: 'decoupler', node: 'bottom' } },
      ],
    },
    'split tug',
  );

/** Spawns designs side by side in one world (the last is flown) and returns the world and the vessels in order. */
function spawn(designs: readonly Blueprint[]): { world: WorldState; vessels: VesselState[] } {
  let world = emptyWorld();
  for (const design of designs) world = spawnInFlight(world, design, 'cradle', LOW_ORBIT, Math.PI / 2, sim).world;
  return { world, vessels: [...world.vessels] };
}

/** The flown vessel replaced by `vessel`, turning a little, the other spawned vessels gone. */
function flying(world: WorldState, vessel: VesselState): WorldState {
  return { ...world, vessels: [{ ...vessel, angularRateRadS: 0.05, motion: { kind: 'physics', r: LOW_ORBIT.r, v: LOW_ORBIT.v } }], activeVesselId: vessel.id };
}

/** Every part of every vessel: its catalog part, its world position and velocity, sorted, for comparing before and after. */
function partsInWorld(world: WorldState) {
  const parts: { partId: string; x: number; y: number; vx: number; vy: number; mass: number }[] = [];
  for (const vessel of world.vessels) {
    const assembly = vesselAssembly(vessel, sim.catalog);
    const props = massProps(assembly, vessel.propellant);
    const { r, v, angleRad, angularRateRadS } = vesselKinematics(vessel, world.timeS, sim);
    const axis = { x: Math.cos(angleRad), y: Math.sin(angleRad) };
    const left = { x: -axis.y, y: axis.x };
    for (const part of assembly.allParts) {
      const along = part.centreM - props.comM;
      const across = part.acrossM - props.comAcrossM;
      const ox = axis.x * along + left.x * across;
      const oy = axis.y * along + left.y * across;
      const mass = part.dryMassKg + (part.propellantCapacityKg > 0 ? (vessel.propellant[part.instanceId] ?? 0) : 0);
      parts.push({ partId: part.def.id, x: r.x + ox, y: r.y + oy, vx: v.x - angularRateRadS * oy, vy: v.y + angularRateRadS * ox, mass });
    }
  }
  return parts.sort((a, b) => a.partId.localeCompare(b.partId) || a.x - b.x || a.y - b.y);
}

const momentum = (world: WorldState) =>
  world.vessels.reduce(
    (sum, vessel) => {
      const { v } = vesselKinematics(vessel, world.timeS, sim);
      const m = massProps(vesselAssembly(vessel, sim.catalog), vessel.propellant).massKg;
      return { x: sum.x + m * v.x, y: sum.y + m * v.y };
    },
    { x: 0, y: 0 },
  );

/** The parts are where they were, each piece placed (and turned) right. Velocities may differ by the pushes only. */
function expectSamePlaces(before: WorldState, after: WorldState) {
  const a = partsInWorld(before);
  const b = partsInWorld(after);
  expect(b.map((part) => part.partId)).toEqual(a.map((part) => part.partId));
  b.forEach((part, index) => {
    expect(part.x).toBeCloseTo(a[index]!.x, 6);
    expect(part.y).toBeCloseTo(a[index]!.y, 6);
  });
}

describe('splitting a docked vessel', () => {
  it('a chain of three cut in the middle: two vessels, the parts where they were, momentum kept', () => {
    // Host tug ← middle (by its bottom port) ← a second tug, turned, on the middle's top port.
    const { world, vessels } = spawn([tug({ name: 'Far tug' }), middle(), tug()]);
    const [far, mid, host] = vessels as [VesselState, VesselState, VesselState];
    const merged = joinRecords(joinRecords(host, mid, 'port', 'bottom-port'), far, 'd1/top-port', 'port');
    expect(merged.docked.map((dock) => [dock.dockId, dock.hostPortId, dock.portId])).toEqual([
      ['d1', 'port', 'bottom-port'],
      ['d2', 'd1/top-port', 'port'],
    ]);
    const before = flying(world, merged);
    const ids = ['d1/decoupler'];
    const split = splitVessel(before, activeVessel(before)!, { decouplerIds: ids }, decouplerPushes(activeVessel(before)!, ids, sim), sim);
    expect(split.pieces).toHaveLength(2);
    const [kept, away] = split.pieces as [VesselState, VesselState];
    // The flown tug keeps the middle's lower piece; the middle (by its identity) leaves with the far tug docked to it.
    expect(kept.id).toBe(host.id);
    expect(kept.docked.map((dock) => dock.partner.blueprint.parts.map((part) => part.id))).toEqual([['decoupler', 'tank2', 'bottom-port']]);
    expect(away.id).toBe(mid.id);
    expect(away.name).toBe(mid.name);
    expect(away.docked.map((dock) => [dock.hostPortId, dock.partner.id])).toEqual([['top-port', far.id]]);
    expectSamePlaces(before, split.world);
    const p0 = momentum(before);
    const p1 = momentum(split.world);
    expect(p1.x).toBeCloseTo(p0.x, 6);
    expect(p1.y).toBeCloseTo(p0.y, 6);
    // The decoupler pushed the pieces apart.
    const separating = (vesselKinematics(away, 0, sim).v.y - vesselKinematics(kept, 0, sim).v.y) * Math.sign(away.motion.kind === 'physics' ? away.motion.r.y - (kept.motion.kind === 'physics' ? kept.motion.r.y : 0) : 1);
    expect(separating).not.toBe(0);
  });

  it('a piece whose root was turned is turned end for end as a vessel of its own', () => {
    // Host tug nose to nose with a tug whose engine hangs below a decoupler: firing it drops the turned engine.
    const { world, vessels } = spawn([tugWithDecoupler(), tug()]);
    const [other, host] = vessels as [VesselState, VesselState];
    const before = flying(world, joinRecords(host, other, 'port', 'port'));
    const vessel = activeVessel(before)!;
    const ids = ['d1/decoupler'];
    const split = splitVessel(before, vessel, { decouplerIds: ids }, decouplerPushes(vessel, ids, sim), sim);
    const dropped = split.pieces[1]!;
    expect(dropped.isDebris).toBe(true);
    expect(dropped.angleRad).toBeCloseTo(vessel.angleRad + Math.PI, 12);
    expectSamePlaces(before, split.world);
  });

  it('a partner left rooted at a decoupler saves and loads', () => {
    const { world, vessels } = spawn([middle(), tug()]);
    const [mid, host] = vessels as [VesselState, VesselState];
    const before = flying(world, joinRecords(host, mid, 'port', 'bottom-port'));
    const vessel = activeVessel(before)!;
    const split = splitVessel(before, vessel, { decouplerIds: ['d1/decoupler'] }, decouplerPushes(vessel, ['d1/decoupler'], sim), sim);
    const kept = split.pieces[0]!;
    expect(kept.docked[0]!.partner.blueprint.parts[0]!.attachedTo).toBeNull();
    expect(kept.docked[0]!.partner.blueprint.parts[0]!.id).toBe('decoupler');
    const saved = JSON.parse(JSON.stringify(serializeSave({ world: split.world, revertToLaunch: null, revertToBuilder: null }, sim.catalog)));
    expect(deserializeSave(saved, sim.catalog, 'test').world).toEqual(split.world);
  });

  it('the player stays with the capsule they control from: its piece is flown, the control part renamed or back to null', () => {
    // Host with two partners: d1 (a middle craft, by its bottom port) and d2 (a tug on the middle's top port).
    const { world, vessels } = spawn([tug({ name: 'Far tug' }), middle(), tug()]);
    const [far, mid, host] = vessels as [VesselState, VesselState, VesselState];
    const merged = joinRecords(joinRecords(host, mid, 'port', 'bottom-port'), far, 'd1/top-port', 'port');
    // Controlled from the middle's capsule, which leaves with its upper piece: that piece is now flown, from its own capsule.
    const fromMiddle = flying(world, { ...merged, controlPartId: 'd1/capsule' });
    const one = splitVessel(fromMiddle, activeVessel(fromMiddle)!, { decouplerIds: ['d1/decoupler'] }, [], sim);
    expect(one.pieces[0]!.id).toBe(mid.id);
    expect(one.world.activeVesselId).toBe(mid.id);
    expect(one.pieces[0]!.controlPartId).toBeNull();
    // The host's half is left at rest, its controls zero.
    expect(findVessel(one.world, host.id)!.throttle).toBe(0);
    // Controlled from the far tug's capsule: the middle's group is flown, controlled from the far tug, now its d1.
    const fromFar = flying(world, { ...merged, controlPartId: 'd2/capsule' });
    const two = splitVessel(fromFar, activeVessel(fromFar)!, { decouplerIds: ['d1/decoupler'] }, [], sim);
    expect(two.pieces[0]!.id).toBe(mid.id);
    expect(two.pieces[0]!.controlPartId).toBe('d1/capsule');
    // With no control part, the host's half stays flown.
    const fromHost = flying(world, merged);
    expect(splitVessel(fromHost, activeVessel(fromHost)!, { decouplerIds: ['d1/decoupler'] }, [], sim).pieces[0]!.id).toBe(host.id);
  });
});

describe('staging a docked vessel', () => {
  it("fires the vessel's own stages first, then the partner's, each by its own counter", () => {
    const { world, vessels } = spawn([tugWithDecoupler(), tug()]);
    const [other, host] = vessels as [VesselState, VesselState];
    let current = flying(world, { ...joinRecords(host, other, 'port', 'port') });
    const press = () => {
      const result = applyCommand(current, { type: 'stage' }, sim);
      current = result.world;
      return result.events.map((event) => event.type);
    };
    // The host's one stage: its engine.
    expect(press()).toEqual(['engineIgnited']);
    expect(activeVessel(current)!.nextStage).toBe(1);
    expect(activeVessel(current)!.docked[0]!.partner.nextStage).toBe(0);
    // Then the partner's first stage (its engine), then its decoupler.
    const partnerStages = [press(), press()];
    expect(partnerStages.flat()).toEqual(expect.arrayContaining(['engineIgnited', 'stageSeparated']));
    expect(current.vessels).toHaveLength(2);
    expect(findVessel(current, host.id)!.docked).toHaveLength(1);
  });
});
