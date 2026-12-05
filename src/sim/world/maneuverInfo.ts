import { getBody } from '../bodies/system';
import type { Vec2 } from '../math/vec2';
import { propagateKepler } from '../orbit/kepler';
import { elementsFromState } from '../orbit/elements';
import { nodeDeltaV, type ManeuverNode } from '../orbit/maneuver';
import { burnTimeFor, enginesTogether } from '../vessel/deltaV';
import { feedPlan } from '../vessel/feed';
import { massProps } from '../vessel/massProps';
import { activeEngine } from '../vessel/staging';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import { burnNode } from './nodes';
import type { VesselState } from './state';
import { vesselAssembly } from '../vessel/merged';
import { burnEngines, engineLit, engineSwitchedOff } from './advanceVessel';
import { isSideways, partAcrossDirection, partDirection } from '../vessel/assemble';
import { thrustAt } from '../vessel/engine';
import { G0_MS2 } from '../constants';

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
  /**
   * The burn lasts more than `LONG_BURN_PERIOD_SHARE` of the present orbit (2026-12-05): an instant burn is then a poor model of it,
   * and the result will differ from the plan. False with no engine, or on an open path.
   */
  readonly longBurn: boolean;
}

/** A burn longer than this share of the orbital period is a long burn. */
export const LONG_BURN_PERIOD_SHARE = 0.1;

/** The burn's Δv vector as things stand: fixed once the burn has begun, otherwise worked out from where the vessel will be at the node. */
export function nodeVector(vessel: VesselState, node: ManeuverNode, timeS: number, sim: SimContext): Vec2 {
  if (node.remaining) return node.remaining;
  const body = getBody(sim.bodies, vessel.bodyId);
  const now = vesselKinematics(vessel, timeS, sim);
  const atNode = node.timeS > timeS ? propagateKepler({ r: now.r, v: now.v }, body.mu, node.timeS - timeS) : now;
  return nodeDeltaV(node, atNode);
}

export function nodeInfo(vessel: VesselState, timeS: number, sim: SimContext): NodeInfo | null {
  // The node that can be burned now; one planned beyond a change of sphere has no figures until the vessel is there.
  const node = burnNode(vessel);
  if (!node) return null;
  const deltaV = nodeVector(vessel, node, timeS, sim);
  const deltaVMS = Math.hypot(deltaV.x, deltaV.y);

  // The engines that would burn at full throttle: those lit with propellant to draw on, or, before any is
  // lit, the engine at the bottom of the core.
  const assembly = vesselAssembly(vessel, sim.catalog);
  const lit = vessel.isDebris
    ? []
    : feedPlan(assembly, vessel.propellant)
        .engines.filter((engine) => engine.pool !== null && engineLit(vessel, engine.part) && !engineSwitchedOff(vessel, engine.part))
        .map((engine) => engine.part);
  const bottom = activeEngine(assembly);
  const sideways = assembly.allParts.some((part) => part.def.engine && isSideways(part));
  const planned = lit.length === 0 && sideways ? burnEngines(vessel, assembly) : [];
  const engines = lit.length > 0 ? lit : planned.length > 0 ? planned : bottom ? [bottom] : [];
  let burnTimeS: number | null = null;
  if (engines.length > 0 && engines.some((engine) => engine.turns !== undefined)) {
    // Docked with an engine turned the other way (Milestone 7b), or an engine placed on its side: the net push along the nose, at the total flow.
    const { flowKgS } = enginesTogether(engines, 0);
    let alongN = 0;
    let acrossN = 0;
    for (const engine of engines) {
      alongN += partDirection(engine) * thrustAt(engine.def.engine!, 0, engine.thrustLimit);
      acrossN += partAcrossDirection(engine) * thrustAt(engine.def.engine!, 0, engine.thrustLimit);
    }
    // The push burnTurnRad aims: along and across together (just the along part with nothing lying on its side).
    const netN = acrossN === 0 ? alongN : Math.hypot(alongN, acrossN);
    if (netN > 0) burnTimeS = burnTimeFor(deltaVMS, massProps(assembly, vessel.propellant).massKg, netN / (G0_MS2 * flowKgS), flowKgS);
  } else if (engines.length > 0) {
    const { flowKgS, ispS } = enginesTogether(engines, 0);
    burnTimeS = burnTimeFor(deltaVMS, massProps(assembly, vessel.propellant).massKg, ispS, flowKgS);
  }
  const timeToNodeS = node.timeS - timeS;
  const now = vesselKinematics(vessel, timeS, sim);
  const periodS = burnTimeS === null ? Infinity : elementsFromState({ r: now.r, v: now.v }, getBody(sim.bodies, vessel.bodyId).mu).periodS;
  return {
    longBurn: burnTimeS !== null && Number.isFinite(periodS) && burnTimeS > LONG_BURN_PERIOD_SHARE * periodS,
    deltaV,
    deltaVMS,
    timeToNodeS,
    burnTimeS,
    startInS: burnTimeS === null ? null : timeToNodeS - burnTimeS / 2,
  };
}
