import { fromProper, toProper } from '../math/relativity';
import { bodyStateAt, getBody, type BodySystem } from '../bodies/system';
import { findNextEvent, type ClosestApproach, type EventOptions, type OrbitEventKind } from './events';
import { propagateKepler, type StateVector } from './kepler';
import { applyNode, type ManeuverNode } from './maneuver';

/** One stretch of a predicted trajectory: a conic around a single body. */
export interface Patch {
  readonly bodyId: string;
  /** World time and state (relative to the body) at the start of the patch. */
  readonly startS: number;
  readonly state: StateVector;
  /** World time at which the patch ends, or Infinity if nothing is found to end it. */
  readonly endS: number;
  /** What ends it. 'none' means the orbit simply continues. */
  readonly end: Exclude<OrbitEventKind, 'searchHorizon'> | 'none' | 'maneuver';
  /** The nearest pass of a child body, when one was looked for and no encounter found. Its time is a world time. */
  readonly closest: (Omit<ClosestApproach, 'inS'> & { readonly atS: number }) | null;
}

export interface PatchOptions extends EventOptions {
  readonly maxPatches: number;
}

/**
 * Predicts the chain of patches ahead of a coasting vessel, using the same
 * event finder as rails warp. Each sphere-of-influence change starts a new
 * patch around the new body; entering an atmosphere or hitting the ground
 * ends the prediction.
 */
export function predictPatches(
  state: StateVector,
  bodyId: string,
  timeS: number,
  system: BodySystem,
  options: PatchOptions,
): Patch[] {
  const patches: Patch[] = [];
  let current = state;
  let currentBodyId = bodyId;
  let startS = timeS;

  while (patches.length < options.maxPatches) {
    const body = getBody(system, currentBodyId);
    const { event, closest } = findNextEvent(current, body, startS, system, options);
    const base = {
      bodyId: currentBodyId,
      startS,
      state: current,
      closest: closest ? { childId: closest.childId, distanceM: closest.distanceM, atS: startS + closest.inS } : null,
    };
    if (!event || event.kind === 'searchHorizon') {
      patches.push({ ...base, endS: Infinity, end: 'none' });
      break;
    }

    const endS = startS + event.inS;
    patches.push({ ...base, endS, end: event.kind });
    if (event.kind !== 'soiExit' && event.kind !== 'soiEntry') break;

    // Carry the state across the boundary into the next body's frame.
    const atEnd = propagateKepler(current, body.mu, event.inS);
    if (event.kind === 'soiExit') {
      const shift = bodyStateAt(body, endS);
      // Milestone T: a compact body's state velocity is proper velocity; it leaves as velocity (as `changeBody` does).
      const out = body.compact ? properToVelocity(atEnd.v) : atEnd.v;
      current = {
        r: { x: atEnd.r.x + shift.r.x, y: atEnd.r.y + shift.r.y },
        v: { x: out.x + shift.v.x, y: out.y + shift.v.y },
      };
      currentBodyId = body.parentId!;
    } else {
      const child = getBody(system, event.childId!);
      const shift = bodyStateAt(child, endS);
      const inV = { x: atEnd.v.x - shift.v.x, y: atEnd.v.y - shift.v.y };
      current = {
        r: { x: atEnd.r.x - shift.r.x, y: atEnd.r.y - shift.r.y },
        v: child.compact ? velocityToProper(inV) : inV,
      };
      currentBodyId = child.id;
    }
    startS = endS;
  }
  return patches;
}

export interface NodePrediction {
  /** The path as it is now, cut short at the node if the node lies on its first patch. */
  readonly before: readonly Patch[];
  /** The path after the node's burn. Empty when the node is not reached. */
  readonly after: readonly Patch[];
  /** The vessel's state at the node, just before the burn, or null when the node is not reached. */
  readonly atNode: StateVector | null;
}

/**
 * Predicts the path with a maneuver node on it. The node must fall on the
 * first patch (before anything ends that patch); otherwise it is ignored and
 * the plain prediction is returned.
 */
