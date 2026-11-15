import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { timeToPeriapsis, elementsFromState } from '../orbit/elements';
import { transferWindow } from '../orbit/transfer';
import { deserializeSave, serializeSave } from '../save/game';
import { starterRocket } from '../testing/catalog';
import { warpIndexOf } from '../testing/golden';
import { testSim } from '../testing/sim';
import { applyCommand, type Command } from './commands';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { nodeInfo } from './maneuverInfo';
import { burnNode, nodesAfterSphereChange, vesselChain } from './nodes';
import { findScenario } from './scenarios';
import { activeVessel, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld } from './warp';

const sim = testSim();
const tuning = sim.catalog.tuning;
const lumen = getBody(sim.bodies, 'lumen');
const lowOrbit = (): WorldState => findScenario('low-orbit').build(sim, starterRocket());
const apply = (world: WorldState, ...commands: Command[]): WorldState => commands.reduce((current, command) => applyCommand(current, command, sim).world, world);
const nodesOf = (world: WorldState) => activeVessel(world)!.nodes;
const at = (world: WorldState, inS: number, progradeMS: number, index?: number, radialMS = 0): Command => ({
  type: 'setNode',
  timeS: world.timeS + inS,
  progradeMS,
  radialMS,
  ...(index === undefined ? {} : { index }),
});

/** Low orbit with a transfer to Lumen planned (passing about 70 km above it) and a capture burn at Lumen's periapsis. */
function transferAndCapture(captureLeadS = 0): { world: WorldState; captureAtS: number } {
  const start = lowOrbit();
  const vessel = activeVessel(start)!;
  const { r, v } = vesselKinematics(vessel, start.timeS, sim);
  const found = transferWindow({ r, v }, 'cradle', 'lumen', start.timeS, sim.bodies, tuning.transferHelperMaxEccentricity);
  if (found.kind !== 'window') throw new Error('no transfer window');
  const transfer: Command = { type: 'setNode', timeS: found.burnAtS, progradeMS: found.progradeMS - 4, radialMS: 0 };
  const planned = apply(start, transfer);
  const around = vesselChain(activeVessel(planned)!, nodesOf(planned), planned.timeS, sim).prediction.legs[1]!.find((patch) => patch.bodyId === 'lumen')!;
  const elements = elementsFromState(around.state, lumen.mu);
  const captureAtS = captureLeadS > 0 ? around.startS + captureLeadS : around.startS + timeToPeriapsis(elements)!;
  const brake = Math.sqrt(lumen.mu / elements.periapsisRadiusM) - Math.sqrt(lumen.mu * (2 / elements.periapsisRadiusM - 1 / elements.semiMajorAxisM));
  return { world: apply(planned, { type: 'setNode', index: 1, timeS: captureAtS, progradeMS: brake, radialMS: 0 }), captureAtS };
}

