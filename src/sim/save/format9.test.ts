import { describe, expect, it } from 'vitest';
import { tanker, tug } from '../testing/docking';
import { testSim } from '../testing/sim';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld, type DockedPartner, type PartnerState, type VesselState, type WorldState } from '../world/state';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/** Milestone 7b step B1: save format 9, docked partners and the control part. */

const sim = testSim();

/** What a vessel keeps of its own as a docked partner. */
function asPartner(vessel: VesselState): PartnerState {
  const { propellant: _p, bodyId: _b, motion: _m, angleRad: _a, angularRateRadS: _r, throttle: _t, steer: _s, translate: _tr, legs: _l, parachute: _c, ...rest } = vessel;
  return rest;
}

/** A tug with a tanker docked nose to tail, stored as format 9 stores it (the merged shape comes in B2a). */
function dockedPair(): WorldState {
  const orbit = { r: { x: 0, y: 7.4e6 }, v: { x: -2300, y: 0 } };
  const first = spawnInFlight(emptyWorld(), tanker(), 'cradle', orbit, 0, sim, false).world;
  const both = spawnInFlight(first, tug(), 'cradle', orbit, 0, sim, true).world;
  const tankerVessel = both.vessels[0]!;
  const tugVessel = both.vessels[1]!;
  const dock: DockedPartner = { dockId: 'd1', hostPortId: 'port', portId: 'port', partner: asPartner(tankerVessel), lead: tankerVessel.id };
  const host: VesselState = {
    ...tugVessel,
    propellant: { ...tugVessel.propellant, 'd1/tank': tankerVessel.propellant['tank']! / 2 },
    docked: [dock],
    controlPartId: 'd1/capsule',
  };
  return { ...both, vessels: [host] };
}

const roundTrip = (world: WorldState) =>
  deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, sim.catalog))), sim.catalog, 'test').world;
const withDock = (world: WorldState, change: (dock: DockedPartner) => DockedPartner): WorldState => ({
  ...world,
  vessels: world.vessels.map((vessel) => ({ ...vessel, docked: vessel.docked.map(change) })),
});
const load = (world: WorldState) => () => roundTrip(world);

describe('save format 9', () => {
  it('a vessel with nothing docked saves its new fields empty, controlled from its own capsule', () => {
    const world = spawnInFlight(emptyWorld(), tug(), 'cradle', { r: { x: 0, y: 7.4e6 }, v: { x: -2300, y: 0 } }, 0, sim).world;
    const saved = serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, sim.catalog);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(saved.world.vessels[0]).toMatchObject({ docked: [], controlPartId: null, disabledEngines: [] });
    expect(roundTrip(world)).toEqual(world);
  });

  it('round-trips a docked pair exactly, partner, prefixed propellant and control part included', () => {
    const world = dockedPair();
    expect(roundTrip(world)).toEqual(world);
  });

  it('round-trips a partner that has a partner of its own, and refuses a port used by two docks', () => {
    const world = dockedPair();
    const host = world.vessels[0]!;
    // The partner is a tug with a side port, docked by its nose port; a second such tug is docked side port to side port.
    const orbit = { r: { x: 0, y: 7.4e6 }, v: { x: -2300, y: 0 } };
    const spawned = spawnInFlight(spawnInFlight(emptyWorld(), tug({ sidePort: true }), 'cradle', orbit, 0, sim).world, tug({ sidePort: true }), 'cradle', orbit, 0, sim).world;
    const [middle, end] = spawned.vessels as [VesselState, VesselState];
    const inner: DockedPartner = { dockId: 'd1', hostPortId: 'side-port', portId: 'side-port', partner: asPartner(end), lead: end.id };
    const outer: DockedPartner = { dockId: 'd1', hostPortId: 'port', portId: 'port', partner: { ...asPartner(middle), docked: [inner] }, lead: middle.id };
    const nested = { ...world, vessels: [{ ...host, docked: [outer], propellant: { ...host.propellant, 'd1/tank': 100, 'd1/d1/tank': 10 } }] };
    // A stack port cannot dock to a side port.
    const crosswise = { ...nested, vessels: [{ ...nested.vessels[0]!, docked: [{ ...outer, partner: { ...outer.partner, docked: [{ ...inner, portId: 'port' }] } }] }] };
    expect(() => roundTrip(crosswise)).toThrow(/a stack port and a side port cannot dock/);
    expect(roundTrip(nested)).toEqual(nested);
    // The middle tug's nose port is taken by the outer dock: a partner of its own may not use it too.
    const twice = { ...nested, vessels: [{ ...nested.vessels[0]!, docked: [{ ...outer, partner: { ...outer.partner, docked: [{ ...inner, hostPortId: 'port' }] } }] }] };
    expect(() => roundTrip(twice)).toThrow(/port "port" is used twice/);
  });

  it('refuses a dock whose ports are not ports, a repeated dock id, a separator in a part id, and stray propellant', () => {
    const world = dockedPair();
    expect(load(withDock(world, (dock) => ({ ...dock, hostPortId: 'tank' })))).toThrow(/hostPortId: "tank" is not a docking port/);
    expect(load(withDock(world, (dock) => ({ ...dock, portId: 'capsule' })))).toThrow(/portId: "capsule" is not a docking port/);
    expect(load(withDock(world, (dock) => ({ ...dock, dockId: 'x1' })))).toThrow();
    const twice = { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, docked: [vessel.docked[0]!, vessel.docked[0]!] })) };
    expect(load(twice)).toThrow(/used twice/);
    const slash = withDock(world, (dock) => ({
      ...dock,
      partner: {
        ...dock.partner,
        blueprint: {
          ...dock.partner.blueprint,
          parts: dock.partner.blueprint.parts.map((part) => ({
            ...part,
            id: part.id === 'capsule' ? 'cap/sule' : part.id,
            attachedTo: part.attachedTo?.instanceId === 'capsule' ? { ...part.attachedTo, instanceId: 'cap/sule' } : part.attachedTo,
          })),
        },
      },
    }));
    expect(load(slash)).toThrow(/may not contain/);
    const stray = { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, propellant: { ...vessel.propellant, 'd2/tank': 5 } })) };
    expect(load(stray)).toThrow(/"d2\/tank" is not a tank of a docked partner/);
  });
});