export function predictWithNode(
  state: StateVector,
  bodyId: string,
  timeS: number,
  node: Pick<ManeuverNode, 'timeS' | 'progradeMS' | 'radialMS'> | null,
  system: BodySystem,
  options: PatchOptions,
): NodePrediction {
  const plain = predictPatches(state, bodyId, timeS, system, options);
  const first = plain[0];
  if (!node || !first || node.timeS <= timeS || node.timeS >= first.endS) {
    return { before: plain, after: [], atNode: null };
  }
  const body = getBody(system, bodyId);
  const atNode = propagateKepler(state, body.mu, node.timeS - timeS);
  const cut: Patch = { ...first, endS: node.timeS, end: 'maneuver', closest: null };
  return {
    before: [cut],
    after: predictPatches(applyNode(node, atNode), bodyId, node.timeS, system, options),
    atNode,
  };
}

/**
 * One maneuver node as the chain prediction needs it. A node that says where
 * it was planned (`bodyId` and `spheresAhead`, as the sim's nodes do) is
 * reached only if the path still has it there; one without them (a node
 * being placed or edited) is found by its time alone.
 */
export type ChainNode = Pick<ManeuverNode, 'timeS' | 'progradeMS' | 'radialMS'> & Partial<Pick<ManeuverNode, 'bodyId' | 'spheresAhead'>>;

/** Where a chained node falls on the predicted path. */
export interface ReachedNode {
  /** The vessel's state at the node just before its burn, relative to `bodyId`. */
  readonly state: StateVector;
  /** The body whose sphere the burn happens in. */
  readonly bodyId: string;
  /** Changes of sphere between the start of the prediction and this node. */
  readonly spheresFromStart: number;
}

export interface ChainPrediction {
  /**
   * The path in legs. `legs[0]` runs from the start to the first node
   * reached (cut there), `legs[i]` from node i − 1's burn to node i, and the
   * last leg is the path after the last node reached. With no node reached
   * there is one leg: the plain prediction.
   */
  readonly legs: readonly (readonly Patch[])[];
  /** One entry per node reached, in order. Nodes after the first one not reached are left out. */
  readonly nodes: readonly ReachedNode[];
}

/**
 * Predicts the path with a chain of maneuver nodes on it (Milestone 7 step
 * A3). Each node is applied to the path the one before it leaves: a node
 * whose time falls on a later patch (after a change of sphere) is applied
 * there, around that patch's body. A node whose time is on no patch of the
 * path (it ends first, or the patch limit is reached) is not reached, and
 * neither is any node after it; the same goes for a node that names a body
 * and a number of changes of sphere the path no longer gives it (the vessel
 * left the planned path), so the map never shows a burn the sim will not
 * offer. For one node on the first patch this is the same arithmetic as
 * `predictWithNode`. The caller leaves out a node whose burn has begun: the
 * path from the present already includes what has been burned.
 */
export function predictChain(
  state: StateVector,
  bodyId: string,
  timeS: number,
  nodes: readonly ChainNode[],
  system: BodySystem,
  options: PatchOptions,
): ChainPrediction {
  const legs: Patch[][] = [];
  const reached: ReachedNode[] = [];
  let current = state;
  let currentBodyId = bodyId;
  let startS = timeS;
  let spheres = 0;
  let path = predictPatches(current, currentBodyId, startS, system, options);

  for (const node of nodes) {
    const at = path.findIndex((patch) => node.timeS > patch.startS && node.timeS < patch.endS);
    if (at < 0) break;
    const patch = path[at]!;
    if (node.bodyId !== undefined && node.bodyId !== patch.bodyId) break;
    if (node.spheresAhead !== undefined && node.spheresAhead !== spheres + at) break;
    const atNode = propagateKepler(patch.state, getBody(system, patch.bodyId).mu, node.timeS - patch.startS);
    legs.push([...path.slice(0, at), { ...patch, endS: node.timeS, end: 'maneuver', closest: null }]);
    spheres += at;
    reached.push({ state: atNode, bodyId: patch.bodyId, spheresFromStart: spheres });
    current = applyNode(node, atNode);
    currentBodyId = patch.bodyId;
    startS = node.timeS;
    path = predictPatches(current, currentBodyId, startS, system, options);
  }
  legs.push(path);
  return { legs, nodes: reached };
}

const properToVelocity = (u: { x: number; y: number }): { x: number; y: number } => {
  const { vx, vy } = fromProper(u.x, u.y);
  return { x: vx, y: vy };
};

const velocityToProper = (v: { x: number; y: number }): { x: number; y: number } => {
  const { ux, uy } = toProper(v.x, v.y);
  return { x: ux, y: uy };
};
