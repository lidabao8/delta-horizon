import { getBody } from '../bodies/system';
import type { Vec2 } from '../math/vec2';
import { propagateKepler } from '../orbit/kepler';
import { nodeDeltaV, type ManeuverNode } from '../orbit/maneuver';
import { assemble } from '../vessel/assemble';
import { burnTimeFor } from '../vessel/deltaV';
import { fullMassFlowKgS } from '../vessel/engine';
import { massProps } from '../vessel/massProps';
import { activeEngine } from '../vessel/staging';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import type { VesselState } from './state';

/** Everything worth knowing about a vessel's planned burn. */
export interface NodeInfo {
  /** What is left to burn: the plan before the burn starts, the remainder once it has. */
  readonly deltaV: Vec2;
  readonly deltaVMS: number;
  /** Seconds until the node. Negative once it has passed. */
  readonly timeToNodeS: number;
  /** How long the burn takes at full throttle with the current stage, or null with no engine to burn. */
  readonly burnTimeS: number | null;
  /** When to start so the burn is centred on the node: half the burn time before it. */
  readonly startInS: number | null;
}

/** The burn's Δv vector as things stand: fixed once the burn has begun, otherwise worked out from where the vessel will be at the node. */
export function nodeVector(vessel: VesselState, node: ManeuverNode, timeS: number, sim: SimContext): Vec2 {
  if (node.remaining) return node.remaining;
  const body = getBody(sim.bodies, vessel.bodyId);
  const now = vesselKinematics(vessel, timeS, sim);
  const atNode = node.timeS > timeS ? propagateKepler({ r: now.r, v: now.v }, body.mu, node.timeS - timeS) : now;
  return nodeDeltaV(node, atNode);
}

export function nodeInfo(vessel: VesselState, timeS: number, sim: SimContext): NodeInfo | null {
  const node = vessel.node;
  if (!node) return null;
  const deltaV = nodeVector(vessel, node, timeS, sim);
  const deltaVMS = Math.hypot(deltaV.x, deltaV.y);

  const assembly = assemble(vessel.blueprint, sim.catalog);
  const engine = activeEngine(assembly);
  let burnTimeS: number | null = null;
  if (engine?.def.engine) {
    const flowKgS = fullMassFlowKgS(engine.def.engine) * engine.thrustLimit;
    burnTimeS = burnTimeFor(deltaVMS, massProps(assembly, vessel.propellant).massKg, engine.def.engine.ispVacS, flowKgS);
  }
  const timeToNodeS = node.timeS - timeS;
  return {
    deltaV,
    deltaVMS,
    timeToNodeS,
    burnTimeS,
    startInS: burnTimeS === null ? null : timeToNodeS - burnTimeS / 2,
  };
}
