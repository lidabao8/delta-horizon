import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { findNextEvent } from '../orbit/events';
import { serializeSave, deserializeSave } from '../save/game';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { applyCommand, type Command } from './commands';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { nodeInfo } from './maneuverInfo';
import { groundClearanceM } from './rails';
import { findScenario } from './scenarios';
import { spawnInFlight } from './spawn';
import { activeVessel, findVessel, type WorldState } from './state';
import { tickWorld } from './warp';
import { upcomingEvents, vesselUpcoming } from './upcoming';

/** Milestone 7 step A8: upcoming events, and warp to another vessel's event from the tracking station. */

const sim = testSim();
const tuning = sim.catalog.tuning;

/** A vessel on its way to Lumen (flown), and a second one in low orbit. */
function twoFlights(): WorldState {
  const transfer = findScenario('transfer').build(sim, starterRocket());
  const cradle = getBody(sim.bodies, 'cradle');
  const radiusM = cradle.radiusM + 90_000;
  const speed = Math.sqrt(cradle.mu / radiusM) * (Math.sign(cradle.rotationRateRadS) || 1);
  return spawnInFlight(transfer, starterRocket(), 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: speed } }, Math.PI / 2, sim, true).world;
}

const run = (world: WorldState, ticks: number, script: (tick: number) => Command[] = () => [], each?: (world: WorldState) => void) => {
  let current = world;
  const events: SimEvent[] = [];
  for (let tick = 0; tick < ticks; tick += 1) {
    const result = tickWorld(current, script(tick), sim);
    current = result.world;
    events.push(...result.events);
    each?.(current);
  }
  return { world: current, events };
};
const leave = (world: WorldState) => applyCommand(world, { type: 'leaveFlight' }, sim).world;

describe('the upcoming events', () => {
  it("gives each vessel's next event from the shared finder, and its burn, sorted", () => {
    const world = twoFlights();
    // The traveler to Lumen is the first vessel; the flown one (spawned second) circles Cradle and gets the node.
    const flown = world.vessels[0]!;
    const planned = applyCommand(world, { type: 'setNode', timeS: world.timeS + 600, progradeMS: 5, radialMS: 0 }, sim).world;
    const list = upcomingEvents(planned.vessels, planned.timeS, sim);
    expect(list.map((event) => event.atS)).toEqual([...list.map((event) => event.atS)].sort((a, b) => a - b));
    const encounter = list.find((event) => event.vesselId === flown.id && event.kind !== 'burn')!;
    const { r, v } = vesselKinematics(flown, world.timeS, sim);
    const found = findNextEvent({ r, v }, getBody(sim.bodies, 'cradle'), world.timeS, sim.bodies, {
      clearanceM: groundClearanceM(flown, sim),
      searchOrbits: tuning.encounterSearchOrbits,
    }).event!;
    expect(encounter).toEqual({ vesselId: flown.id, kind: found.kind, atS: world.timeS + found.inS, bodyId: found.kind === 'soiEntry' ? found.childId : 'cradle' });
    const burn = list.find((event) => event.kind === 'burn')!;
    const info = nodeInfo(activeVessel(planned)!, planned.timeS, sim)!;
    expect(burn.atS).toBe(planned.timeS + (info.startInS ?? info.timeToNodeS));
  });

  it('lists nothing for debris or a landed vessel', () => {
    const world = twoFlights();
    const vessel = world.vessels[1]!;
    expect(vesselUpcoming({ ...vessel, isDebris: true }, world.timeS, sim)).toEqual([]);
    const pad = findScenario('pad').build(sim, starterRocket());
    expect(vesselUpcoming(activeVessel(pad)!, pad.timeS, sim)).toEqual([]);
  });

  it('reading the list every tick changes nothing in a rails warp', () => {
    const start = leave(twoFlights());
    const script = (tick: number): Command[] => (tick === 0 ? [{ type: 'setWarp', index: tuning.physicsWarpLevels.length + 2 }] : []);
    const plain = run(start, 400, script);
    const read = run(start, 400, script, (world) => void upcomingEvents(world.vessels, world.timeS, sim));
    expect(read.world).toEqual(plain.world);
    expect(read.events).toEqual(plain.events);
  });
});

