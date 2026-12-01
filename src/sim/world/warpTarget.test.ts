import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getBody } from '../bodies/system';
import { elementsFromState, timeToApoapsis } from '../orbit/elements';
import { deserializeSave, savedWarp, serializeSave } from '../save/game';
import { starterRocket } from '../testing/catalog';
import { golden, normalise, record, warpIndexOf } from '../testing/golden';
import { capsuleOnly, testSim } from '../testing/sim';
import type { SimContext } from './context';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { findScenario } from './scenarios';
import { spawnInFlight, spawnOnPad } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

/** Milestone 4 step B3: warp to a point. */

const sim = testSim();
const tuning = sim.catalog.tuning;
const cradle = getBody(sim.bodies, 'cradle');

/** Ticks until `done` says so (or a limit), collecting events. */
function run(world: WorldState, first: Command[], done: (events: readonly SimEvent[], world: WorldState) => boolean, context: SimContext = sim) {
  const events: SimEvent[] = [];
  let current = world;
  for (let tick = 0; tick < 20_000; tick += 1) {
    const result = tickWorld(current, tick === 0 ? first : [], context);
    current = result.world;
    events.push(...result.events);
    if (done(result.events, current)) break;
  }
  return { world: current, events };
}
const stopped = (events: readonly SimEvent[]) => events.some((event) => event.type === 'warpStopped');
const stopOf = (events: readonly SimEvent[]) => events.find((event) => event.type === 'warpStopped') as Extract<SimEvent, { type: 'warpStopped' }> | undefined;
const refusalOf = (events: readonly SimEvent[]) => (events.find((event) => event.type === 'warpRefused') as Extract<SimEvent, { type: 'warpRefused' }> | undefined)?.reason;

/** A capsule around Cradle, 100 km up, faster than circular by `factor` (an ellipse with its apoapsis ahead). */
function ellipse(factor = 1.08, rotateRad = 0): WorldState {
  const radiusM = cradle.radiusM + 100_000;
  const speed = Math.sqrt(cradle.mu / radiusM) * factor;
  const r = { x: radiusM * Math.cos(rotateRad), y: radiusM * Math.sin(rotateRad) };
  const v = { x: -speed * Math.sin(rotateRad), y: speed * Math.cos(rotateRad) };
  return spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r, v }, 0, sim).world;
}

describe('warp to a point, on rails', () => {
  it('to the next apoapsis stops exactly at its time, there', () => {
    const world = ellipse();
    const vessel = activeVessel(world)!;
    const { r, v } = vesselKinematics(vessel, world.timeS, sim);
    const elements = elementsFromState({ r, v }, cradle.mu);
    const expectedS = world.timeS + timeToApoapsis(elements)!;
    const { world: after, events } = run(world, [{ type: 'setWarpTarget', kind: 'apoapsis' }], stopped);
    const stop = stopOf(events)!;
    expect(stop).toMatchObject({ reason: 'target', target: 'apoapsis' });
    expect(stop.timeS).toBe(expectedS);
    expect(after.timeS).toBe(expectedS);
    expect(after.warpIndex).toBe(0);
    expect(after.warpTarget).toBeNull();
    const at = vesselKinematics(activeVessel(after)!, after.timeS, sim).r;
    expect(Math.hypot(at.x, at.y) / elements.apoapsisRadiusM).toBeCloseTo(1, 9);
  });

  it('to the next periapsis, and to a clicked point, at their times', () => {
    const world = ellipse(1.08, 1.0);
    const peri = run(world, [{ type: 'setWarpTarget', kind: 'periapsis' }], stopped);
    expect(stopOf(peri.events)).toMatchObject({ reason: 'target', target: 'periapsis' });
    const pointS = world.timeS + 1234.5;
    const point = run(world, [{ type: 'setWarpTarget', kind: 'point', timeS: pointS }], stopped);
    expect(stopOf(point.events)).toMatchObject({ reason: 'target', target: 'point', timeS: pointS });
    expect(point.world.timeS).toBe(pointS);
  });

  it('to the node stops exactly where warp stops for the burn today', () => {
    const start = findScenario('low-orbit').build(sim, starterRocket());
    const node: Command = { type: 'setNode', timeS: start.timeS + 1500, progradeMS: 120, radialMS: -15 };
    const plain = run(start, [node, { type: 'setWarp', index: warpIndexOf(tuning, 'rails', 1000) }], stopped);
    const aimed = run(start, [node, { type: 'setWarpTarget', kind: 'node' }], stopped);
    expect(stopOf(plain.events)).toMatchObject({ reason: 'maneuver' });
    expect(stopOf(aimed.events)).toEqual(stopOf(plain.events));
    expect(aimed.world.vessels).toEqual(plain.world.vessels);
    expect(aimed.world.warpTarget).toBeNull();
  });

  it('to the next change of sphere stops just after it, in the new sphere', () => {
    const start = findScenario('transfer').build(sim, starterRocket());
    const { world, events } = run(start, [{ type: 'setWarpTarget', kind: 'soi' }], stopped);
    const change = events.find((event) => event.type === 'soiChanged')!;
    expect(stopOf(events)).toMatchObject({ reason: 'target', target: 'soi', timeS: change.timeS });
    expect(activeVessel(world)!.bodyId).toBe('lumen');
    expect(world.warpIndex).toBe(0);
  });
});

