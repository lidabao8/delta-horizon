import { getBody } from '../sim/bodies/system';
import { elementsFromState } from '../sim/orbit/elements';
import type { NodePrediction } from '../sim/orbit/patches';
import type { SimContext } from '../sim/world/context';
import { nodeInfo } from '../sim/world/maneuverInfo';
import { firstNode, type VesselState } from '../sim/world/state';

/**
 * Editing the maneuver node with buttons, the mouse wheel and the node panel
 * (Milestone 4 step B2). Everything here is pure; edits still reach the sim
 * as the `setNode` and `removeNode` commands. Since Milestone 7 a vessel has a
 * chain of nodes; the panel edits the selected one.
 */

/** The node as the player edits it: when, and how much Δv along and across the path. */
export interface EditedNode {
  readonly timeS: number;
  readonly progradeMS: number;
  readonly radialMS: number;
}

export type NodeComponent = 'prograde' | 'radial';

/** Δv steps for the buttons and the wheel: Alt for fine, Shift for coarse (starting values). */
export const NODE_STEP_FINE_MS = 1;
export const NODE_STEP_MS = 10;
export const NODE_STEP_COARSE_MS = 100;

export function nodeStepMS(modifiers: { readonly shiftKey: boolean; readonly altKey: boolean }): number {
  if (modifiers.altKey) return NODE_STEP_FINE_MS;
  if (modifiers.shiftKey) return NODE_STEP_COARSE_MS;
  return NODE_STEP_MS;
}

/** The node with one component changed by exactly `deltaMS`. */
export function nudgeNode(node: EditedNode, component: NodeComponent, deltaMS: number): EditedNode {
  return component === 'prograde' ? { ...node, progradeMS: node.progradeMS + deltaMS } : { ...node, radialMS: node.radialMS + deltaMS };
}

/** The node moved later (or earlier) by `bySeconds`, or null if that would put it in the past. */
export function shiftNode(node: EditedNode, bySeconds: number, nowS: number): EditedNode | null {
  const timeS = node.timeS + bySeconds;
  return timeS > nowS ? { ...node, timeS } : null;
}

/** The period of the orbit the vessel is on when it reaches the node, or null if that orbit is not closed. */
export function periodAtNode(prediction: NodePrediction | null, bodyId: string, sim: SimContext): number | null {
  const atNode = prediction?.atNode;
  if (!atNode) return null;
  const period = elementsFromState(atNode, getBody(sim.bodies, bodyId).mu).periodS;
  return Number.isFinite(period) ? period : null;
}

/** What the burn leads to: the new orbit's high and low points, or the body it meets. */
export type NodeOutcome =
  | { readonly kind: 'orbit'; readonly bodyId: string; readonly apoapsisAltitudeM: number | null; readonly periapsisAltitudeM: number }
  | { readonly kind: 'encounter'; readonly bodyId: string };

/** The node panel's figures. */
export interface NodePanelFigures {
  readonly progradeMS: number;
  readonly radialMS: number;
  readonly totalMS: number;
  readonly timeToNodeS: number;
  readonly burnTimeS: number | null;
  readonly startInS: number | null;
  readonly outcome: NodeOutcome | null;
  /** False for a node that cannot be burned yet (a later node of the chain, or one beyond a change of sphere): it has no burn timing. */
  readonly first: boolean;
  /** False when the predicted path no longer reaches the node. */
  readonly reached: boolean;
  /** The burn lasts a large share of the orbit (2026-12-05): the plan's instant burn is a poor guide. */
  readonly longBurn: boolean;
}

/**
 * The figures for the node being edited, from the same code the HUD uses
 * (`nodeInfo`) and the map's prediction for that node.
 */
export function nodePanelFigures(
  vessel: VesselState,
  node: EditedNode,
  timeS: number,
  prediction: NodePrediction | null,
  sim: SimContext,
  /** Whether this is the node that can be burned now; the others show their Δv, time and outcome only. */
  first = true,
): NodePanelFigures {
  const reached = prediction?.atNode != null;
  if (!first) {
    return {
      progradeMS: node.progradeMS,
      radialMS: node.radialMS,
      totalMS: Math.hypot(node.progradeMS, node.radialMS),
      timeToNodeS: node.timeS - timeS,
      burnTimeS: null,
      startInS: null,
      outcome: outcomeOf(prediction, sim),
      first,
      reached,
      longBurn: false,
    };
  }
  const info = nodeInfo({ ...vessel, nodes: [{ ...node, remaining: firstNode(vessel)?.remaining ?? null, bodyId: vessel.bodyId, spheresAhead: 0 }] }, timeS, sim)!;
  return {
    first,
    // A burn in progress has no planned path left to reach: the node is being flown.
    reached: reached || firstNode(vessel)?.remaining != null,
    progradeMS: node.progradeMS,
    radialMS: node.radialMS,
    totalMS: info.deltaVMS,
    timeToNodeS: info.timeToNodeS,
    burnTimeS: info.burnTimeS,
    startInS: info.startInS,
    outcome: outcomeOf(prediction, sim),
    longBurn: info.longBurn,
  };
}

function outcomeOf(prediction: NodePrediction | null, sim: SimContext): NodeOutcome | null {
  const after = prediction?.after ?? [];
  const first = after[0];
  if (!first) return null;
  const entry = after.findIndex((patch) => patch.end === 'soiEntry');
  if (entry >= 0 && after[entry + 1]) return { kind: 'encounter', bodyId: after[entry + 1]!.bodyId };
  const body = getBody(sim.bodies, first.bodyId);
  const elements = elementsFromState(first.state, body.mu);
  const closed = Number.isFinite(elements.apoapsisRadiusM) && elements.apoapsisRadiusM < body.soiRadiusM;
  return {
    kind: 'orbit',
    bodyId: body.id,
    apoapsisAltitudeM: closed ? elements.apoapsisRadiusM - body.radiusM : null,
    periapsisAltitudeM: elements.periapsisRadiusM - body.radiusM,
  };
}