describe('warp to another vessel\'s event, from the tracking station', () => {
  it("stops just before that vessel's change of sphere, which then goes on as before", () => {
    const start = leave(twoFlights());
    const traveler = start.vessels[0]!;
    const entry = vesselUpcoming(traveler, start.timeS, sim).find((event) => event.kind === 'soiEntry')!;
    expect(entry.bodyId).toBe('lumen');
    const { world, events } = run(start, 3000, (tick) => (tick === 0 ? [{ type: 'setWarpTarget', kind: 'event', vesselId: traveler.id, timeS: entry.atS }] : []));
    const stop = events.find((event) => event.type === 'warpStopped')!;
    expect(stop).toMatchObject({ reason: 'target', target: 'event', vesselId: traveler.id });
    expect(stop.timeS).toBeCloseTo(entry.atS - tuning.warpStopBeforeEventS, 6);
    expect(world.warpIndex).toBe(0);
    expect(findVessel(world, traveler.id)!.bodyId).toBe('cradle');
    // Rails warp then carries it into Lumen's sphere as it always did. (With nothing flown, a vessel on rails
    // changes sphere only during rails warp: at 1× it keeps to its old orbit until warp runs again.)
    const after = run(world, 10, (tick) => (tick === 0 ? [{ type: 'setWarp', index: tuning.physicsWarpLevels.length }] : [])).world;
    expect(findVessel(after, traveler.id)!.bodyId).toBe('lumen');
  });

  it("is not ended by another vessel's earlier event", () => {
    const start = leave(twoFlights());
    const traveler = start.vessels[0]!;
    const entry = vesselUpcoming(traveler, start.timeS, sim).find((event) => event.kind === 'soiEntry')!;
    const { events } = run(start, 3000, (tick) => (tick === 0 ? [{ type: 'setWarpTarget', kind: 'event', vesselId: traveler.id, timeS: entry.atS }] : []));
    expect(events.filter((event) => event.type === 'warpStopped')).toHaveLength(1);
  });

  it('is refused with a vessel flown, too soon to stop before, or after the vessel is lost', () => {
    const flying = twoFlights();
    const traveler = flying.vessels[0]!;
    const refusal = (world: WorldState, command: Command) => applyCommand(world, command, sim).events.find((event) => event.type === 'warpRefused');
    expect(refusal(flying, { type: 'setWarpTarget', kind: 'event', vesselId: traveler.id, timeS: flying.timeS + 1000 })).toMatchObject({ reason: 'flying' });
    const left = leave(flying);
    expect(refusal(left, { type: 'setWarpTarget', kind: 'event', vesselId: traveler.id, timeS: left.timeS + 5 })).toMatchObject({ reason: 'notAhead' });
    // A vessel whose orbit dips into the air: a time after it enters is refused; just before, allowed.
    const cradle = getBody(sim.bodies, 'cradle');
    const radiusM = cradle.radiusM + 90_000;
    const slow = Math.sqrt(cradle.mu / radiusM) * 0.95 * (Math.sign(cradle.rotationRateRadS) || 1);
    const dipping = leave(spawnInFlight(left, starterRocket(), 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: slow } }, Math.PI / 2, sim, true).world);
    const dipper = dipping.vessels.at(-1)!;
    const entry = vesselUpcoming(dipper, dipping.timeS, sim)[0]!;
    expect(entry.kind).toBe('atmosphereEntry');
    expect(refusal(dipping, { type: 'setWarpTarget', kind: 'event', vesselId: dipper.id, timeS: entry.atS + 100 })).toMatchObject({ reason: 'lostFirst' });
    expect(applyCommand(dipping, { type: 'setWarpTarget', kind: 'event', vesselId: dipper.id, timeS: entry.atS }, sim).world.warpTarget).toMatchObject({
      kind: 'event',
      timeS: entry.atS - tuning.warpStopBeforeEventS,
    });
  });

  it('survives a save and load with nothing flown, and is dropped once a vessel is flown', () => {
    const start = leave(twoFlights());
    const traveler = start.vessels[0]!;
    const entry = vesselUpcoming(traveler, start.timeS, sim).find((event) => event.kind === 'soiEntry')!;
    const aimed = applyCommand(start, { type: 'setWarpTarget', kind: 'event', vesselId: traveler.id, timeS: entry.atS }, sim).world;
    expect(aimed.warpTarget).toMatchObject({ kind: 'event', vesselId: traveler.id });
    const loaded = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world: aimed, revertToLaunch: null, revertToBuilder: null }, sim.catalog))), sim.catalog, 'test').world;
    expect(loaded.warpTarget).toEqual(aimed.warpTarget);
    const flown = run(aimed, 1, () => [{ type: 'switchVessel', vesselId: traveler.id }]).world;
    expect(flown.warpTarget).toBeNull();
  });
});
