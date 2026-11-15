import type { Vec2 } from '../math/vec2';
import type { StateVector } from './kepler';

/**
 * A planned burn: a moment on the vessel's orbit and the change in velocity
 * to make there, split into a part along the direction of travel and a part
 * across it.
 */
export interface ManeuverNode {
  /** World time of the burn's midpoint. */
  readonly timeS: number;
  /** Along the velocity: positive is prograde, negative retrograde. */
  readonly progradeMS: number;
  /** Across the velocity, in the orbit's plane: positive points away from the body. */
  readonly radialMS: number;
  /**
   * What is still to be burned, as a fixed direction in space. Null until
   * the burn starts; from then on it no longer follows the orbit.
   */
  readonly remaining: Vec2 | null;
  /** The body in whose sphere of influence the burn is planned. */
  readonly bodyId: string;
  /**
   * How many changes of sphere lie between the vessel and this burn. Only a
   * node with none ahead can be burned, aimed at or warped to; each change of
   * sphere brings the others one closer (see `changeBody`).
   */
  readonly spheresAhead: number;
}

/** The unit vectors a node's Δv is measured along, for a vessel in `state`: prograde, and radial (away from the body). */
export function maneuverAxes(state: StateVector): { prograde: Vec2; radial: Vec2 } {
  const speed = Math.hypot(state.v.x, state.v.y);
  const prograde = speed > 0 ? { x: state.v.x / speed, y: state.v.y / speed } : { x: 1, y: 0 };
  // Of the two directions across the velocity, the one on the side away from the body.
  const left = { x: -prograde.y, y: prograde.x };
  const outward = left.x * state.r.x + left.y * state.r.y >= 0;
  return { prograde, radial: outward ? left : { x: -left.x, y: -left.y } };
}

/** The node's change in velocity as a vector, for a vessel that will be in `stateAtNode` when it gets there. */
export function nodeDeltaV(node: Pick<ManeuverNode, 'progradeMS' | 'radialMS'>, stateAtNode: StateVector): Vec2 {
  const { prograde, radial } = maneuverAxes(stateAtNode);
  return {
    x: node.progradeMS * prograde.x + node.radialMS * radial.x,
    y: node.progradeMS * prograde.y + node.radialMS * radial.y,
  };
}

/** The size of a node's Δv (m/s). */
export const nodeDeltaVSize = (node: Pick<ManeuverNode, 'progradeMS' | 'radialMS'>): number =>
  Math.hypot(node.progradeMS, node.radialMS);

/** The state just after the node's burn, treated as instantaneous. */
export function applyNode(node: Pick<ManeuverNode, 'progradeMS' | 'radialMS'>, stateAtNode: StateVector): StateVector {
  const dv = nodeDeltaV(node, stateAtNode);
  return { r: stateAtNode.r, v: { x: stateAtNode.v.x + dv.x, y: stateAtNode.v.y + dv.y } };
}

/** A burn is finished when less than this is left (m/s). */
export const NODE_DONE_BELOW_MS = 1;