describe('earlier events and a "warp to"', () => {
  it('the flown vessel entering the air or hitting the ground first stops warp and drops the target; a point past a change of sphere is reached', () => {
    // Periapsis inside the air: the atmosphere comes first.
    const intoAir = run(ellipse(0.985, 0.3), [{ type: 'setWarpTarget', kind: 'periapsis' }], stopped);
    expect(stopOf(intoAir.events)).toMatchObject({ reason: 'atmosphere' });
    expect(intoAir.world.warpTarget).toBeNull();

    // Over Lumen on a path into the ground: the impact stop comes first.
    const lumen = getBody(sim.bodies, 'lumen');
    const low = spawnInFlight(emptyWorld(), capsuleOnly(), 'lumen', { r: { x: lumen.radiusM + 20_000, y: 0 }, v: { x: 0, y: 380 } }, 0, sim).world;
    const ground = run(low, [{ type: 'setWarpTarget', kind: 'point', timeS: low.timeS + 5000 }], stopped);
    expect(stopOf(ground.events)).toMatchObject({ reason: 'impact' });
    expect(ground.world.warpTarget).toBeNull();

    // On the way to the moon with a point beyond the change of sphere (2026-12-01): a point is a moment, so warp carries on
    // through the change into Lumen's sphere and stops there, not at the change.
    const transfer = findScenario('transfer').build(sim, starterRocket());
    const far = run(transfer, [{ type: 'setWarpTarget', kind: 'point', timeS: transfer.timeS + 40_000 }], stopped);
    expect(far.events.some((event) => event.type === 'soiChanged')).toBe(true);
    expect(stopOf(far.events)?.reason).not.toBe('soiChanged');
    expect(activeVessel(far.world)!.bodyId).toBe('lumen');
  });

  it('an unattended vessel’s event does not stop it', () => {
    // A second capsule whose path dips into the air soon; the flown one warps to its apoapsis.
    const flown = ellipse(1.08);
    const other = ellipse(0.98, 2.0).vessels[0]!;
    const world: WorldState = { ...flown, vessels: [...flown.vessels, { ...other, id: 'other', name: 'Other' }], nextVesselNumber: 3 };
    const { world: after, events } = run(world, [{ type: 'setWarpTarget', kind: 'apoapsis' }], stopped);
    expect(events.some((event) => event.type === 'lostUnattended' && event.vesselId === 'other')).toBe(true);
    expect(stopOf(events)).toMatchObject({ reason: 'target', target: 'apoapsis' });
    expect(after.vessels.map((vessel) => vessel.id)).toEqual([flown.activeVesselId]);
  });

  it('with no target, the flown vessel’s change of sphere does not stop warp (as before)', () => {
    const transfer = findScenario('transfer').build(sim, starterRocket());
    const { events } = run(transfer, [{ type: 'setWarp', index: warpIndexOf(tuning, 'rails', 100_000) }], stopped);
    expect(events.map((event) => event.type)).toEqual(['soiChanged', 'warpStopped']);
    expect(stopOf(events)).toMatchObject({ reason: 'impact' });
  });
});

describe('refusals', () => {
  const refused = (world: WorldState, kind: 'node' | 'apoapsis' | 'periapsis' | 'soi' | 'point', timeS?: number) =>
    refusalOf(tickWorld(world, [{ type: 'setWarpTarget', kind, ...(timeS === undefined ? {} : { timeS }) }], sim).events);

  it('says why there is no such point', () => {
    // An escape path: no apoapsis; past its periapsis and climbing away: no periapsis ahead either.
    const escape = ellipse(1.6);
    expect(refused(escape, 'apoapsis')).toBe('noApoapsis');
    const leaving = run(escape, [], (_events, world) => world.timeS > 600).world;
    expect(refused(leaving, 'periapsis')).toBe('noPeriapsis');
    // A low circular orbit meets nothing.
    expect(refused(findScenario('low-orbit').build(sim, starterRocket()), 'soi')).toBe('noSoiChange');
    // A path into the air before any change of sphere.
    expect(refused(ellipse(0.985), 'soi')).toBe('noSoiChange');
    expect(refused(ellipse(), 'node')).toBe('noNode');
    // The burn already due: warp to the node has nowhere to go.
    const due = tickWorld(ellipse(), [{ type: 'setNode', timeS: ellipse().timeS + 5, progradeMS: 50, radialMS: 0 }], sim).world;
    expect(refused(due, 'node')).toBe('burnNow');
    const world = ellipse();
    expect(refused(world, 'point', world.timeS - 1)).toBe('notAhead');
    expect(refused(spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world, 'apoapsis')).toBe('landed');
  });

  it('sets no target when refused', () => {
    expect(tickWorld(ellipse(1.6), [{ type: 'setWarpTarget', kind: 'apoapsis' }], sim).world.warpTarget).toBeNull();
  });
});

