import { describe, expect, it } from 'vitest';
import { applyNode, maneuverAxes, nodeDeltaV, nodeDeltaVSize } from '../orbit/maneuver';
import { surfaceStateAt } from '../bodies/rotation';
import { elementsFromState } from '../orbit/elements';
import { predictWithNode } from '../orbit/patches';
import { starterRocket } from '../testing/catalog';
import { capsuleOnly, testSim } from '../testing/sim';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { nodeInfo } from './maneuverInfo';
import { flightReadouts } from './readouts';
import { groundClearanceM } from './rails';
import { findScenario } from './scenarios';
import { spawnInFlight } from './spawn';
import { firstNode, activeVessel, emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld, warpToIndex } from './warp';

const sim = testSim();
const tuning = sim.catalog.tuning;
const cradle = sim.bodies.bodies['cradle']!;
const lumen = sim.bodies.bodies['lumen']!;
const TOP = warpToIndex(tuning);
const lowOrbit = (): WorldState => findScenario('low-orbit').build(sim, starterRocket());

describe('maneuver node geometry', () => {
  // Clockwise orbit, at the top of the planet moving right.
  const state = { r: { x: 0, y: 720_000 }, v: { x: 2362, y: 0 } };

  it('prograde is along the velocity and radial points away from the body', () => {
    const axes = maneuverAxes(state);
    expect(axes.prograde).toEqual({ x: 1, y: 0 });
    expect(axes.radial.x).toBeCloseTo(0, 12);
    expect(axes.radial.y).toBeCloseTo(1, 12);
    // The same on a counter-clockwise orbit: radial still points away.
    expect(maneuverAxes({ r: state.r, v: { x: -2362, y: 0 } }).radial.y).toBeCloseTo(1, 12);
  });

  it('combines the prograde and radial parts into one vector', () => {
    const dv = nodeDeltaV({ progradeMS: 300, radialMS: -40 }, state);
    expect(dv.x).toBeCloseTo(300, 9);
    expect(dv.y).toBeCloseTo(-40, 9);
    expect(nodeDeltaVSize({ progradeMS: 300, radialMS: -400 })).toBe(500);
  });

  it('a prograde burn raises the far side of the orbit; a retrograde one lowers it', () => {
    const raised = elementsFromState(applyNode({ progradeMS: 200, radialMS: 0 }, state), cradle.mu);
    const lowered = elementsFromState(applyNode({ progradeMS: -200, radialMS: 0 }, state), cradle.mu);
    expect(raised.apoapsisRadiusM).toBeGreaterThan(900_000);
    expect(raised.periapsisRadiusM).toBeCloseTo(720_000, 0);
    expect(lowered.periapsisRadiusM).toBeLessThan(700_000);
  });
});

describe('predicting with a node', () => {
  const state = { r: { x: 0, y: 720_000 }, v: { x: Math.sqrt(cradle.mu / 720_000), y: 0 } };
  const options = { clearanceM: 1, searchOrbits: 3, maxPatches: 3 };

  it('cuts the present path at the node and continues from the burn', () => {
    const node = { timeS: 400, progradeMS: 300, radialMS: 0 };
    const prediction = predictWithNode(state, 'cradle', 0, node, sim.bodies, options);
    expect(prediction.before).toHaveLength(1);
    expect(prediction.before[0]).toMatchObject({ end: 'maneuver', endS: 400 });
    expect(prediction.after[0]!.startS).toBe(400);
    const after = elementsFromState(prediction.after[0]!.state, cradle.mu);
    expect(after.apoapsisRadiusM).toBeGreaterThan(1_000_000);
    // The burn happens where the vessel will be at the node.
    expect(prediction.atNode!.r).toEqual(prediction.after[0]!.state.r);
  });

  it('ignores a node in the past or beyond the end of the first patch', () => {
    expect(predictWithNode(state, 'cradle', 500, { timeS: 400, progradeMS: 10, radialMS: 0 }, sim.bodies, options).after).toEqual([]);
    const falling = { r: { x: 0, y: 940_000 }, v: { x: 1700, y: 0 } };
    const late = predictWithNode(falling, 'cradle', 0, { timeS: 1e6, progradeMS: 10, radialMS: 0 }, sim.bodies, options);
    expect(late.after).toEqual([]);
    expect(late.before[0]!.end).toBe('atmosphereEntry');
  });
});

