import type { ManeuverNode } from '../orbit/maneuver';
import { predictChain, type ChainNode, type ChainPrediction, type PatchOptions } from '../orbit/patches';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import { groundClearanceM } from './rails';
import type { VesselState } from './state';

/**
 * A vessel's chain of maneuver nodes (Milestone 7 step A3). The nodes are in
 * time order; each is planned on the path the one before it leaves. Only the
 * first can be burned, and only once no change of sphere lies ahead of it.
 */

/**
 * The node that can be burned, aimed at and warped to now: the first, when
 * it is planned in the sphere the vessel is in. Null with no node, or while
 * the first lies beyond a change of sphere.
 */
export const burnNode = (vessel: Pick<VesselState, 'nodes'>): ManeuverNode | null => {
  const first = vessel.nodes[0];
  return first && first.spheresAhead === 0 ? first : null;
};

/** The options every prediction of a vessel's path uses: the map's and the sim's own must agree. */
export const predictionOptions = (vessel: VesselState, sim: SimContext): PatchOptions => ({
  clearanceM: groundClearanceM(vessel, sim),
  searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
  maxPatches: sim.catalog.tuning.maxPredictedPatches,
});

export interface VesselChain {
  readonly prediction: ChainPrediction;
  /**
   * How many leading nodes were left out because their burn has begun (0 or
   * 1): `prediction.nodes[i]` is the vessel's node `i + skipped`.
   */
  readonly skipped: number;
}

/**
 * The predicted path of a flying vessel with `nodes` on it. A first node
 * whose burn has begun is left out: the path from now already includes it.
 */
export function vesselChain(vessel: VesselState, nodes: readonly (ChainNode & { readonly remaining?: unknown })[], timeS: number, sim: SimContext): VesselChain {
  const { r, v } = vesselKinematics(vessel, timeS, sim);
  const skipped = nodes[0]?.remaining ? 1 : 0;
  return { prediction: predictChain({ r, v }, vessel.bodyId, timeS, nodes.slice(skipped), sim.bodies, predictionOptions(vessel, sim)), skipped };
}

const timeOnly = (node: ManeuverNode): ChainNode => ({ timeS: node.timeS, progradeMS: node.progradeMS, radialMS: node.radialMS });

/**
 * `nodes` with the body and the changes of sphere of every node from
 * `fromIndex` on worked out again from the path (after an edit to an earlier
 * node). A node the path no longer reaches keeps what it had.
 */
function rederived(vessel: VesselState, nodes: readonly ManeuverNode[], fromIndex: number, timeS: number, sim: SimContext): ManeuverNode[] {
  if (fromIndex >= nodes.length) return [...nodes];
  const { prediction, skipped } = vesselChain(vessel, nodes.map((node, index) => (index < fromIndex ? node : { ...timeOnly(node), remaining: node.remaining })), timeS, sim);
  return nodes.map((node, index) => {
    const reached = index >= fromIndex ? prediction.nodes[index - skipped] : undefined;
    return reached ? { ...node, bodyId: reached.bodyId, spheresAhead: reached.spheresFromStart } : node;
  });
}

/**
 * Places or changes the node at `index` (`index === nodes.length` adds one
 * at the end). Returns the new list, or null when it is refused: an index
 * out of range, a time not after now and the node before it, or not before
 * the node after it, or (for any node but the first) a time the path planned
 * so far does not reach. The body and the changes of sphere ahead are worked
 * out here from the predicted path, never taken from the caller.
 */
export function placeNode(
  vessel: VesselState,
  index: number,
  edit: { readonly timeS: number; readonly progradeMS: number; readonly radialMS: number },
  nowS: number,
  sim: SimContext,
): ManeuverNode[] | null {
  const nodes = vessel.nodes;
  if (!Number.isInteger(index) || index < 0 || index > nodes.length) return null;
  if (vessel.motion.kind === 'landed' || edit.timeS <= nowS) return null;
  const before = nodes[index - 1];
  const after = nodes[index + 1];
  if ((before && edit.timeS <= before.timeS) || (after && edit.timeS >= after.timeS)) return null;

  const existing = nodes[index];
  let bodyId: string;
  let spheresAhead: number;
  if (existing && existing.timeS === edit.timeS) {
    // Only the burn changed: where the node lies depends on the earlier nodes and its own time alone.
    ({ bodyId, spheresAhead } = existing);
  } else {
    const earlier = nodes.slice(0, index);
    // Replacing a first node whose burn had begun starts the plan again from the path as it is now.
    const { prediction, skipped } = vesselChain(vessel, [...earlier, { ...edit }], nowS, sim);
    const reached = prediction.nodes[index - skipped];
    if (reached) {
      bodyId = reached.bodyId;
      spheresAhead = reached.spheresFromStart;
    } else if (index === 0) {
      // On no patch of the path (inside the air, say): the node is taken as planned around the present body, as
      // a lone node always was. A save test places one during an ascent and depends on this.
      bodyId = vessel.bodyId;
      spheresAhead = 0;
    } else {
      return null;
    }
  }
  const placed: ManeuverNode = { timeS: edit.timeS, progradeMS: edit.progradeMS, radialMS: edit.radialMS, remaining: null, bodyId, spheresAhead };
  const next = [...nodes.slice(0, index), placed, ...nodes.slice(index + 1)];
  return rederived(vessel, next, index + 1, nowS, sim);
}

/** The list without the node at `index`, the later ones planned again on the path that leaves; null if there is no such node. */
export function withoutNode(vessel: VesselState, index: number, nowS: number, sim: SimContext): ManeuverNode[] | null {
  if (!vessel.nodes[index]) return null;
  const next = vessel.nodes.filter((_, at) => at !== index);
  return vessel.motion.kind === 'landed' ? next : rederived(vessel, next, index, nowS, sim);
}

/**
 * The nodes that still stand after a change of sphere into `toBodyId`. Every
 * node planned in the sphere just left (none ahead) belonged to that orbit
 * and goes; the rest are one change closer. If the node now first was not
 * planned for this body, the vessel is off the planned path, and it and
 * everything planned after it go too. A lone node planned in the sphere
 * being left is dropped, as it always was.
 */
export function nodesAfterSphereChange(nodes: readonly ManeuverNode[], toBodyId: string): ManeuverNode[] {
  const kept = nodes.filter((node) => node.spheresAhead > 0).map((node) => ({ ...node, spheresAhead: node.spheresAhead - 1 }));
  const first = kept[0];
  return first && first.spheresAhead === 0 && first.bodyId !== toBodyId ? [] : kept;
}