describe('a chain of maneuver nodes', () => {
  it('adds a second node after the first, planned on the path the first leaves', () => {
    const start = lowOrbit();
    const world = apply(start, at(start, 600, 150), at(start, 2400, -60, 1, 20));
    expect(nodesOf(world)).toHaveLength(2);
    expect(nodesOf(world)[1]).toMatchObject({ timeS: start.timeS + 2400, progradeMS: -60, radialMS: 20, remaining: null, bodyId: 'cradle', spheresAhead: 0 });
    // The first is the one that can be burned; its figures are those of a lone node.
    expect(burnNode(activeVessel(world)!)).toBe(nodesOf(world)[0]);
    const alone = apply(start, at(start, 600, 150));
    expect(nodeInfo(activeVessel(world)!, world.timeS, sim)).toEqual(nodeInfo(activeVessel(alone)!, alone.timeS, sim));
  });

  it('refuses a node out of order, an index out of range, and a later node the path does not reach', () => {
    const start = lowOrbit();
    const one = apply(start, at(start, 600, 150));
    expect(apply(one, at(start, 500, 10, 1))).toBe(one);
    expect(apply(one, at(start, 600, 10, 1))).toBe(one);
    expect(apply(one, at(start, 900, 10, 2))).toBe(one);
    expect(apply(one, at(start, 900, 10, -1))).toBe(one);
    const two = apply(one, at(start, 2400, -60, 1));
    // The first may not be moved past the second, nor the second before the first.
    expect(apply(two, at(start, 2500, 150, 0))).toBe(two);
    expect(apply(two, at(start, 300, -60, 1))).toBe(two);
    // A first node that dives into the air: nothing later is reached.
    const dive = apply(start, at(start, 600, -2000));
    expect(apply(dive, at(start, 50_000, 5, 1))).toBe(dive);
  });

  it('changing only a node’s burn keeps where it lies, and plans the later nodes again', () => {
    const { world } = transferAndCapture();
    expect(nodesOf(world)[1]).toMatchObject({ bodyId: 'lumen', spheresAhead: 1 });
    // Without the transfer burn the path never leaves Cradle: the second node keeps its time and is around Cradle now.
    const first = nodesOf(world)[0]!;
    const weak = apply(world, { type: 'setNode', index: 0, timeS: first.timeS, progradeMS: 5, radialMS: 0 });
    expect(nodesOf(weak)[0]).toMatchObject({ timeS: first.timeS, progradeMS: 5, bodyId: 'cradle', spheresAhead: 0 });
    expect(nodesOf(weak)[1]).toMatchObject({ timeS: nodesOf(world)[1]!.timeS, bodyId: 'cradle', spheresAhead: 0 });
    // And put back, it is around Lumen again.
    const back = apply(weak, { type: 'setNode', index: 0, timeS: first.timeS, progradeMS: first.progradeMS, radialMS: 0 });
    expect(nodesOf(back)).toEqual(nodesOf(world));
  });

  it('deleting one keeps the others', () => {
    const start = lowOrbit();
    const three = apply(start, at(start, 600, 20), at(start, 1500, 30, 1), at(start, 2400, 40, 2));
    expect(nodesOf(apply(three, { type: 'removeNode', index: 1 })).map((node) => node.progradeMS)).toEqual([20, 40]);
    expect(nodesOf(apply(three, { type: 'removeNode' })).map((node) => node.progradeMS)).toEqual([30, 40]);
    expect(apply(three, { type: 'removeNode', index: 3 })).toBe(three);
    expect(nodesOf(apply(three, { type: 'removeNode' }, { type: 'removeNode' }, { type: 'removeNode' }))).toEqual([]);
  });

  it('completing the first moves to the second', () => {
    const start = lowOrbit();
    let world = apply(start, at(start, 30, 40), at(start, 1800, -25, 1), { type: 'setSasMode', mode: 'maneuver' });
    const second = nodesOf(world)[1]!;
    const events: SimEvent[] = [];
    let started = false;
    for (let step = 0; step < 60 * 90; step += 1) {
      const info = nodeInfo(activeVessel(world)!, world.timeS, sim);
      const commands: Command[] = !started && info && info.startInS! <= 0 ? [{ type: 'setThrottle', value: 1 }] : [];
      if (commands.length > 0) started = true;
      const result = stepWorld(world, commands, sim);
      world = result.world;
      events.push(...result.events);
      if (result.events.some((event) => event.type === 'nodeCompleted')) break;
    }
    world = stepWorld(world, [{ type: 'setThrottle', value: 0 }], sim).world;
    expect(events.filter((event) => event.type === 'nodeCompleted')).toHaveLength(1);
    expect(nodesOf(world)).toEqual([second]);
    expect(burnNode(activeVessel(world)!)).toEqual(second);
    expect(nodeInfo(activeVessel(world)!, world.timeS, sim)!.deltaVMS).toBeCloseTo(25, 6);
  });

  it('round-trips through a save', () => {
    const { world } = transferAndCapture();
    const loaded = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, sim.catalog))), sim.catalog, 'test').world;
    expect(loaded).toEqual(world);
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(world));
  });

  it('a save whose node times do not increase is refused', () => {
    const start = lowOrbit();
    const world = apply(start, at(start, 600, 20), at(start, 1500, 30, 1));
    const saved = JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, sim.catalog)));
    saved.world.vessels[0].nodes.reverse();
    expect(() => deserializeSave(saved, sim.catalog, 'test')).toThrow(/later than the node before it/);
  });
});

describe('nodes and changes of sphere', () => {
  const node = (bodyId: string, spheresAhead: number, timeS: number) => ({ timeS, progradeMS: 1, radialMS: 0, remaining: null, bodyId, spheresAhead });

  it('a lone node planned in the sphere being left is dropped, as it always was', () => {
    expect(nodesAfterSphereChange([node('cradle', 0, 10)], 'lumen')).toEqual([]);
  });

  it('nodes planned beyond the change stay, one change closer', () => {
    expect(nodesAfterSphereChange([node('lumen', 1, 10), node('cradle', 2, 20)], 'lumen')).toEqual([node('lumen', 0, 10), node('cradle', 1, 20)]);
    // An unburned node of the old sphere goes; what was planned in the new one stays.
    expect(nodesAfterSphereChange([node('cradle', 0, 5), node('lumen', 1, 10)], 'lumen')).toEqual([node('lumen', 0, 10)]);
  });

  it('off the planned path, the node now first and everything after it go', () => {
    expect(nodesAfterSphereChange([node('lumen', 1, 10), node('lumen', 1, 20), node('cradle', 2, 30)], 'ember')).toEqual([]);
  });

  it('a capture node around Lumen cannot be burned or warped to until the vessel is there', () => {
    const { world } = transferAndCapture();
    // Burn the transfer by hand: apply it as an instant change of velocity, then drop the first node.
    const vessel = activeVessel(world)!;
    expect(nodesOf(world)[1]).toMatchObject({ bodyId: 'lumen', spheresAhead: 1 });
    const second = { ...vessel, nodes: vessel.nodes.slice(1) };
    const only: WorldState = { ...world, vessels: world.vessels.map((other) => (other.id === vessel.id ? second : other)) };
    expect(burnNode(second)).toBeNull();
    expect(nodeInfo(second, only.timeS, sim)).toBeNull();
    const refused = applyCommand(only, { type: 'setWarpTarget', kind: 'node' }, sim);
    expect(refused.events).toEqual([expect.objectContaining({ type: 'warpRefused', reason: 'nodeBeyondSphere' })]);
  });
});