describe('maneuver nodes in the world', () => {
  const withNode = (world: WorldState, timeS: number, progradeMS: number, radialMS = 0): WorldState =>
    stepWorld(world, [{ type: 'setNode', timeS, progradeMS, radialMS }], sim).world;

  it('are set, changed and removed by command, and refused in the past or on the ground', () => {
    let world = withNode(lowOrbit(), 300, 100);
    expect(firstNode(activeVessel(world)!)).toEqual({ timeS: 300, progradeMS: 100, radialMS: 0, remaining: null, bodyId: 'cradle', spheresAhead: 0 });
    world = withNode(world, 350, 120, -5);
    expect(firstNode(activeVessel(world)!)).toMatchObject({ timeS: 350, progradeMS: 120, radialMS: -5 });
    expect(firstNode(activeVessel(withNode(world, world.timeS - 1, 50))!)!.timeS).toBe(350);
    world = stepWorld(world, [{ type: 'removeNode' }], sim).world;
    expect(firstNode(activeVessel(world)!)).toBeNull();

    const pad = findScenario('pad').build(sim, starterRocket());
    expect(firstNode(activeVessel(withNode(pad, 100, 50))!)).toBeNull();
  });

  it('report Δv, time to the node, burn time and when to start', () => {
    const world = withNode(lowOrbit(), 600, 880);
    const info = nodeInfo(activeVessel(world)!, world.timeS, sim)!;
    expect(info.deltaVMS).toBeCloseTo(880, 6);
    expect(info.timeToNodeS).toBeCloseTo(600 - world.timeS, 9);
    // t = m₀ (1 − e^(−Δv / (Isp g₀))) / ṁ for the stage that will burn.
    const mass = flightReadouts(activeVessel(world)!, world.timeS, sim).massKg;
    // The low-orbit scenario keeps the starter's upper stages: the Vacuum Engine burns first.
    const engine = sim.catalog.parts['engine-v']!.engine!;
    const flow = engine.thrustVacN / (engine.ispVacS * 9.80665);
    expect(info.burnTimeS!).toBeCloseTo((mass * (1 - Math.exp(-880 / (engine.ispVacS * 9.80665)))) / flow, 6);
    expect(info.startInS!).toBeCloseTo(info.timeToNodeS - info.burnTimeS! / 2, 9);

    const readouts = flightReadouts(activeVessel(world)!, world.timeS, sim);
    expect(readouts.node!.deltaVMS).toBeCloseTo(880, 6);
    // In a clockwise low orbit, prograde at the node is a quarter turn clockwise of straight up there.
    expect(Math.abs(readouts.node!.directionFromVerticalRad)).toBeGreaterThan(0.5);
  });

  it('give no burn time without an engine', () => {
    const world = withNode(
      spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: 0, y: 720_000 }, v: { x: 2362, y: 0 } }, 0, sim).world,
      300,
      50,
    );
    const info = nodeInfo(activeVessel(world)!, world.timeS, sim)!;
    expect(info.burnTimeS).toBeNull();
    expect(info.startInS).toBeNull();
  });

  it('rails warp stops shortly before the burn should start', () => {
    let world = withNode(lowOrbit(), 1500, 400);
    const events: SimEvent[] = [];
    const first = tickWorld(world, [{ type: 'setWarp', index: TOP }], sim);
    world = first.world;
    events.push(...first.events);
    for (let tick = 0; tick < 50 && world.warpIndex > 0; tick += 1) {
      const result = tickWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(events).toContainEqual(expect.objectContaining({ type: 'warpStopped', reason: 'maneuver' }));
    const info = nodeInfo(activeVessel(world)!, world.timeS, sim)!;
    expect(info.startInS!).toBeGreaterThan(tuning.warpStopBeforeBurnS - 1.5);
    expect(info.startInS!).toBeLessThanOrEqual(tuning.warpStopBeforeBurnS);
    expect(activeVessel(world)!.motion.kind).toBe('physics');
  });

  it('burning the node counts it down and completes it below 1 m/s', () => {
    // Node 30 s ahead; point prograde and burn at the suggested moment.
    let world = withNode(lowOrbit(), 30, 150);
    world = stepWorld(world, [{ type: 'setSasMode', mode: 'maneuver' }], sim).world;
    const events: SimEvent[] = [];
    let started = false;
    let sawRemaining = Infinity;
    for (let step = 0; step < 60 * 60; step += 1) {
      const vessel = activeVessel(world)!;
      const info = firstNode(vessel) ? nodeInfo(vessel, world.timeS, sim) : null;
      const commands: Command[] = [];
      if (!started && info && info.startInS! <= 0) {
        commands.push({ type: 'setThrottle', value: 1 });
        started = true;
      }
      if (firstNode(vessel)?.remaining) sawRemaining = Math.min(sawRemaining, info!.deltaVMS);
      const result = stepWorld(world, commands, sim);
      world = result.world;
      events.push(...result.events);
      if (result.events.some((event) => event.type === 'nodeCompleted')) break;
    }
    expect(events.map((event) => event.type)).toContain('nodeCompleted');
    expect(firstNode(activeVessel(world)!)).toBeNull();
    expect(sawRemaining).toBeLessThan(2);
    // The orbit gained about what the node asked for.
    const { r, v } = vesselKinematics(activeVessel(world)!, world.timeS, sim);
    const speed = Math.hypot(v.x, v.y);
    const circular = Math.sqrt(cradle.mu / Math.hypot(r.x, r.y));
    expect(speed - circular).toBeGreaterThan(140);
    expect(speed - circular).toBeLessThan(160);
  });

  it('thrust long before the node does not start its burn', () => {
    let world = withNode(lowOrbit(), 1500, 400);
    world = stepWorld(world, [{ type: 'setThrottle', value: 1 }], sim).world;
    for (let step = 0; step < 30; step += 1) world = stepWorld(world, [], sim).world;
    expect(firstNode(activeVessel(world)!)!.remaining).toBeNull();
  });
});

