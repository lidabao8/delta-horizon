import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { parseBlueprint } from '../data/blueprintSchema';
import { deserializeSave, serializeSave } from '../save/game';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { worldSnapshot } from '../testing/golden';
import { simWithRootBody, testSim } from '../testing/sim';
import { nextStageText } from '../../ui/hud/flightHud';
import { assemble } from '../vessel/assemble';
import { designIssues } from '../vessel/blueprint';
import { massProps } from '../vessel/massProps';
import { autoStage } from '../vessel/staging';
import { applyCommand } from './commands';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { flightReadouts } from './readouts';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';

/** Milestone 3, step 4: stored staging with several parts per stage, and separation of side stacks. */

const catalog = testCatalog();
const sim = testSim();
const noGravity = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });

/** A booster column with its own stack decoupler: tank, decoupler, lower tank and engine. */
function boosterWithLowerStage(): Blueprint {
  const base = boosterRocket({ sides: ['left'] });
  const parts = base.parts.filter((part) => part.id !== 'be-l');
  parts.push(
    { id: 'bd-l', partId: 'decoupler', attachedTo: { instanceId: 'bt-l', node: 'bottom' } },
    { id: 'bl-l', partId: 'tank', params: { diameterM: 1, lengthM: 1.5 }, attachedTo: { instanceId: 'bd-l', node: 'bottom' } },
    { id: 'be-l', partId: 'engine-a', attachedTo: { instanceId: 'bl-l', node: 'bottom' } },
  );
  return parseBlueprint({ ...base, parts }, 'lower stage');
}

/** A vessel in flight, turning, with every part of stage `stage` about to fire. */
function aboutToFire(blueprint: Blueprint, stage: number, { angleRad = 0.7, rateRadS = 0.3 } = {}): WorldState {
  const world = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: 3e5, y: 7e6 }, v: { x: 120, y: -40 } }, angleRad, sim, true).world;
  return { ...world, vessels: [{ ...activeVessel(world)!, angularRateRadS: rateRadS, nextStage: stage }] };
}

/** Where each part of each vessel is in the world, by part id. */
function partPositions(world: WorldState): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  for (const vessel of world.vessels) {
    const assembly = assemble(vessel.blueprint, catalog);
    const props = massProps(assembly, vessel.propellant);
    const { r, angleRad } = vesselKinematics(vessel, world.timeS, sim);
    const axis = { x: Math.cos(angleRad), y: Math.sin(angleRad) };
    const across = { x: -axis.y, y: axis.x };
    for (const part of assembly.allParts) {
      const along = part.centreM - props.comM;
      const side = part.acrossM - props.comAcrossM;
      positions.set(part.instanceId, { x: r.x + axis.x * along + across.x * side, y: r.y + axis.y * along + across.y * side });
    }
  }
  return positions;
}

/** Total momentum of every vessel. */
function momentum(world: WorldState): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (const vessel of world.vessels) {
    const mass = massProps(assemble(vessel.blueprint, catalog), vessel.propellant).massKg;
    const { v } = vesselKinematics(vessel, world.timeS, sim);
    x += mass * v.x;
    y += mass * v.y;
  }
  return { x, y };
}

const fire = (world: WorldState) => applyCommand(world, { type: 'stage' }, sim);
const stageOf = (blueprint: Blueprint, id: string) => autoStage(blueprint, catalog).parts.find((part) => part.id === id)!.stage!;

describe('separating side stacks', () => {
  const cases: [string, Blueprint, string][] = [
    ['a core split', starterRocket(), 'decoupler-1'],
    ['a radial pair', boosterRocket(), 'rd-l'],
    ['a one-sided radial', boosterRocket({ sides: ['left'] }), 'rd-l'],
    ['a stack decoupler inside a booster', boosterWithLowerStage(), 'bd-l'],
  ];

  it.each(cases)('moves no part at the instant of %s, and conserves momentum', (_name, blueprint, decouplerId) => {
    const before = aboutToFire(blueprint, stageOf(blueprint, decouplerId));
    const { world: after, events } = fire(before);
    expect(after.vessels.length).toBeGreaterThan(1);
    expect(events[0]).toMatchObject({ type: 'stageSeparated' });
    const was = partPositions(before);
    const now = partPositions(after);
    expect([...now.keys()].sort()).toEqual([...was.keys()].sort());
    for (const [id, position] of was) {
      const moved = Math.hypot(now.get(id)!.x - position.x, now.get(id)!.y - position.y);
      expect(moved, id).toBeLessThan(1e-6);
    }
    const p0 = momentum(before);
    const p1 = momentum(after);
    expect(Math.abs(p1.x - p0.x) / Math.hypot(p0.x, p0.y)).toBeLessThan(1e-12);
    expect(Math.abs(p1.y - p0.y) / Math.hypot(p0.x, p0.y)).toBeLessThan(1e-12);
  });

  it('drops a mirrored pair in one press: one event, two pieces, and the core goes on exactly as it was', () => {
    const blueprint = boosterRocket();
    const before = aboutToFire(blueprint, stageOf(blueprint, 'rd-l'), { rateRadS: 0 });
    const { world: after, events } = fire(before);
    expect(events.map((event) => event.type)).toEqual(['stageSeparated']);
    const separated = events[0] as Extract<SimEvent, { type: 'stageSeparated' }>;
    expect(separated.debrisIds).toHaveLength(2);
    expect([...separated.decouplerIds].sort()).toEqual(['rd-l', 'rd-r']);
    const kept = activeVessel(after)!;
    const was = activeVessel(before)!;
    expect(kept.blueprint.parts.map((part) => part.id)).toEqual(['capsule', 'core', 'engine']);
    // The two pushes cancel exactly: the core's velocity and turn are untouched, and its centre of mass is on its axis.
    expect(vesselKinematics(kept, after.timeS, sim).v).toEqual(vesselKinematics(was, before.timeS, sim).v);
    expect(kept.angularRateRadS).toBe(0);
    expect(massProps(assemble(kept.blueprint, catalog), kept.propellant).comAcrossM).toBe(0);
    // Each booster is its own piece, rooted at its decoupler, and never burns.
    for (const id of separated.debrisIds) {
      const debris = after.vessels.find((vessel) => vessel.id === id)!;
      expect(debris.isDebris).toBe(true);
      expect(debris.nextStage).toBe(0);
      expect(debris.blueprint.parts.find((part) => part.attachedTo === null)!.partId).toBe('radial-decoupler');
      expect(debris.blueprint.parts.every((part) => part.mirror === undefined)).toBe(true);
    }
  });

  it('pushes a left booster to the left and the vessel to the right (nose up)', () => {
    const blueprint = boosterRocket({ sides: ['left'] });
    const before = aboutToFire(blueprint, stageOf(blueprint, 'rd-l'), { angleRad: Math.PI / 2, rateRadS: 0 });
    const { world: after } = fire(before);
    const v0 = vesselKinematics(activeVessel(before)!, before.timeS, sim).v;
    const debris = after.vessels.find((vessel) => vessel.isDebris)!;
    expect(vesselKinematics(debris, after.timeS, sim).v.x).toBeLessThan(v0.x);
    expect(vesselKinematics(activeVessel(after)!, after.timeS, sim).v.x).toBeGreaterThan(v0.x);
  });
});