describe('rails warp with a node planned around Lumen', () => {
  /** The world just after the transfer burn, made instantly, with only the capture node left. */
  function afterTransfer(captureLeadS = 0): { world: WorldState; captureAtS: number } {
    const { world, captureAtS } = transferAndCapture(captureLeadS);
    const vessel = activeVessel(world)!;
    const transfer = vessel.nodes[0]!;
    // Coast on rails to the transfer node's time, then add its Δv along the velocity there.
    let coasting = world;
    coasting = applyCommand(coasting, { type: 'setWarp', index: warpIndexOf(tuning, 'rails', 100) }, sim).world;
    while (coasting.timeS < transfer.timeS - 2 && activeVessel(coasting)!.motion.kind === 'rails') coasting = tickWorld(coasting, [], sim).world;
    coasting = applyCommand(coasting, { type: 'setWarp', index: 0 }, sim).world;
    while (coasting.timeS < transfer.timeS) coasting = stepWorld(coasting, [], sim).world;
    const flown = activeVessel(coasting)!;
    if (flown.motion.kind !== 'physics') throw new Error('expected physics');
    const { r, v } = flown.motion;
    const speed = Math.hypot(v.x, v.y);
    const burned = { ...flown, motion: { kind: 'physics' as const, r, v: { x: v.x + (v.x / speed) * transfer.progradeMS, y: v.y + (v.y / speed) * transfer.progradeMS } }, nodes: flown.nodes.slice(1) };
    return { world: { ...coasting, vessels: coasting.vessels.map((other) => (other.id === flown.id ? burned : other)) }, captureAtS };
  }

  const warp = (world: WorldState): { world: WorldState; events: SimEvent[] } => {
    const events: SimEvent[] = [];
    let current = applyCommand(world, { type: 'setWarp', index: warpIndexOf(tuning, 'rails', 10_000) }, sim).world;
    for (let tick = 0; tick < 20_000; tick += 1) {
      const result = tickWorld(current, [], sim);
      current = result.world;
      events.push(...result.events);
      if (result.events.some((event) => event.type === 'warpStopped')) break;
    }
    return { world: current, events };
  };

  it('carries on through the change of sphere, keeps the node, and stops before its burn', () => {
    const { world: start, captureAtS } = afterTransfer();
    expect(nodesOf(start)).toHaveLength(1);
    const { world, events } = warp(start);
    expect(events.map((event) => event.type)).toEqual(['soiChanged', 'warpStopped']);
    expect(events.at(-1)).toMatchObject({ reason: 'maneuver' });
    const vessel = activeVessel(world)!;
    expect(vessel.bodyId).toBe('lumen');
    expect(nodesOf(world)).toHaveLength(1);
    expect(nodesOf(world)[0]).toMatchObject({ timeS: captureAtS, bodyId: 'lumen', spheresAhead: 0 });
    const info = nodeInfo(vessel, world.timeS, sim)!;
    expect(info.startInS!).toBeGreaterThan(tuning.warpStopBeforeBurnS - 1.5);
    expect(info.startInS!).toBeLessThanOrEqual(tuning.warpStopBeforeBurnS);
  });

  it('stops at the change of sphere itself when the node there is already due', () => {
    // The node lies 5 s inside Lumen's sphere: no stop before the burn is left to wait for.
    const { world: start } = afterTransfer(5);
    const { world, events } = warp(start);
    expect(events.map((event) => event.type)).toEqual(['soiChanged', 'warpStopped']);
    expect(events.at(-1)).toMatchObject({ reason: 'maneuver', timeS: events[0]!.timeS });
    expect(activeVessel(world)!.bodyId).toBe('lumen');
    expect(nodesOf(world)).toHaveLength(1);
    expect(world.warpIndex).toBe(0);
  });
});
