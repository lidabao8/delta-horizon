import { describe, expect, it } from 'vitest';
import { parseBlueprint, type Blueprint } from '../data/blueprintSchema';
import { boosterRocket } from '../testing/designs';
import { dockedByHand, tanker, tug } from '../testing/docking';
import { testSim } from '../testing/sim';
import { activeVessel } from '../world/state';
import { assemble } from './assemble';
import { dragProfile } from './drag';
import { contactShape, massProps } from './massProps';
import { dockRefusal, vesselAssembly } from './merged';
import { openPorts, portFacing } from './ports';

/** Milestone 7b step B2a: the merged shape of docked vessels. */

const sim = testSim();
const catalog = sim.catalog;
const part = (assembly: ReturnType<typeof assemble>, id: string) => assembly.allParts.find((candidate) => candidate.instanceId === id)!;

/** The booster rocket with a side docking port on its core tank's left, above the boosters. */
const boostersWithSidePort = (): Blueprint =>
  parseBlueprint(
    {
      ...boosterRocket(),
      parts: [...boosterRocket().parts, { id: 'side-port', partId: 'side-docking-port', attachedTo: { instanceId: 'core', node: 'left', alongM: 0.6 } }],
    },
    'boosters with a side port',
  );

describe('the merged shape of docked vessels', () => {
  it('is the very assembly of the blueprint when nothing is docked', () => {
    const vessel = { blueprint: tug(), docked: [] };
    expect(vesselAssembly(vessel, catalog)).toBe(assemble(vessel.blueprint, catalog));
  });

  it('nose to tail: the partner sits on top the same way up, its port face on the host port face', () => {
    const vessel = activeVessel(dockedByHand(sim, tug(), tanker()))!;
    const merged = vesselAssembly(vessel, catalog);
    const host = assemble(tug(), catalog);
    const partner = assemble(tanker(), catalog);
    expect(merged.allParts).toHaveLength(host.allParts.length + partner.allParts.length);
    const hostPort = part(merged, 'port');
    const partnerPort = part(merged, 'd1/port');
    expect(partnerPort.reversed).toBeUndefined();
    // The tanker's port (facing down) rests on the tug's port (facing up).
    expect(partnerPort.bottomM).toBeCloseTo(hostPort.bottomM + hostPort.heightM, 12);
    expect(part(merged, 'd1/capsule').centreM).toBeGreaterThan(part(merged, 'd1/tank').centreM);
    expect(merged.docks).toEqual([{ hostPortId: 'port', portId: 'd1/port' }]);
    // Mass properties: the masses add, and the center of mass is the mass-weighted mean of the two.
    const props = massProps(merged, vessel.propellant);
    const own = massProps(host, Object.fromEntries(Object.entries(vessel.propellant).filter(([id]) => !id.includes('/'))));
    const theirs = massProps(partner, { tank: vessel.propellant['d1/tank']! });
    expect(props.massKg).toBeCloseTo(own.massKg + theirs.massKg, 9);
    const offset = part(merged, 'd1/capsule').centreM - part(partner, 'capsule').centreM;
    expect(props.comM).toBeCloseTo((own.massKg * own.comM + theirs.massKg * (theirs.comM + offset)) / (own.massKg + theirs.massKg), 9);
    // The docked ports are not open any more; the tug has no other.
    expect(openPorts(merged)).toEqual([]);
  });

  it('nose to nose: the partner is turned end for end, its parts marked reversed', () => {
    const vessel = activeVessel(dockedByHand(sim, tug(), tug({ name: 'Other tug' })))!;
    const merged = vesselAssembly(vessel, catalog);
    const hostPort = part(merged, 'port');
    const partnerPort = part(merged, 'd1/port');
    expect(partnerPort.reversed).toBe(true);
    expect(partnerPort.bottomM).toBeCloseTo(hostPort.bottomM + hostPort.heightM, 12);
    // Its engine is now at the very top, above its capsule, and its RCS blocks have swapped sides.
    expect(part(merged, 'd1/engine').centreM).toBeGreaterThan(part(merged, 'd1/capsule').centreM);
    expect(part(merged, 'd1/rcs-l').acrossM).toBeCloseTo(-part(merged, 'rcs-l').acrossM, 12);
    // Nose-first drag meets the turned partner's tail end: its engine's bottom face leads.
    const drag = dragProfile(merged);
    expect(drag.noseFirstM2).toBeCloseTo(drag.tailFirstM2, 12);
    // Its column's contact rectangle runs from its port up to its engine, its engine the part on the far end.
    const shape = contactShape(merged, massProps(merged, vessel.propellant));
    expect(shape.length).toBe(contactShape(assemble(tug(), catalog), massProps(assemble(tug(), catalog), {})).length * 2);
  });

  it('side by side: two side ports face to face, the partner turned and beside the host', () => {
    const vessel = activeVessel(dockedByHand(sim, tug({ sidePort: true }), tug({ name: 'Other tug', sidePort: true }), { hostPortId: 'side-port', portId: 'side-port' }))!;
    const merged = vesselAssembly(vessel, catalog);
    const hostPort = part(merged, 'side-port');
    const partnerPort = part(merged, 'd1/side-port');
    expect(portFacing(merged, hostPort)).toBe('left');
    expect(portFacing(merged, partnerPort)).toBe('right');
    expect(partnerPort.acrossM - partnerPort.diameterM / 2).toBeCloseTo(hostPort.acrossM + hostPort.diameterM / 2, 12);
    expect(partnerPort.centreM).toBeCloseTo(hostPort.centreM, 12);
    expect(part(merged, 'd1/capsule').acrossM).toBeGreaterThan(hostPort.acrossM);
  });

  it('side by side with a partner that has side columns of its own', () => {
    const vessel = activeVessel(
      dockedByHand(sim, tug({ sidePort: true }), boostersWithSidePort(), { hostPortId: 'side-port', portId: 'side-port' }),
    )!;
    const merged = vesselAssembly(vessel, catalog);
    const partner = assemble(boostersWithSidePort(), catalog);
    expect(merged.columns.length).toBe(assemble(tug({ sidePort: true }), catalog).columns.length + partner.columns.length);
    // The partner's boosters keep their place relative to its core.
    const gap = (assembly: typeof merged, a: string, b: string) => part(assembly, a).acrossM - part(assembly, b).acrossM;
    expect(Math.abs(gap(merged, 'd1/bt-l', 'd1/core'))).toBeCloseTo(Math.abs(gap(partner, 'bt-l', 'core')), 12);
    const props = massProps(merged, vessel.propellant);
    expect(props.massKg).toBeGreaterThan(massProps(partner, {}).massKg);
  });

  it('refuses a stack port against a side port', () => {
    const vessel = activeVessel(dockedByHand(sim, tug({ sidePort: true }), tanker(), { hostPortId: 'side-port', portId: 'port' }))!;
    expect(dockRefusal(vessel, catalog)).toMatch(/a stack port and a side port cannot dock/);
    expect(() => vesselAssembly(vessel, catalog)).toThrow();
  });
});