describe('physics warp to a point', () => {
  it('stops at the first step at or after the target, in the air', () => {
    const pad = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    const climbing = run(pad, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }], (_e, world) => world.timeS > 20).world;
    const targetS = climbing.timeS + 5.01;
    const { world, events } = run(climbing, [{ type: 'setWarpTarget', kind: 'point', timeS: targetS }], stopped);
    // Rails warp is refused while thrusting; physics warp runs to the target instead.
    expect(events.find((event) => event.type === 'warpRefused')).toMatchObject({ reason: 'thrusting' });
    const stop = stopOf(events)!;
    expect(stop).toMatchObject({ reason: 'target', target: 'point' });
    expect(stop.timeS).toBeGreaterThanOrEqual(targetS);
    expect(stop.timeS - targetS).toBeLessThan(1 / 60 + 1e-9);
    expect(world.warpIndex).toBe(0);
  });
});

describe('clearing a target', () => {
  // Wide enough that one tick at the top level (1,667 s) does not reach the apoapsis.
  const aimed = () => tickWorld(ellipse(1.25), [{ type: 'setWarpTarget', kind: 'apoapsis' }], sim).world;

  it('by stopping warp, staging, opening the throttle, clearing it, or flying another vessel', () => {
    expect(aimed().warpTarget).not.toBeNull();
    expect(tickWorld(aimed(), [{ type: 'setWarp', index: 0 }], sim).world.warpTarget).toBeNull();
    expect(tickWorld(aimed(), [{ type: 'stage' }], sim).world.warpTarget).toBeNull();
    expect(tickWorld(aimed(), [{ type: 'setThrottle', value: 0.5 }], sim).world.warpTarget).toBeNull();
    expect(tickWorld(aimed(), [{ type: 'setWarpTarget', kind: null }], sim).world.warpTarget).toBeNull();
    const elsewhere = { ...aimed(), activeVesselId: null };
    expect(tickWorld(elsewhere, [], sim).world.warpTarget).toBeNull();
  });

  it('but not by a change of level that keeps warping', () => {
    const slower = tickWorld(aimed(), [{ type: 'setWarp', index: warpIndexOf(tuning, 'rails', 100) }], sim).world;
    expect(slower.warpTarget).not.toBeNull();
  });
});

describe('save format 7', () => {
  const throughJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

  it('a save taken mid "warp to" loads and stops at the same point, bit for bit', () => {
    const start = ellipse(1.25);
    const halfway = run(start, [{ type: 'setWarpTarget', kind: 'apoapsis' }], (_e, world) => world.timeS > start.timeS + 1500).world;
    expect(halfway.warpTarget).not.toBeNull();
    const loaded = deserializeSave(throughJson(serializeSave({ world: halfway, revertToLaunch: null, revertToBuilder: null }, sim.catalog)), sim.catalog, 'test').world;
    expect(loaded).toEqual(normalise(halfway));
    const straight = run(halfway, [], stopped);
    const reloaded = run(loaded, [], stopped);
    expect(JSON.stringify(reloaded.world)).toBe(JSON.stringify(straight.world));
    expect(reloaded.events).toEqual(straight.events);
  });

  it('keeps the level by kind and factor: a version 6 save at every level loads at the same factor, with today’s levels and with more physics levels', () => {
    const raw = JSON.parse(readFileSync(fileURLToPath(new URL('../save/fixtures/save-v6-warp.json', import.meta.url)), 'utf8'));
    const version6 = [1, 2, 3, 4, 10, 100, 1000, 10000, 100000];
    const moreLevels: SimContext = { ...sim, catalog: { ...sim.catalog, tuning: { ...tuning, physicsWarpLevels: [1, 2, 3, 4, 8, 16] } } };
    for (const context of [sim, moreLevels]) {
      version6.forEach((factor, index) => {
        const file = { ...raw, world: { ...raw.world, warpIndex: index } };
        const loaded = deserializeSave(file, context.catalog, 'v6').world;
        // The 10× rails level is gone (Milestone 7 step A1): a save at it loads at 100× rails.
        const expected = index === 4 ? 100 : factor;
        expect(warpLevels(context.catalog.tuning)[loaded.warpIndex]).toBe(expected);
        expect(savedWarp(loaded.warpIndex, context.catalog.tuning)).toEqual({ kind: index < 4 ? 'physics' : 'rails', factor: expected });
      });
    }
  });

  it('and the Milestone 4 warp records come out the same with more physics levels', () => {
    const moreLevels: SimContext = { ...sim, catalog: { ...sim.catalog, tuning: { ...tuning, physicsWarpLevels: [1, 2, 3, 4, 8, 16] } } };
    const start = findScenario('transfer').build(moreLevels, starterRocket());
    const script = (tick: number): Command[] => (tick === 0 ? [{ type: 'setWarp', index: warpIndexOf(moreLevels.catalog.tuning, 'rails', 100_000) }] : []);
    const { checkpoints, events } = record(start, moreLevels, script, 60, 1, 'warp');
    expect(normalise({ checkpoints, events })).toEqual(
      golden('golden/warp-transfer-to-lumen.json', () => {
        throw new Error('the B0 record must already exist');
      }, { writeOnce: true }),
    );
  });
});
