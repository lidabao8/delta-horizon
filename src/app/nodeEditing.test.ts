import { describe, expect, it } from 'vitest';
import { getBody } from '../sim/bodies/system';
import { elementsFromState } from '../sim/orbit/elements';
import { predictWithNode } from '../sim/orbit/patches';
import { starterRocket } from '../sim/testing/catalog';
import { testSim } from '../sim/testing/sim';
import { applyCommand } from '../sim/world/commands';
import { vesselKinematics } from '../sim/world/kinematics';
import { nodeInfo } from '../sim/world/maneuverInfo';
import { groundClearanceM } from '../sim/world/rails';
import { findScenario } from '../sim/world/scenarios';
import { firstNode, activeVessel, type WorldState } from '../sim/world/state';
import {
  NODE_STEP_COARSE_MS,
  NODE_STEP_FINE_MS,
  NODE_STEP_MS,
  nodePanelFigures,
  nodeStepMS,
  nudgeNode,
  periodAtNode,
  shiftNode,
  type EditedNode,
} from './nodeEditing';

const sim = testSim();
const lowOrbit = (): WorldState => findScenario('low-orbit').build(sim, starterRocket());

/** The map's prediction for a node, made exactly as the flight scene makes it. */
function predict(world: WorldState, node: EditedNode) {
  const vessel = activeVessel(world)!;
  const { r, v } = vesselKinematics(vessel, world.timeS, sim);
  return predictWithNode({ r, v }, vessel.bodyId, world.timeS, node, sim.bodies, {
    clearanceM: groundClearanceM(vessel, sim),
    searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
    maxPatches: sim.catalog.tuning.maxPredictedPatches,
  });
}

describe('the node panel', () => {
  it('for a node that cannot be burned yet gives its Δv, time and outcome, and no burn timing', () => {
    const world = lowOrbit();
    const node: EditedNode = { timeS: world.timeS + 600, progradeMS: 30, radialMS: -40 };
    const figures = nodePanelFigures(activeVessel(world)!, node, world.timeS, predict(world, node), sim, false);
    expect(figures).toMatchObject({ totalMS: 50, timeToNodeS: 600, burnTimeS: null, startInS: null, first: false, reached: true });
    expect(figures.outcome).toMatchObject({ kind: 'orbit', bodyId: 'cradle' });
    // And one the path does not reach says so.
    expect(nodePanelFigures(activeVessel(world)!, node, world.timeS, { before: [], after: [], atNode: null }, sim, false).reached).toBe(false);
  });

  it('shows the same figures as the HUD’s node lines and the map’s prediction', () => {
    const world = lowOrbit();
    const node: EditedNode = { timeS: world.timeS + 600, progradeMS: 150, radialMS: -20 };
    const withNode = applyCommand(world, { type: 'setNode', ...node }, sim).world;
    const vessel = activeVessel(withNode)!;
    const prediction = predict(withNode, node);
    const figures = nodePanelFigures(vessel, node, withNode.timeS, prediction, sim);
    const info = nodeInfo(vessel, withNode.timeS, sim)!;
    expect(figures.totalMS).toBe(info.deltaVMS);
    expect(figures.timeToNodeS).toBe(info.timeToNodeS);
    expect(figures.burnTimeS).toBe(info.burnTimeS);
    expect(figures.startInS).toBe(info.startInS);
    const cradle = getBody(sim.bodies, 'cradle');
    const after = elementsFromState(prediction.after[0]!.state, cradle.mu);
    expect(figures.outcome).toEqual({
      kind: 'orbit',
      bodyId: 'cradle',
      apoapsisAltitudeM: after.apoapsisRadiusM - cradle.radiusM,
      periapsisAltitudeM: after.periapsisRadiusM - cradle.radiusM,
    });
  });

  it('changes a component by exactly the step: 10 m/s, Shift 100, Alt 1', () => {
    const node: EditedNode = { timeS: 1000, progradeMS: 12.5, radialMS: -3 };
    expect(nodeStepMS({ shiftKey: false, altKey: false })).toBe(NODE_STEP_MS);
    expect(nodeStepMS({ shiftKey: true, altKey: false })).toBe(NODE_STEP_COARSE_MS);
    expect(nodeStepMS({ shiftKey: false, altKey: true })).toBe(NODE_STEP_FINE_MS);
    expect(nudgeNode(node, 'prograde', NODE_STEP_MS)).toEqual({ timeS: 1000, progradeMS: 22.5, radialMS: -3 });
    expect(nudgeNode(node, 'radial', -NODE_STEP_FINE_MS)).toEqual({ timeS: 1000, progradeMS: 12.5, radialMS: -4 });
  });

  it('moves the node in time, never into the past', () => {
    const node: EditedNode = { timeS: 1000, progradeMS: 0, radialMS: 0 };
    expect(shiftNode(node, 10, 0)?.timeS).toBe(1010);
    expect(shiftNode(node, -60, 0)?.timeS).toBe(940);
    expect(shiftNode(node, -1000, 0)).toBeNull();
  });

  it('moved by a whole orbit, plans the same orbit after the burn', () => {
    const world = lowOrbit();
    const node: EditedNode = { timeS: world.timeS + 600, progradeMS: 150, radialMS: -20 };
    const prediction = predict(world, node);
    const periodS = periodAtNode(prediction, 'cradle', sim)!;
    expect(periodS).toBeGreaterThan(1000);
    const later = shiftNode(node, periodS, world.timeS)!;
    const mu = getBody(sim.bodies, 'cradle').mu;
    const before = elementsFromState(prediction.after[0]!.state, mu);
    const after = elementsFromState(predict(world, later).after[0]!.state, mu);
    expect(after.semiMajorAxisM).toBeCloseTo(before.semiMajorAxisM, 0);
    expect(after.eccentricity).toBeCloseTo(before.eccentricity, 7);
    expect(after.periapsisRadiusM).toBeCloseTo(before.periapsisRadiusM, 0);
  });

  it('says when the burn meets Lumen', () => {
    const world = findScenario('transfer').build(sim, starterRocket());
    const vessel = activeVessel(world)!;
    const node: EditedNode = { timeS: world.timeS + 60, progradeMS: 0.1, radialMS: 0 };
    const figures = nodePanelFigures(vessel, node, world.timeS, predict(world, node), sim);
    expect(figures.outcome).toEqual({ kind: 'encounter', bodyId: 'lumen' });
  });

  it('deleting the node clears it', () => {
    const world = lowOrbit();
    const withNode = applyCommand(world, { type: 'setNode', timeS: world.timeS + 600, progradeMS: 100, radialMS: 0 }, sim).world;
    expect(firstNode(activeVessel(withNode)!)).not.toBeNull();
    expect(firstNode(activeVessel(applyCommand(withNode, { type: 'removeNode' }, sim).world)!)).toBeNull();
  });
});