describe('from low orbit to Lumen', () => {
  it('plans a node, warps to it, burns it, and arrives inside Lumen’s sphere of influence', () => {
    let world = lowOrbit();
    const vessel = activeVessel(world)!;
    const state = vesselKinematics(vessel, 0, sim);
    const options = {
      clearanceM: groundClearanceM(vessel, sim),
      searchOrbits: tuning.encounterSearchOrbits,
      maxPatches: tuning.maxPredictedPatches,
    };

    // The burn that raises apoapsis to Lumen's distance, tried at points round the orbit until one meets Lumen.
    const r1 = Math.hypot(state.r.x, state.r.y);
    const progradeMS = Math.sqrt(cradle.mu * (2 / r1 - 2 / (r1 + 11_500_000))) - Math.hypot(state.v.x, state.v.y);
    expect(progradeMS).toBeGreaterThan(850);
    expect(progradeMS).toBeLessThan(900);
    const period = elementsFromState(state, cradle.mu).periodS;
    let node: { timeS: number; progradeMS: number; radialMS: number } | null = null;
    for (let i = 1; i <= 72 && !node; i += 1) {
      // A whole orbit ahead (2026-12-19): the starter's Vacuum Engine burns about a minute, so a node in the next few minutes
      // would start its burn before the warp could begin.
      const candidate = { timeS: (1 + i / 72) * period, progradeMS, radialMS: 0 };
      const prediction = predictWithNode(state, 'cradle', 0, candidate, sim.bodies, options);
      if (prediction.after[0]?.end === 'soiEntry') node = candidate;
    }
    expect(node).not.toBeNull();

    const events: SimEvent[] = [];
    const tick = (commands: Command[] = []): void => {
      const result = tickWorld(world, commands, sim);
      world = result.world;
      events.push(...result.events);
    };

    // Warp to the node; it stops by itself shortly before the burn.
    tick([{ type: 'setNode', ...node! }, { type: 'setSasMode', mode: 'maneuver' }, { type: 'setWarp', index: TOP }]);
    for (let i = 0; i < 2000 && world.warpIndex > 0; i += 1) tick();
    expect(events).toContainEqual(expect.objectContaining({ type: 'warpStopped', reason: 'maneuver' }));

    // SAS turns to the burn direction. Burn at full throttle once it is lined up and the start time has come.
    for (let i = 0; i < 60 * 180 && firstNode(activeVessel(world)!); i += 1) {
      const flying = activeVessel(world)!;
      const readouts = flightReadouts(flying, world.timeS, sim);
      const off = Math.abs(readouts.node!.directionFromVerticalRad - readouts.noseFromVerticalRad);
      const ready = readouts.node!.startInS! <= 0 && Math.min(off, 2 * Math.PI - off) < 0.02;
      tick(ready && flying.throttle === 0 ? [{ type: 'setThrottle', value: 1 }] : []);
    }
    expect(events.map((event) => event.type)).toContain('nodeCompleted');
    tick([{ type: 'setThrottle', value: 0 }]);

    // Warp again: it crosses into Lumen's sphere of influence.
    tick([{ type: 'setWarp', index: TOP }]);
    for (let i = 0; i < 5000 && activeVessel(world)?.bodyId === 'cradle'; i += 1) tick();
    const arrived = activeVessel(world)!;
    expect(arrived.bodyId).toBe('lumen');
    expect(events).toContainEqual(expect.objectContaining({ type: 'soiChanged', toBodyId: 'lumen' }));
    const { r } = vesselKinematics(arrived, world.timeS, sim);
    expect(Math.hypot(r.x, r.y)).toBeLessThanOrEqual(lumen.soiRadiusM * 1.001);
  }, 60_000);
});