describe('a booster rocket staged through', () => {
  it('fires the automatic sequence: all engines, then the boosters, with one event per press', () => {
    let world = spawnInFlight(emptyWorld(), boosterRocket({ upperStage: true }), 'cradle', { r: { x: 0, y: 7e6 }, v: { x: 0, y: 0 } }, Math.PI / 2, noGravity).world;
    const presses: string[] = [];
    const next: string[] = [];
    for (let press = 0; press < 4; press += 1) {
      next.push(nextStageText(flightReadouts(activeVessel(world)!, world.timeS, noGravity).nextStage));
      const result = stepWorld(world, [{ type: 'stage' }], noGravity);
      world = result.world;
      presses.push(result.events.map((event) => (event.type === 'engineIgnited' ? `lit ${event.engineIds.length}` : event.type)).join('+') || 'nothing');
    }
    expect(next).toEqual(['Light 3 engines', 'Drop 2 boosters', 'Drop stage, light engine', 'Nothing left']);
    expect(presses).toEqual(['lit 3', 'stageSeparated', 'stageSeparated+lit 1', 'nothing']);
  });

  it('burns, drops its boosters when they run dry, and flies on straight', () => {
    // Real gravity, far out in a circular orbit: dropped boosters drift out of range and go on rails.
    const radiusM = 1e7;
    const speedMS = Math.sqrt(sim.bodies.bodies['cradle']!.mu / radiusM);
    let world = spawnInFlight(emptyWorld(), boosterRocket({ crossfeed: true }), 'cradle', { r: { x: 0, y: radiusM }, v: { x: speedMS, y: 0 } }, Math.PI / 2, sim).world;
    world = { ...world, vessels: [{ ...activeVessel(world)!, sasMode: 'off' as const }] };
    world = stepWorld(world, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }], sim).world;
    let dropped = false;
    for (let step = 0; step < 60 * 200; step += 1) {
      const vessel = activeVessel(world)!;
      const boostersDry = !dropped && vessel.propellant['bt-l'] === 0;
      const result = stepWorld(world, boostersDry ? [{ type: 'stage' }] : [], sim);
      if (boostersDry) dropped = true;
      world = result.world;
      if (vessel.propellant['core'] === 0) break;
    }
    const vessel = activeVessel(world)!;
    expect(dropped).toBe(true);
    expect(world.vessels.filter((other) => other.isDebris)).toHaveLength(2);
    expect(vessel.angleRad).toBe(Math.PI / 2);
    expect(vessel.angularRateRadS).toBe(0);
    expect(vessel.propellant['core']).toBe(0);
  });
});

describe('saving straight after a drop', () => {
  const roundTrip = (world: WorldState): WorldState =>
    deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, catalog))), catalog, 'test').world;

  it.each([
    ['a mirrored pair', boosterRocket()],
    ['a one-sided booster', boosterRocket({ sides: ['left'] })],
  ])('loads %s and its debris, and flies on bit-for-bit the same', (_name, blueprint) => {
    let world = fire(aboutToFire(blueprint, stageOf(blueprint, 'rd-l'))).world;
    const loaded = roundTrip(world);
    expect(loaded).toEqual(world);
    let copy = loaded;
    for (let step = 0; step < 600; step += 1) {
      world = stepWorld(world, [], sim).world;
      copy = stepWorld(copy, [], sim).world;
    }
    expect(worldSnapshot(copy)).toEqual(worldSnapshot(world));
    // The debris may be rooted at a side part, but a design must not be.
    const debris: VesselState = world.vessels.find((vessel) => vessel.isDebris)!;
    expect(designIssues(debris.blueprint, catalog).join('\n')).toMatch(/a side part cannot be the root/);
  });
});