describe('the first landing on Lumen', () => {
  it('is announced once', () => {
    // A capsule set down gently just above Lumen's surface.
    const drop = (world: WorldState): WorldState => {
      // Moving with Lumen's (slowly turning) surface, sinking at 1 m/s.
      const ground = surfaceStateAt(lumen, Math.PI / 2, world.timeS, 1);
      const up = { x: ground.r.x / Math.hypot(ground.r.x, ground.r.y), y: ground.r.y / Math.hypot(ground.r.x, ground.r.y) };
      const state = { r: ground.r, v: { x: ground.v.x - up.x, y: ground.v.y - up.y } };
      return spawnInFlight(world, capsuleOnly(), 'lumen', state, Math.atan2(up.y, up.x), sim).world;
    };
    let world = drop(emptyWorld());
    const events: SimEvent[] = [];
    for (let step = 0; step < 300; step += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(events.map((event) => event.type)).toEqual(['landed', 'firstLanding']);
    expect(world.landedOn).toEqual(['lumen']);

    world = drop(world);
    const again: SimEvent[] = [];
    for (let step = 0; step < 300; step += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      again.push(...result.events);
    }
    expect(again.map((event) => event.type)).toEqual(['landed']);
  });

  it('is not announced for landing back on Cradle', () => {
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: 0, y: cradle.radiusM + 1 }, v: { x: 186, y: -1 } }, Math.PI / 2, sim).world;
    const events: SimEvent[] = [];
    for (let step = 0; step < 300; step += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(events.map((event) => event.type).filter((type) => type !== 'touchdown')).toEqual(['landed']);
    expect(world.landedOn).toEqual([]);
  });
});
